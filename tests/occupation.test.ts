import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { declareWar } from '../src/engine/orders';
import { FORCE, FORM, KIND, cell, depthKm, formCell } from '../src/engine/world';
import { NAMING, formationName, formationsAt, peopleOf } from '../src/engine/formations';
import { unrestIn } from '../src/engine/laws/shared';
import { why } from '../src/engine/why';
import { panelHtml } from '../src/ui/panel';
import { raw, sites } from '../tools/data';
import { clearForces, setForce } from '../tools/setup';

function korea() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const own = (iso: string) => g.owners.findIndex((o) => o.iso === iso);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const kor = own('KOR'), prk = own('PRK');
  sim.player = -1;
  declareWar(s, O, kor, prk);
  return { sim, g, s, O, kor, prk, id };
}

const screensOf = (sim: Sim, o: number) => {
  const { geo: g, state: s } = sim.world, f = s.forms;
  return [...f.alive.keys()].filter((i) => f.alive[i] && f.owner[i] === o && f.naming[i] === NAMING.screen).map((i) => ({ i, region: f.region[i], name: formationName(g, f, i), people: peopleOf(g, s, i), posture: f.posture[i] }));
};

describe('screens and resistance', () => {
  it('leaves a screen on the ground an advance sets out from, and the ground it takes stays taken', () => {
    const { sim, s, kor, id } = korea();
    const wonju = id('Wonju'), changdo = id('Changdo');
    expect(sim.order({ owner: kor, origin: 'will', act: { verb: 'take', forms: sim.pick(kor, wonju, 'army'), to: changdo } }).ok).toBe(true);
    let day = 0;
    while (s.holder[changdo] !== kor && day++ < 60) sim.advance(1);
    expect(s.holder[changdo]).toBe(kor);
    const left = screensOf(sim, kor).filter((x) => x.region === wonju);
    expect(left).toHaveLength(1);
    expect(left[0].name).toMatch(/^Screen of /);
    expect(left[0].people).toBeGreaterThanOrEqual(500);
    expect(left[0].posture).toBe(0);

    sim.advance(1);
    expect(sim.order({ owner: kor, origin: 'will', act: { verb: 'take', forms: sim.pick(kor, changdo, 'army'), to: id('Wonsan') } }).ok).toBe(true);
    sim.advance(5);
    const battles: number[] = [];
    for (let d = 0; d < 40; d++) for (const b of sim.advance(1)[0].battles) battles.push(b.region);
    expect(screensOf(sim, kor).some((x) => x.region === changdo)).toBe(true);
    expect(s.holder[changdo]).toBe(kor);
    expect(battles).not.toContain(changdo);
  }, 120_000);

  it('gives a taken district nobody garrisons back to its own nation by the push rule, with no battle', () => {
    const { sim, s, kor, prk, id } = korea();
    const kaesong = id('Kaesong');
    clearForces(sim, kaesong);
    s.holder[kaesong] = kor;
    const expected = Math.ceil(depthKm(sim.world.geo, kaesong) / sim.params.coveredKmPerDay);
    let back = -1;
    const fought: number[] = [];
    for (let d = 1; d <= expected + 5 && back < 0; d++) {
      const rep = sim.advance(1)[0];
      if (rep.battles.some((b) => b.region === kaesong)) fought.push(d);
      if (rep.captures.some((c) => c.region === kaesong && c.to === prk)) back = d;
    }
    expect(s.holder[kaesong]).toBe(prk);
    expect(Math.abs(back - expected)).toBeLessThanOrEqual(1);
    expect(fought).toEqual([]);
  }, 60_000);

  it('bleeds an occupied city whose garrison is too small and takes its output, without a battle; a big enough one holds it', () => {
    const run = (garrison: number) => {
      const { sim, g, s, O, prk, id } = korea();
      const seoul = id('Seoul');
      clearForces(sim, seoul);
      s.holder[seoul] = prk;
      setForce(sim, seoul, prk, FORCE.troops, garrison);
      const fought: number[] = [];
      for (let d = 0; d < 20; d++) for (const b of sim.advance(1)[0].battles) fought.push(b.region);
      const held = formationsAt(s.forms, seoul, prk, [FORCE.troops]).reduce((a, i) => a + peopleOf(g, s, i), 0);
      const out = sim.report().output[seoul] / s.amount[cell(seoul, KIND.capacity)];
      return { sim, seoul, fought, held, out, unrest: unrestIn(g, s, sim.params, seoul)!, supplied: sim.report().supplied[seoul * O + prk] };
    };
    const thin = run(3_000);
    expect(thin.unrest.needed).toBeGreaterThan(10 * 3_000);
    expect(thin.held).toBeLessThan(0.97 * 3_000);
    expect(thin.out).toBeLessThan(0.1);
    expect(thin.supplied).toBeLessThan(0.9);
    expect(thin.fought).not.toContain(thin.seoul);
    const w = thin.sim.world, lead = formationsAt(w.state.forms, thin.seoul, w.geo.owners.findIndex((o) => o.iso === 'PRK'), [FORCE.troops])[0];
    const steps = why(w, thin.sim.tally, thin.sim.params, thin.sim.causes, thin.sim.report(), thin.sim.intents, formCell(w.geo, lead, FORM.people));
    expect(steps.map((x) => x.text).join(' ')).toMatch(/people resist; the garrison of .* is short of/);
    thin.sim.player = w.state.holder[thin.seoul];
    expect(panelHtml(thin.sim, thin.seoul, -1)).toMatch(/Unrest<\/span><span class="bad">[\d.,]+[km]? resisters; your garrison of [\d.,]+k? is short of the [\d.,]+k it needs</);

    const strong = run(2 * thin.unrest.needed);
    expect(strong.unrest.short).toBe(0);
    expect(strong.held).toBeGreaterThan(0.99 * 2 * thin.unrest.needed);
    expect(strong.out).toBeGreaterThan(0.3);
    expect(strong.fought).not.toContain(strong.seoul);
  }, 120_000);
});
