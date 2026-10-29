import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { effectivePorts, kmToPoint, slotOf } from '../src/engine/sites';
import { why } from '../src/engine/why';
import { BUILD, BUILDS, GOOD, GOODS, KIND, buildCell, cell, seatHolder, siteCell, type BuildKind } from '../src/engine/world';
import type { Params } from '../src/engine/rules';
import { BUILD_DEFS } from '../src/engine/build';
import { raw, sites } from '../tools/data';
import { TALLY } from '../src/engine/formations';
import { forces } from '../tools/setup';

/** A world with no habits, so the only difference between twins is what a test does to one of them. */
function world(params: Partial<Params> = {}) {
  const sim = createSim(raw, sites, { habits: false, params });
  const g = sim.world.geo, s = sim.world.state;
  const own = (iso: string) => g.owners.findIndex((o) => o.iso === iso);
  const twn = own('TWN'), chn = own('CHN');
  return {
    sim, g, s, twn, chn,
    region: (name: string) => g.regions.find((r) => r.name === name)!.id,
    build: (at: number, what: BuildKind, owner = twn) => sim.order({ owner, origin: 'will', act: { verb: 'build', at, what } }),
    work: (at: number, what: BuildKind) => s.amount[buildCell(g, at, BUILD[what])],
    /** Share of Taiwan's normal gas imports landed today. */
    gasLanded: () => sim.report().imports[twn * GOODS + GOOD.gas] / g.goods.net0[twn * GOODS + GOOD.gas],
    money: (o: number) => s.amount[cell(seatHolder(g, o), KIND.money)],
  };
}
type World = ReturnType<typeof world>;

/** Taiwan's LNG terminals from the snapshot, all wrecked and, with repairs off, staying wrecked. */
function wreckTerminals(w: World) {
  for (const t of w.g.sites.filter((x) => x.kind === 'terminal' && x.index >= 0 && w.s.holder[x.region] === w.twn)) w.s.amount[siteCell(w.g, t.id)] = 0;
}

describe('building', () => {
  it('a new LNG terminal ends a gas shortage once it is built, and not before', () => {
    const built = world({ repairPerDay: 0 }), without = world({ repairPerDay: 0 });
    const at = built.region('New Taipei');
    for (const w of [built, without]) wreckTerminals(w);
    expect(built.build(at, 'terminal').ok).toBe(true);
    const short = (w: World, days: number) => {
      let n = 0;
      for (let d = 0; d < days; d++) { w.sim.advance(1); if (w.gasLanded() < 0.1) n++; }
      return n;
    };
    const days = BUILD_DEFS.terminal.days.value;
    // Until it is finished the twins land the same nothing.
    expect(short(built, days - 30)).toBe(short(without, days - 30));
    expect(built.gasLanded()).toBeLessThan(0.01);
    // The treasury pays for it a day's share at a time.
    const paid = without.money(without.twn) - built.money(built.twn), due = (BUILD_DEFS.terminal.costUsd.value * (days - 30)) / days;
    expect(paid).toBeGreaterThan(0.9 * due);
    expect(paid).toBeLessThan(1.2 * due);
    const lateBuilt = short(built, 90), lateWithout = short(without, 90);
    expect(lateWithout).toBe(90);
    expect(lateBuilt).toBeLessThan(40);
    expect(built.gasLanded()).toBeGreaterThan(0.3);
    expect(built.work(at, 'terminal')).toBeCloseTo(1, 6);
  }, 120_000);

  it('a building site struck while under construction is set back, and its why-chain names the strike', () => {
    const calm = world(), struck = world();
    const at = calm.region('New Taipei'), slot = slotOf(calm.g, at, 'terminal'), site = calm.g.sites[slot];
    for (const w of [calm, struck]) expect(w.build(at, 'terminal').ok).toBe(true);
    calm.sim.advance(100);
    struck.sim.advance(100);
    const { g, s, chn } = struck;
    const base = g.regions.filter((r) => s.holder[r.id] === chn && forces(struck.sim, r.id, chn, TALLY.aircraft) > 0)
      .sort((a, b) => kmToPoint(g, a.id, site.lon, site.lat) - kmToPoint(g, b.id, site.lon, site.lat))[0].id;
    const res = struck.sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', forms: struck.sim.pick(chn, base, 'air'), to: at, site: slot } });
    expect(res.ok).toBe(true);
    struck.sim.advance(20);
    calm.sim.advance(20);
    expect(struck.work(at, 'terminal')).toBeLessThan(calm.work(at, 'terminal') - 0.1);
    const chain = why(struck.sim.world, struck.sim.tally, struck.sim.params, struck.sim.causes, struck.sim.report(), struck.sim.intents, buildCell(g, at, BUILD.terminal)).map((x) => x.text).join(' ');
    expect(chain).toMatch(/China ordered an air strike on New Taipei LNG terminal/);
  }, 120_000);

  it('a factory adds capacity only when it is finished, and takes workers from their jobs meanwhile', () => {
    const built = world(), control = world();
    const at = built.region('Taipei'), cap = cell(at, KIND.capacity);
    expect(built.build(at, 'factory').ok).toBe(true);
    const days = BUILD_DEFS.factory.days.value;
    built.sim.advance(days - 10);
    control.sim.advance(days - 10);
    expect(built.sim.report().builders[at]).toBeGreaterThan(0);
    // Workers away building cost output, so less is invested meanwhile: the twin under construction is behind.
    const before = built.s.amount[cap] - control.s.amount[cap];
    expect(before).toBeLessThan(0);
    built.sim.advance(20);
    control.sim.advance(20);
    const added = built.s.amount[cap] - control.s.amount[cap] - before, unit = BUILD_DEFS.factory.costUsd.value / (365 * built.sim.params.rebuildCostYears);
    expect(added).toBeGreaterThan(0.9 * unit);
    expect(added).toBeLessThan(1.1 * unit);
    expect(built.s.building[at * BUILDS + BUILD.factory]).toBe(-1);
  }, 120_000);

  it('a port once built adds to how many troops and supplies its region lands', () => {
    const w = world();
    const at = w.g.regions.find((r) => r.kind === 'land' && r.ports === 0 && slotOf(w.g, r.id, 'port') >= 0 && w.s.holder[r.id] === w.twn)!.id;
    expect(effectivePorts(w.g, w.s, at)).toBe(0);
    w.s.amount[buildCell(w.g, at, BUILD.port)] = 1;
    expect(effectivePorts(w.g, w.s, at)).toBe(1);
    w.s.amount[siteCell(w.g, slotOf(w.g, at, 'port'))] = 0.5;
    expect(effectivePorts(w.g, w.s, at)).toBe(0.5);
  });

  it('is refused on ground the nation does not hold, twice in one place, and where nothing of the kind can go', () => {
    const w = world();
    const taipei = w.region('Taipei'), shanghai = w.region('Shanghai');
    expect(w.build(shanghai, 'factory')).toMatchObject({ ok: false });
    expect(w.build(taipei, 'power').ok).toBe(true);
    expect(w.build(taipei, 'power')).toMatchObject({ ok: false, reason: 'one is already being built here' });
    const inland = w.g.regions.find((r) => r.kind === 'land' && w.s.holder[r.id] === w.twn && slotOf(w.g, r.id, 'port') < 0)!.id;
    expect(w.build(inland, 'port')).toMatchObject({ ok: false, reason: 'there is no coast here' });
  });
});
