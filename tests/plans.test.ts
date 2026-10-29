import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { BUILD, BUILDS, KIND, cell, gdp0, seatHolder, siteCell, type BuildKind } from '../src/engine/world';
import { raw, sites } from '../tools/data';

function world() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, twn = g.owners.findIndex((o) => o.iso === 'TWN');
  const wreck = (kind: string, where: (r: number) => boolean) => {
    for (const x of g.sites) if (x.kind === kind && x.index >= 0 && s.holder[x.region] === twn && where(x.region)) s.amount[siteCell(g, x.id)] = 0;
  };
  /** Each build under way: who, what and where. */
  const started = () => [...s.building].flatMap((o, i) => (o >= 0 ? [{ owner: g.owners[o].iso, what: Object.keys(BUILD)[i % BUILDS] as BuildKind, at: g.regions[Math.floor(i / BUILDS)].name }] : []));
  return { sim, g, s, twn, wreck, started };
}

describe('nations building by their will (will/build.ts)', () => {
  it('start nothing in an untouched world', () => {
    const w = world();
    w.sim.advance(28);
    expect(w.started()).toEqual([]);
  });

  it('rebuild power plants where they lost them, and only one at a time', () => {
    const w = world();
    const taichung = w.g.regions.find((r) => r.name === 'Taichung')!.id;
    w.wreck('power', (r) => r === taichung);
    w.sim.advance(7);
    expect(w.started()).toEqual([{ owner: 'TWN', what: 'power', at: 'Taichung' }]);
    w.sim.advance(14);
    expect(w.started().filter((x) => x.what === 'power')).toHaveLength(1);
  });

  it('add an LNG terminal when their gas runs short', () => {
    const w = world();
    w.wreck('terminal', () => true);
    w.sim.advance(7);
    expect(w.started()).toEqual([expect.objectContaining({ owner: 'TWN', what: 'terminal' })]);
  });

  it('build nothing while deep in debt', () => {
    const w = world();
    w.wreck('power', () => true);
    w.s.amount[cell(seatHolder(w.g, w.twn), KIND.money)] = -w.sim.params.debtTolerance * gdp0(w.g, w.twn);
    w.sim.advance(7);
    expect(w.started()).toEqual([]);
  });
});
