import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { EQUIP, FORCE, FORM, FORM_KINDS, KIND, MAX_FORMATIONS, STANCE, cell, cellCount, formCell, seatHolder, type FormKind } from '../src/engine/world';
import { TALLY, TALLY_KINDS, formationName, formationParent, formationsAt, kitOf, kitKind, peopleOf } from '../src/engine/formations';
import { createScratch, step } from '../src/engine/step';
import { issue } from '../src/engine/orders';
import { decide } from '../src/engine/will/will';
import { LAW, LAW_NAMES } from '../src/engine/reactions';
import { openSave, writeSave } from '../src/engine/save';
import { raw, sites } from '../tools/data';
import { forces, setForce } from '../tools/setup';
import { SCENARIOS } from '../tools/scenario';

function world(habits = false) {
  const sim = createSim(raw, sites, { habits });
  const g = sim.world.geo, s = sim.world.state, f = s.forms;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const named = (name: string) => {
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && formationName(g, f, i) === name) return i;
    throw new Error(`no formation ${name}`);
  };
  const people = (i: number) => peopleOf(g, s, i);
  /** Largest gap between the tally and a fresh sum of the formations: troops, sailors, aircraft, kit and people. */
  const gap = () => {
    const O = g.owners.length, t = sim.tally.amount, sum = new Float64Array(t.length), all = new Float64Array(sim.tally.people.length);
    for (let i = 0; i < MAX_FORMATIONS; i++) {
      if (!f.alive[i]) continue;
      const at = (f.region[i] * O + f.owner[i]) * TALLY_KINDS;
      if (f.arm[i] !== FORCE.planes) sum[at + f.arm[i]] += people(i);
      sum[at + TALLY.aircraft] += s.amount[formCell(g, i, FORM.aircraft)];
      all[f.region[i] * O + f.owner[i]] += people(i);
      for (const e of [EQUIP.armour, EQUIP.artillery, EQUIP.airDefence]) sum[at + kitKind(e)] += kitOf(g, s, i, e);
    }
    let worst = 0;
    for (let k = 0; k < t.length; k++) worst = Math.max(worst, Math.abs(sum[k] - t[k]));
    for (let k = 0; k < all.length; k++) worst = Math.max(worst, Math.abs(all[k] - sim.tally.people[k]));
    return worst;
  };
  return { sim, g, s, f, iso, id, named, people, gap };
}

/** A neighbouring land district the owner holds. */
function neighbour(w: ReturnType<typeof world>, from: number, o: number): number {
  const { g, s } = w;
  return g.links.filter((l) => l.kind === 'land' && (l.a === from || l.b === from)).map((l) => (l.a === from ? l.b : l.a)).find((r) => s.holder[r] === o)!;
}

describe('formations', () => {
  it('start as the order of battle, hold its people, kit and magazines, and add up to every place\'s forces', () => {
    const w = world(), { g, s, f, named, people, gap } = w;
    const brigade = named('179th Light Combined Arms Brigade (71st GA)');
    expect(formationParent(g, f, brigade)).toBe('PLA Ground Force');
    expect(g.regions[f.region[brigade]].name).toBe(g.regions[raw.orbat.rows.find((r) => r.name === '179th Light Combined Arms Brigade (71st GA)')!.region].name);
    expect(people(brigade)).toBeGreaterThan(5000);
    expect(kitOf(g, s, brigade, EQUIP.armour)).toBeGreaterThanOrEqual(120);
    named('Kinmen Defense Command');
    expect(gap()).toBeLessThan(1e-6);
    // People per owner and arm are the order of battle's, which match the sourced world.json totals.
    const chn = w.iso('CHN');
    let troops = 0;
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === chn && f.arm[i] === FORCE.troops) troops += people(i);
    expect(troops).toBeCloseTo(raw.forces.filter((x) => x.owner === 'CHN').reduce((a, x) => a + x.troops, 0), 0);
  });

  it('moves whole: a dragged brigade arrives under its own name, and nothing else leaves', () => {
    const w = world(), { sim, f, iso, named, people, gap } = w;
    const twn = iso('TWN'), brigade = named('542nd Armored Brigade'), from = f.region[brigade];
    const before = people(brigade), standing = forces(sim, from, twn, TALLY.troops);
    const to = neighbour(w, from, twn);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'move', forms: [{ slot: brigade, gen: f.gen[brigade] }], to } });
    expect(res.ok).toBe(true);
    sim.advance(10);
    expect(res.ok && res.intent?.status).toBe('arrived');
    expect(f.region[brigade]).toBe(to);
    expect(people(brigade)).toBeCloseTo(before, 0);
    expect(forces(sim, from, twn, TALLY.troops)).toBeCloseTo(standing - before, 0);
    expect(gap()).toBeLessThan(1e-6);
  }, 30_000);

  it('share losses in battle and still add up', () => {
    const { sim, g, s, f, iso, named, people, gap } = world();
    const chn = iso('CHN'), twn = iso('TWN'), O = g.owners.length;
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
    const kinmen = named('Kinmen Defense Command'), at = f.region[kinmen], start = people(kinmen);
    setForce(sim, at, chn, FORCE.troops, 20_000);
    sim.advance(5);
    expect(people(kinmen)).toBeLessThan(start);
    expect(gap()).toBeLessThan(1e-6);
  }, 30_000);

  it('split for a share: whole units and part of one go, the part splits off as a reaction and sets out at once, and rejoins its unit when it comes back', () => {
    const w = world(), { sim, f, g, iso, named, gap } = w;
    const twn = iso('TWN'), from = f.region[named('542nd Armored Brigade')];
    const to = neighbour(w, from, twn);
    const before = formationsAt(f, from, twn, [FORCE.troops]).length, total = forces(sim, from, twn, TALLY.troops);
    const forms = sim.pick(twn, from, 'army', 0.3);
    const partial = forms.filter((r) => r.people !== undefined);
    expect(partial).toHaveLength(1);
    const name = formationName(g, f, partial[0].slot);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'move', forms, to } });
    expect(res.ok).toBe(true);
    if (!res.ok || !res.intent) return;
    expect(res.intent.carry[FORCE.troops]).toBeCloseTo(total * 0.3, 3);
    expect(formationsAt(f, from, twn, [FORCE.troops]).length).toBe(before);
    sim.advance(1);
    const sent = res.intent.forms;
    expect(sent.reduce((a, i) => a + peopleOf(g, w.s, i), 0)).toBeCloseTo(total * 0.3, 0);
    expect(formationName(g, f, partial[0].slot)).toBe(`Detachment of ${name}`);
    expect(formationsAt(f, from, twn, [FORCE.troops]).some((i) => formationName(g, f, i) === name)).toBe(true);
    expect(forces(sim, from, twn, TALLY.troops)).toBeCloseTo(total * 0.7, 0);
    expect(gap()).toBeLessThan(1e-6);
    const back = sim.order({ owner: twn, origin: 'will', act: { verb: 'move', forms: sent.map((i) => ({ slot: i, gen: f.gen[i] })), to: from } });
    expect(back.ok).toBe(true);
    sim.advance(10);
    expect(formationsAt(f, from, twn, [FORCE.troops]).length).toBe(before);
    expect(forces(sim, from, twn, TALLY.troops)).toBeCloseTo(total, -2);
    expect(gap()).toBeLessThan(1e-6);
  }, 30_000);

  // Catches kit shared out by headcount: each formation's tanks are its own wherever its people go.
  it('keep their own kit through a move, a battle and a save', () => {
    const w = world(), { sim, g, s, f, iso, people } = w;
    const twn = iso('TWN'), chn = iso('CHN'), O = g.owners.length;
    const armour = (i: number) => kitOf(g, s, i, EQUIP.armour);
    // A district where a Taiwanese armoured unit stands beside one with few tanks.
    let tanks = -1, infantry = -1;
    for (let i = 0; i < MAX_FORMATIONS && infantry < 0; i++) {
      if (!f.alive[i] || f.owner[i] !== twn || armour(i) < 100) continue;
      tanks = i;
      infantry = formationsAt(f, f.region[i], twn, [FORCE.troops]).find((j) => j !== i && armour(j) < armour(i) / 4 && people(j) > 1000) ?? -1;
    }
    expect(infantry).toBeGreaterThanOrEqual(0);
    const at = f.region[tanks];
    const tankArmour = armour(tanks), infantryArmour = armour(infantry);
    expect(tankArmour).toBeGreaterThan(100);

    const to = neighbour(w, at, twn);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'move', forms: [{ slot: infantry, gen: f.gen[infantry] }], to } });
    expect(res.ok).toBe(true);
    sim.advance(10);
    expect(f.region[infantry]).toBe(to);
    expect(armour(tanks)).toBeCloseTo(tankArmour, 6);
    expect(armour(infantry)).toBeCloseTo(infantryArmour, 6);

    // A battle where the tanks stand: they lose kit only by their own losses, and the infantry away loses none.
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
    const tankPeople = people(tanks);
    setForce(sim, at, chn, FORCE.troops, 30_000);
    sim.advance(2);
    expect(people(tanks)).toBeLessThan(tankPeople);
    expect(armour(tanks)).toBeGreaterThan(tankArmour * (people(tanks) / tankPeople) * 0.99);
    expect(armour(tanks)).toBeLessThan(tankArmour);
    expect(armour(infantry)).toBeCloseTo(infantryArmour, 6);

    const b = world();
    const file = JSON.parse(JSON.stringify(sim.save()));
    const opened = b.sim.open(file);
    expect(opened.ok).toBe(true);
    if (opened.ok) opened.resume();
    expect(kitOf(b.g, b.s, tanks, EQUIP.armour)).toBe(armour(tanks));
    expect(kitOf(b.g, b.s, infantry, EQUIP.armour)).toBe(armour(infantry));
    expect(b.f.region[infantry]).toBe(to);
  }, 60_000);

  // Catches people, kit, rounds or stores made or lost outside the day's reactions: anything a
  // formation gains or loses is a recorded recruit, call-up, lift, loss or desertion.
  it('conserve people, kit, rounds and stores each day of a war, to the reactions that moved them', () => {
    const sim = createSim(raw, sites);
    const g = sim.world.geo, s = sim.world.state;
    sim.player = g.owners.findIndex((o) => o.iso === 'CHN');
    SCENARIOS['invade-taiwan'].setup(sim);
    const sc = createScratch(g, s, cellCount(g));
    let id = 1000;
    const base = formCell(g, 0, 0), end = formCell(g, MAX_FORMATIONS, 0);
    const kinds: FormKind[] = [FORM.people, FORM.armour, FORM.artillery, FORM.airDefence, FORM.aircraft, FORM.warships, FORM.lift, FORM.interceptors, FORM.missiles];
    const held = () => {
      const out = new Float64Array(FORM_KINDS);
      for (let c = base; c < end; c++) out[(c - base) % FORM_KINDS] += s.amount[c];
      for (const c of reserves) out[FORM.people] += s.amount[c];
      return out;
    };
    const reserves = new Set(g.owners.map((o) => cell(seatHolder(g, o.id), KIND.reservists)));
    const seen = new Set<number>();
    let fought = 0;
    for (let d = 0; d < 40; d++) {
      for (const order of decide(sim.world, sc.tally, sim.intents, sc.report, sim.params, sim.player)) issue(sim.world, sc.tally, sim.params, sim.intents, order, () => id++);
      const before = held();
      step(sim.world, sim.intents, sim.params, sim.causes, sc, sim.player);
      const after = held(), rx = sc.rx, byLaw = new Map<number, Float64Array>();
      for (let i = 0; i < rx.n; i++) {
        for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
          const c = rx.termCell[t];
          if (!(c >= base && c < end) && !reserves.has(c)) continue;
          const k = c >= base ? (c - base) % FORM_KINDS : FORM.people;
          if (!byLaw.has(rx.law[i])) byLaw.set(rx.law[i], new Float64Array(FORM_KINDS));
          byLaw.get(rx.law[i])![k] += rx.rate[i] * rx.termCoef[t];
        }
      }
      for (const k of kinds) {
        let recorded = 0;
        for (const v of byLaw.values()) recorded += v[k];
        expect(Math.abs(after[k] - before[k] - recorded), `day ${d} ${k}`).toBeLessThanOrEqual(1e-6 * Math.max(1, before[k]));
        // Moving and regrouping only move what formations hold, apart from what a remnant abandons.
        for (const law of [LAW.move, LAW.callUp]) expect(Math.abs(byLaw.get(law)?.[k] ?? 0), `${LAW_NAMES[law]} day ${d} ${k}`).toBeLessThanOrEqual(1e-6 * Math.max(1, before[k]));
        expect(byLaw.get(LAW.regroup)?.[k] ?? 0).toBeLessThanOrEqual(1e-9 * Math.max(1, before[k]));
        for (const law of [LAW.battle, LAW.strike, LAW.desertion]) expect(byLaw.get(law)?.[k] ?? 0).toBeLessThanOrEqual(0);
      }
      for (const law of byLaw.keys()) seen.add(law);
      fought += sc.report.battles.length;
    }
    expect(seen.has(LAW.battle) && seen.has(LAW.move)).toBe(true);
    expect(fought).toBeGreaterThan(0);
  }, 120_000);

  it('survive a save and load', () => {
    const a = world(true), b = world(true);
    a.sim.advance(20);
    const file = JSON.parse(JSON.stringify(writeSave(a.g, { state: a.s, causes: a.sim.causes, report: a.sim.report(), intents: a.sim.intents }, 0, 1)));
    const opened = openSave(b.g, { state: b.s, causes: b.sim.causes, report: b.sim.report(), intents: b.sim.intents }, file);
    expect(opened.ok).toBe(true);
    if (opened.ok) opened.apply({ state: b.s, causes: b.sim.causes, report: b.sim.report(), intents: b.sim.intents });
    expect([...b.s.amount]).toEqual([...a.s.amount]);
    expect([...b.f.region]).toEqual([...a.f.region]);
  }, 60_000);
});
