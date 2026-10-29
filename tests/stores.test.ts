import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { declareWar } from '../src/engine/orders';
import { distanceKm } from '../src/engine/laws/shared';
import { FORCE, FORM, formCell, type FormKind } from '../src/engine/world';
import { TALLY, formationsAt } from '../src/engine/formations';
import { raw, sites } from '../tools/data';
import { forces, setForce } from '../tools/setup';

function war(params = {}) {
  const sim = createSim(raw, sites, { habits: false, params });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const own = (iso: string) => g.owners.findIndex((o) => o.iso === iso);
  const chn = own('CHN'), twn = own('TWN');
  declareWar(s, O, chn, twn);
  const region = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const held = (forms: readonly number[], k: FormKind) => forms.reduce((a, i) => a + s.amount[formCell(g, i, k)], 0);
  return { sim, g, s, O, chn, twn, region, held };
}

/** China's biggest air wing within range of a target. */
function airBase(sim: Sim, o: number, target: number): number {
  const g = sim.world.geo, s = sim.world.state;
  return g.regions.filter((r) => s.holder[r.id] === o && distanceKm(g, r.id, target) <= sim.params.airRangeKm)
    .sort((a, b) => forces(sim, b.id, o, TALLY.aircraft) - forces(sim, a.id, o, TALLY.aircraft))[0].id;
}

describe('magazines', () => {
  it('a wing that fires empties its own magazine, not its nation\'s, and rearms from the arms works once it stops', () => {
    const { sim, g, s, chn, twn, region, held } = war();
    const taipei = region('Taipei'), base = airBase(sim, chn, taipei);
    const wing = formationsAt(s.forms, base, chn, [FORCE.planes]);
    const far = [...s.forms.alive.keys()].filter((i) => s.forms.alive[i] && s.forms.owner[i] === chn && s.forms.arm[i] === FORCE.planes
      && distanceKm(g, s.forms.region[i], taipei) > sim.params.airRangeKm && s.amount[formCell(g, i, FORM.missiles)] > 0);
    const start = held(wing, FORM.missiles), far0 = held(far, FORM.missiles);
    expect(start).toBeGreaterThan(0);
    expect(far0).toBeGreaterThan(0);
    sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', forms: sim.pick(chn, base, 'air'), to: taipei } });
    sim.advance(1);
    expect(held(wing, FORM.missiles)).toBeLessThan(start);
    expect(held(far, FORM.missiles)).toBeGreaterThanOrEqual(far0);
    sim.advance(29);
    const fired = held(wing, FORM.missiles);
    expect(fired).toBeLessThan(start);
    for (const [a, b] of [[chn, twn], [twn, chn]]) sim.order({ owner: a, origin: 'will', act: { verb: 'peace', with: b } });
    sim.advance(60);
    expect(held(wing, FORM.missiles)).toBeGreaterThan(fired);
  }, 60_000);
});

describe('stores', () => {
  it('a landing cut off from friendly ground eats its own stores, and starves only once they run out', () => {
    const cutOff = (storeDays: number) => {
      const { sim, O, chn, twn, region } = war({ storeDays });
      const taichung = region('Taichung');
      // Defenders about a match for the landing, so it stays in the field, cut off, for the fortnight (measured: neither side breaks before day 13 with ten days of stores).
      setForce(sim, taichung, twn, FORCE.troops, 15_500);
      setForce(sim, taichung, chn, FORCE.troops, 40_000);
      return sim.advance(14).map((rep) => rep.supplied[taichung * O + chn]);
    };
    const tenDays = cutOff(10), fourDays = cutOff(4);
    // storeDays is a guess (10 days): the force eats in full until its stores are gone, then lives off the country.
    expect(Math.min(...tenDays.slice(0, 8))).toBeGreaterThan(0.99);
    expect(Math.max(...tenDays.slice(10, 13))).toBeLessThan(0.3);
    expect(Math.min(...fourDays.slice(0, 2))).toBeGreaterThan(0.99);
    expect(Math.max(...fourDays.slice(4, 8))).toBeLessThan(0.3);
  }, 60_000);

  it('a formation on friendly ground keeps its stores full while its district has food and fuel', () => {
    const { sim, s, chn, region, held } = war();
    const forms = formationsAt(s.forms, region('Fuzhou'), chn, [FORCE.troops]);
    const food0 = held(forms, FORM.food);
    expect(food0).toBeGreaterThan(0);
    sim.advance(30);
    expect(held(forms, FORM.food)).toBeGreaterThan(0.95 * food0);
  }, 60_000);
});
