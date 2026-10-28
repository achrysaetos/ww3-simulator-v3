import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { BOYCOTT, STATECRAFT, bans } from '../src/engine/statecraft';
import { whyOutput } from '../src/engine/why';
import { BUILD, BUILDS, GOOD, GOODS, KIND, buildCell, cell, gdp0, seatHolder } from '../src/engine/world';
import { raw, sites } from '../tools/data';

/** One lever per twin pair: the same world, one with the player's order, one without. */
function twins(days: number, act: (sim: Sim, o: (iso: string) => number) => void) {
  const make = () => {
    const sim = createSim(raw, sites);
    const o = (iso: string) => sim.world.geo.owners.findIndex((x) => x.iso === iso);
    sim.player = o('KOR');
    return { sim, o };
  };
  const base = make(), lever = make();
  act(lever.sim, lever.o);
  const outputs = (sim: Sim) => {
    const out = new Float64Array(sim.world.geo.owners.length);
    for (const rep of sim.advance(days).slice(-30)) for (let r = 0; r < rep.output.length; r++) if (sim.world.state.holder[r] >= 0) out[sim.world.state.holder[r]] += rep.output[r] / 30;
    return out;
  };
  return { base: base.sim, lever: lever.sim, o: base.o, baseOut: outputs(base.sim), leverOut: outputs(lever.sim) };
}

const fav = (sim: Sim, v: number, a: number) => sim.world.state.favour[v * sim.world.geo.owners.length + a];

describe('statecraft levers', () => {
  it('a gift moves the money at once and warms the receiver for years, not days', () => {
    const t = twins(365, (sim, o) => {
      const s = sim.world.state, g = sim.world.geo, usd = STATECRAFT.giftShare.value * gdp0(g, o('KOR'));
      const before = s.amount[cell(seatHolder(g, o('JPN')), KIND.money)];
      expect(sim.order({ owner: o('KOR'), origin: 'will', act: { verb: 'aid', to: o('JPN'), usd } }).ok).toBe(true);
      expect(s.amount[cell(seatHolder(g, o('JPN')), KIND.money)] - before).toBeCloseTo(usd, 0);
      // Band: a gift of 0.25% of Korea's output, 0.11% of Japan's, warms Japan by 2 to 8 points.
      const warm = fav(sim, o('JPN'), o('KOR')) - sim.world.geo.favourSeed[o('JPN') * g.owners.length + o('KOR')];
      expect(warm).toBeGreaterThan(0.02);
      expect(warm).toBeLessThan(0.08);
    });
    const KOR = t.o('KOR'), JPN = t.o('JPN');
    // A year on, more than half the warmth remains (ease over 730 days), against a twin whose favour only wandered.
    const seed = t.base.world.geo.favourSeed[JPN * t.base.world.geo.owners.length + KOR];
    expect(Math.abs(fav(t.base, JPN, KOR) - seed)).toBeLessThan(t.base.params.wander);
    expect(fav(t.lever, JPN, KOR) - fav(t.base, JPN, KOR)).toBeGreaterThan(0.015);
  }, 60_000);

  it('a chip ban on China costs Korea sales, raises China\'s chip price, cools China and draws a boycott', () => {
    const t = twins(120, (sim, o) => {
      expect(sim.order({ owner: o('KOR'), origin: 'will', act: { verb: 'ban', with: o('CHN'), good: GOOD.chips, on: true } }).ok).toBe(true);
    });
    const KOR = t.o('KOR'), CHN = t.o('CHN'), g = t.base.world.geo;
    const chipPrice = (sim: Sim) => sim.report().price[g.capital[CHN] * GOODS + GOOD.chips];
    // Bands (measured at 120 days): China pays at least 3% more for chips, Korea loses 0.5% to 3% of output.
    expect(chipPrice(t.lever) / chipPrice(t.base)).toBeGreaterThan(1.03);
    const korea = t.leverOut[KOR] / t.baseOut[KOR];
    expect(korea).toBeLessThan(0.995);
    expect(korea).toBeGreaterThan(0.97);
    // China's people turn: at least half the 2019 Japan-Korea fall, within four months.
    const seed = g.favourSeed[CHN * g.owners.length + KOR];
    expect(fav(t.lever, CHN, KOR)).toBeLessThan(seed * (1 - STATECRAFT.banHit.value / 2));
    // China sells Korea nothing it needs, so it answers with a boycott, by the same rule as any ban.
    expect(bans(g, t.lever.world.state, CHN, KOR)).toEqual([BOYCOTT]);
    expect(bans(g, t.base.world.state, CHN, KOR)).toEqual([]);
    // Lifting the ban lifts the answer at China's next review.
    t.lever.order({ owner: KOR, origin: 'will', act: { verb: 'ban', with: CHN, good: GOOD.chips, on: false } });
    t.lever.advance(8);
    expect(bans(g, t.lever.world.state, CHN, KOR)).toEqual([]);
  }, 60_000);

  it('an untouched world keeps every favour near where the polls put it, wandering a little', () => {
    const sim = createSim(raw, sites);
    sim.advance(60);
    const off = Array.from(sim.world.state.favour, (x, i) => Math.abs(x - sim.world.geo.favourSeed[i]));
    // Favour eases over 730 days, so 60 days of a drift of at most `wander` move it a twelfth as far.
    expect(Math.max(...off)).toBeLessThan(sim.params.wander / 6);
    expect(Math.max(...off)).toBeGreaterThan(0);
  }, 60_000);

  it('a finished factory is counted where it stands and named in the output why-chain', () => {
    const sim = createSim(raw, sites, { habits: false });
    const g = sim.world.geo, s = sim.world.state, kor = g.owners.findIndex((x) => x.iso === 'KOR');
    sim.player = kor;
    const at = g.regions.find((r) => r.kind === 'land' && s.holder[r.id] === kor)!.id;
    expect(sim.order({ owner: kor, origin: 'will', act: { verb: 'build', at, what: 'factory' } }).ok).toBe(true);
    s.amount[buildCell(g, at, BUILD.factory)] = 1;
    const done = sim.advance(2).flatMap((r) => r.builds);
    expect(done.some((b) => b.done && b.kind === 'factory' && b.region === at)).toBe(true);
    expect(s.works[at * BUILDS + BUILD.factory]).toBe(1);
    const chain = whyOutput(sim.world, sim.tally, sim.params, sim.causes, sim.report(), sim.intents, at).map((x) => x.text).join(' ');
    expect(chain).toMatch(/new factory opened here adds \$0\.\d\dbn of output a year/);
  }, 60_000);
});
