import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { kmToPoint } from '../src/engine/sites';
import { FORCE, STANCE, forceCell } from '../src/engine/world';
import { raw, sites } from '../tools/data';

function game(player = 'CHN') {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  sim.player = o(player);
  const stance = (a: string, b: string) => sim.world.state.stance[o(a) * O + o(b)];
  const site = (name: string) => g.sites.find((x) => x.name === name)!;
  const planes = (region: number, iso: string) => sim.world.state.amount[forceCell(g, region, o(iso), FORCE.planes)];
  return { sim, g, o, stance, site, planes };
}

/** The player's air bases within range of a site, biggest wing first. */
function basesInRange(sim: Sim, lon: number, lat: number): number[] {
  const g = sim.world.geo, s = sim.world.state, me = sim.player;
  return g.regions.filter((r) => s.holder[r.id] === me && s.amount[forceCell(g, r.id, me, FORCE.planes)] > 0 && kmToPoint(g, r.id, lon, lat) <= sim.params.airRangeKm)
    .sort((a, b) => s.amount[forceCell(g, b.id, me, FORCE.planes)] - s.amount[forceCell(g, a.id, me, FORCE.planes)]).map((r) => r.id);
}

describe('a US base', () => {
  it('struck by China puts the United States at war with China, and its planes are caught on the ground', () => {
    const { sim, stance, site, planes, o } = game();
    const kadena = site('Kadena Air Base');
    expect(kadena.operator).toBe(o('USA'));
    const before = planes(kadena.region, 'USA');
    const from = basesInRange(sim, kadena.lon, kadena.lat);
    expect(from.length).toBeGreaterThan(0);
    for (const b of from) expect(sim.order({ owner: sim.player, origin: 'will', act: { verb: 'strike', from: b, to: kadena.region, site: kadena.id } }).ok).toBe(true);
    expect(stance('USA', 'CHN')).toBe(STANCE.war);
    expect(stance('JPN', 'CHN')).toBe(STANCE.war);
    sim.advance(5);
    expect(planes(kadena.region, 'USA')).toBeLessThan(before * 0.97);
  }, 30_000);

  it('cannot be struck by a nation allied to the one that runs it', () => {
    const { sim, site, o } = game('KOR');
    const kadena = site('Kadena Air Base');
    const from = basesInRange(sim, kadena.lon, kadena.lat);
    const res = sim.order({ owner: o('KOR'), origin: 'will', act: { verb: 'strike', from: from[0], to: kadena.region, site: kadena.id } });
    expect(res.ok).toBe(false);
  });
});
