import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { EQUIP, FORCE, FORCE_KINDS, STANCE, equipCell, forceCell } from '../src/engine/world';
import { MAX_FORMATIONS, englishName, formationName, formationsAt, formationParent } from '../src/engine/formations';
import { openSave, writeSave } from '../src/engine/save';
import { raw, sites } from '../tools/data';

function world(habits = false) {
  const sim = createSim(raw, sites, { habits });
  const g = sim.world.geo, s = sim.world.state, f = s.forms;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const named = (name: string) => {
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && formationName(g, f, i) === name) return i;
    throw new Error(`no formation ${name}`);
  };
  /** Largest gap between any group's cells and the sum of its formations, people and kit. */
  const gap = () => {
    const sum = new Float64Array(s.amount.length);
    for (let i = 0; i < MAX_FORMATIONS; i++) {
      if (!f.alive[i]) continue;
      sum[forceCell(g, f.region[i], f.owner[i], f.arm[i] as 0 | 1 | 2)] += f.people[i];
      for (let e = 0; e < 3; e++) sum[equipCell(g, f.region[i], f.owner[i], e as 0 | 1 | 2)] += f.kit[i * 3 + e];
    }
    let worst = 0;
    for (let r = 0; r < g.regions.length; r++) {
      for (let o = 0; o < g.owners.length; o++) {
        for (let k = 0; k < FORCE_KINDS; k++) { const c = forceCell(g, r, o, k as 0 | 1 | 2); worst = Math.max(worst, Math.abs(sum[c] - s.amount[c])); }
        for (let e = 0; e < 3; e++) { const c = equipCell(g, r, o, e as 0 | 1 | 2); if (formationsAt(f, r, o, [FORCE.troops]).length) worst = Math.max(worst, Math.abs(sum[c] - s.amount[c])); }
      }
    }
    return worst;
  };
  return { sim, g, s, f, iso, id, named, gap };
}

describe('formations', () => {
  it('start as the sourced units, in English, and add up to every place\'s forces', () => {
    const { g, f, named, gap, id } = world();
    expect(englishName('71st Group Army, 合成第一七九旅')).toEqual({ name: '179th Combined Arms Brigade', parent: '71st Group Army' });
    const brigade = named('179th Combined Arms Brigade');
    expect(formationParent(g, f, brigade)).toBe('71st Group Army');
    expect(f.region[brigade]).toBe(id('Nanjing'));
    expect(f.kit[brigade * 3 + EQUIP.armour]).toBeGreaterThan(0);
    named('Kinmen Defense Command');
    named('III Marine Expeditionary Force');
    expect(gap()).toBeLessThan(1e-6);
  });

  it('moves whole: a dragged brigade arrives under its own name, and nothing else leaves', () => {
    const { sim, g, s, f, iso, id, named, gap } = world();
    const twn = iso('TWN'), brigade = named('542nd Armored Brigade'), from = f.region[brigade];
    const people = f.people[brigade], before = s.amount[forceCell(g, from, twn, FORCE.troops)];
    const to = g.links.filter((l) => l.kind === 'land' && (l.a === from || l.b === from)).map((l) => (l.a === from ? l.b : l.a)).find((r) => s.holder[r] === twn)!;
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'move', from, to, share: 0, arm: 'army', formations: [brigade] } });
    expect(res.ok).toBe(true);
    sim.advance(10);
    expect(res.ok && res.intent?.status).toBe('arrived');
    expect(f.region[brigade]).toBe(to);
    expect(f.people[brigade]).toBeCloseTo(people, 0);
    expect(s.amount[forceCell(g, from, twn, FORCE.troops)]).toBeCloseTo(before - people, 0);
    expect(gap()).toBeLessThan(1e-6);
    expect(id('Taipei')).toBeGreaterThanOrEqual(0);
  }, 30_000);

  it('share losses in battle and still add up', () => {
    const { sim, g, s, f, iso, named, gap } = world();
    const chn = iso('CHN'), twn = iso('TWN'), O = g.owners.length;
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
    const kinmen = named('Kinmen Defense Command'), at = f.region[kinmen], start = f.people[kinmen];
    s.amount[forceCell(g, at, chn, FORCE.troops)] = 20_000;
    sim.advance(5);
    expect(f.people[kinmen]).toBeLessThan(start);
    expect(gap()).toBeLessThan(1e-6);
  }, 30_000);

  it('split for a share: whole units and one detachment go, and the detachment rejoins its unit when the order is called off', () => {
    const { sim, g, s, f, iso, named, gap } = world();
    const twn = iso('TWN'), from = f.region[named('542nd Armored Brigade')];
    const to = g.links.filter((l) => l.kind === 'land' && (l.a === from || l.b === from)).map((l) => (l.a === from ? l.b : l.a)).find((r) => s.holder[r] === twn)!;
    const before = formationsAt(f, from, twn, [FORCE.troops]).length, total = s.amount[forceCell(g, from, twn, FORCE.troops)];
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'move', from, to, share: 0.3, arm: 'army' } });
    expect(res.ok).toBe(true);
    if (!res.ok || !res.intent) return;
    expect(res.intent.carry[FORCE.troops]).toBeCloseTo(total * 0.3, 3);
    expect(formationsAt(f, from, twn, [FORCE.troops]).length).toBe(before + 1);
    sim.order({ owner: twn, origin: 'will', act: { verb: 'hold', at: from } });
    sim.advance(1);
    expect(formationsAt(f, from, twn, [FORCE.troops]).length).toBe(before);
    expect(gap()).toBeLessThan(1e-6);
  }, 30_000);

  it('survive a save and load', () => {
    const a = world(true), b = world(true);
    a.sim.advance(20);
    const file = JSON.parse(JSON.stringify(writeSave(a.g, { state: a.s, causes: a.sim.causes, report: a.sim.report(), intents: a.sim.intents }, 0, 1)));
    const opened = openSave(b.g, { state: b.s, causes: b.sim.causes, report: b.sim.report(), intents: b.sim.intents }, file);
    expect(opened.ok).toBe(true);
    if (opened.ok) opened.apply({ state: b.s, causes: b.sim.causes, report: b.sim.report(), intents: b.sim.intents });
    expect([...b.f.people]).toEqual([...a.f.people]);
    expect([...b.f.region]).toEqual([...a.f.region]);
  }, 60_000);
});
