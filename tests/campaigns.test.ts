import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, STANCE, forceCell } from '../src/engine/world';
import { raw, sites } from '../tools/data';

function game() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  const atWar = (a: string, b: string) => s.stance[o(a) * O + o(b)] === STANCE.war;
  const anyWar = () => s.stance.some((x) => x === STANCE.war);
  const planes = (region: number, iso: string) => s.amount[forceCell(g, region, o(iso), FORCE.planes)];
  /** One strike by the given nation, then every nation is left to its habits. */
  const strikeThenWatch = (iso: string, target: string) => {
    sim.player = o(iso);
    const from = g.regions.find((x) => s.holder[x.id] === o(iso) && planes(x.id, iso) > 0)!.id;
    expect(sim.order({ owner: o(iso), origin: 'will', act: { verb: 'strike', from, to: r(target) } }).ok).toBe(true);
    sim.player = -1;
  };
  return { sim, g, s, O, o, r, atWar, anyWar, strikeThenWatch };
}

describe('a war that goes nowhere', () => {
  it('ends in peace on current lines within a year when no land changes hands (Korea 1951: talks weeks after the front settled)', () => {
    const { sim, atWar, anyWar, strikeThenWatch, g, s } = game();
    strikeThenWatch('KOR', 'Pyongyang');
    expect(atWar('KOR', 'PRK')).toBe(true);
    let peaceDay = -1, moved = 0;
    for (let d = 1; d <= 365 && peaceDay < 0; d++) {
      moved += sim.advance(1)[0].captures.length;
      if (!anyWar()) peaceDay = d;
    }
    expect(moved).toBe(0);
    expect(peaceDay).toBeGreaterThan(30);
    expect(peaceDay).toBeLessThan(365);
    expect(g.regions.every((x) => x.kind !== 'land' || s.holder[x.id] === g.homeOwner[x.id])).toBe(true);
  }, 120_000);
});
