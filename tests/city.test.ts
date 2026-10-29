import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { allSites } from '../src/engine/snapshot';
import { siteCell } from '../src/engine/world';
import { raw, sites } from '../tools/data';
import { buildPlaces } from '../src/ui/places';
import { fabSites } from '../src/ui/sites';
import { placeLine } from '../src/ui/panel';

const quiet = { dark: false, leaving: '' };

function setup(player: string) {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo;
  sim.player = g.owners.findIndex((o) => o.iso === player);
  const places = buildPlaces([...allSites(sites, raw.goods).sites, ...fabSites(raw.goods.places)], g);
  const place = (name: string) => places.find((p) => p.site.name === name)!;
  return { sim, g, s: sim.world.state, place };
}

describe('a place\'s hover line', () => {
  it('says a plant works, then that it is wrecked and when it was struck', () => {
    const { sim, g, s, place } = setup('CHN');
    const houshi = place('Houshi power station');
    expect(placeLine(sim, houshi, undefined, quiet)).toBe('Houshi power station · 4.2 GW of coal · working');
    s.amount[siteCell(g, houshi.siteId)] = 0.2;
    expect(placeLine(sim, houshi, 3, quiet)).toBe('Houshi power station · 4.2 GW of coal · wrecked, 20% left, struck 4 Jan');
    s.amount[siteCell(g, houshi.siteId)] = 0.7;
    expect(placeLine(sim, houshi, 3, quiet)).toBe('Houshi power station · 4.2 GW of coal · damaged, 70% working, struck 4 Jan');
  });

  it('keeps a foreign site\'s condition hidden until a look has caught it', () => {
    const { sim, g, s, place } = setup('CHN');
    const taichung = place('Taizhong Taichung');
    s.amount[siteCell(g, taichung.siteId)] = 0.1;
    expect(placeLine(sim, taichung, undefined, quiet)).toMatch(/ · condition unseen$/);
  });

  it('a fab goes idle when the grid it draws on fails, and a dark city says its lights are out', () => {
    const { sim, g, s, place } = setup('TWN');
    const fab = place('Hsinchu Science Park');
    expect(placeLine(sim, fab, undefined, quiet)).toBe('Hsinchu Science Park · chip fabs making about 38% of the nation\'s chips (guess) · working');
    for (const x of g.sites) if (x.kind === 'power' && g.homeOwner[x.region] === sim.player) s.amount[siteCell(g, x.id)] = 0;
    sim.advance(2);
    expect(placeLine(sim, fab, undefined, quiet)).toMatch(/ · idle, its district's energy \d+% met$/);
    expect(placeLine(sim, place('Taipei'), undefined, { dark: true, leaving: '' })).toMatch(/^Taipei · [\d.]+m people, the national capital · lights out$/);
  });
});
