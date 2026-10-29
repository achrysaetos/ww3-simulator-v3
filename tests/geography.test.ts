import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { findPath } from '../src/engine/orders';
import { NAMING, addFormation, formationName } from '../src/engine/formations';
import { raw, sites } from '../tools/data';

/**
 * Land links with no road, under 5 km of border, between two regions that both touch the sea: the
 * shape a water crossing takes when grown outlines make two shores meet. Each one kept is a real land
 * border or a bridge; a new one must be reviewed here or deleted in data-build/scripts/build.py.
 */
const REVIEWED: Record<string, string> = {
  'Qingdao–Zhucheng': 'the region named Zhucheng holds Huangdao, joined to Qingdao across the mouth of Jiaozhou Bay by the Jiaozhou Bay Bridge and Tunnel (2011, recalled)',
  'Wenzhou–Yuhuanxian': 'the Yueqing Bay Bridge (2018) carries the expressway from Yueqing in Wenzhou to Yuhuan (recalled)',
};

const name = (id: number) => raw.regions[id].name;
const coastal = new Set(raw.links.filter((l) => l.kind === 'coast').flatMap((l) => [l.a, l.b]));
const seaNames = raw.regions.filter((r) => r.kind === 'sea').map((r) => r.name);

describe('geography', () => {
  it('lists every short roadless land link between two coasts, and each is reviewed', () => {
    const suspects = raw.links
      .filter((l) => l.kind === 'land' && l.roads === 0 && l.borderKm < 5 && coastal.has(l.a) && coastal.has(l.b))
      .map((l) => [name(l.a), name(l.b)].sort().join('–'))
      .sort();
    expect(suspects).toEqual(Object.keys(REVIEWED).sort());
  });

  it('sends an army from Quanzhou to Kinmen by sea, through the zone both shores touch', () => {
    const sim = createSim(raw, sites, { habits: false });
    const g = sim.world.geo, s = sim.world.state;
    const chn = g.owners.findIndex((o) => o.iso === 'CHN');
    const id = (n: string) => g.regions.find((r) => r.name === n)!.id;
    const from = id('Quanzhou'), to = id('Jinhu');
    expect(findPath(g, s, sim.tally, chn, from, to, 'army')).toBeNull();
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, from, 'army'), to } }).ok).toBe(true);
    const path = sim.intents.find((i) => i.owner === chn && i.origin === 'will')!.path;
    const shared = raw.links.filter((l) => l.kind === 'coast' && (l.a === from || l.b === from)).map((l) => l.a + l.b - from)
      .filter((z) => raw.links.some((l) => l.kind === 'coast' && ((l.a === z && l.b === to) || (l.b === z && l.a === to))));
    expect(path).toHaveLength(3);
    expect([path[0], path[2]]).toEqual([from, to]);
    expect(shared).toContain(path[1]);
  });

  it('names every sea zone in words, uniquely', () => {
    expect(seaNames.filter((n) => /\d+(\.\d+)?\s*°?\s*[NS]\b|\d+(\.\d+)?\s*°?\s*[EW]\b|^Sea \d/.test(n))).toEqual([]);
    expect(new Set(seaNames).size).toBe(seaNames.length);
    expect(seaNames).toContain('Taiwan Strait off Xiamen');
  });

  it('names a fleet gathered at sea for its sea and the coast it lies off', () => {
    const sim = createSim(raw, sites, { habits: false });
    const g = sim.world.geo, s = sim.world.state, f = s.forms;
    const zone = g.regions.find((r) => r.name === 'Taiwan Strait off Xiamen')!;
    const i = addFormation(g, s, g.owners.findIndex((o) => o.iso === 'PRK'), zone.id, 1, NAMING.garrison, zone.id, 1);
    expect(formationName(g, f, i)).toBe('Taiwan Strait fleet off Xiamen');
  });
});
