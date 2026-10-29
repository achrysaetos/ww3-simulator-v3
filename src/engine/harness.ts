// Checks a simulated year against the real figures in the snapshot. Shared by tools/year.ts and tests.

import type { Sim } from './sim';
import type { DayReport } from './report';
import { GOOD, GOODS, KIND, SETTING, SETTINGS, cell, gdp0, seatHolder, shareOf, peopleIn, type World } from './world';
import { peopleOf } from './formations';
import { START_TREASURY_DAYS } from './snapshot';
import { seedOf } from './beliefs';

/** What the checks read of each day's report; the last day's whole report is the sim's own. */
export type YearDay = Pick<DayReport, 'foodMet' | 'energyMet' | 'imports' | 'exports' | 'battles' | 'captures' | 'politics'>;

/**
 * The parts of a day's report the checks read, copied out so the rest of it can go: a year of whole
 * reports is about 220 MB, which the game never keeps, and collecting it costs the timed run.
 */
export const yearDay = (r: DayReport): YearDay => ({
  foodMet: r.foodMet.slice(), energyMet: r.energyMet.slice(), imports: r.imports.slice(), exports: r.exports.slice(),
  battles: r.battles, captures: r.captures, politics: r.politics,
});

export interface YearRun {
  readonly sim: Sim;
  readonly days: number;
  reports: readonly YearDay[];
}

export interface Check {
  readonly owner: string;
  readonly name: string;
  readonly got: number | string;
  readonly want: string;
  readonly pass: boolean;
}

/**
 * An untouched year is believable when every deep nation grows at its real rate, its population
 * changes at its real rate, nobody goes hungry or short of energy, backing for each government holds where polls put it, imports match real
 * import needs, treasuries hold, and nothing fights.
 */
export function checkYear(run: YearRun): { checks: Check[] } {
  const { sim, days, reports } = run;
  const w = sim.world, last = sim.report();
  const g = w.geo;
  const checks: Check[] = [];
  const years = days / 365;
  for (const o of g.owners) {
    if (o.depth !== 'deep') continue;
    const regions = g.regions.filter((r) => r.kind === 'land' && r.people0 > 0 && w.state.holder[r.id] === o.id);
    const fact = (k: string) => o.facts[k]?.value ?? 0;
    const out0 = regions.reduce((s, r) => s + r.output0, 0);
    const outEnd = regions.reduce((s, r) => s + last.output[r.id], 0);
    const growth = (Math.pow(outEnd / out0, 1 / years) - 1) * 100;
    const wantGrowth = fact('gdpGrowthPct');
    checks.push({ owner: o.iso, name: 'output growth, % a year', got: growth, want: `${wantGrowth.toFixed(2)} +-1.0`, pass: Math.abs(growth - wantGrowth) <= 1.0 });

    // People called up are still the nation's people: a call-up is not a fall in population.
    const p0 = regions.reduce((s, r) => s + r.people0, 0) + g.personnel0[o.id];
    const pEnd = regions.reduce((s, r) => s + peopleIn(w.state, r.id), 0) + inForces(w, o.id);
    const popGrowth = (Math.pow(pEnd / p0, 1 / years) - 1) * 100;
    const wantPop = (fact('birthsPer1000') - fact('deathsPer1000')) / 10;
    checks.push({ owner: o.iso, name: 'population change, % a year', got: popGrowth, want: `${wantPop.toFixed(2)} +-0.15`, pass: Math.abs(popGrowth - wantPop) <= 0.15 });

    let worstFood = 1, worstEnergy = 1;
    for (const rep of reports) for (const r of regions) {
      if (rep.foodMet[r.id] < worstFood) worstFood = rep.foodMet[r.id];
      if (rep.energyMet[r.id] < worstEnergy) worstEnergy = rep.energyMet[r.id];
    }
    checks.push({ owner: o.iso, name: 'worst food need met, any day', got: worstFood, want: '>= 0.98', pass: worstFood >= 0.98 });
    checks.push({ owner: o.iso, name: 'worst energy need met, any day', got: worstEnergy, want: '>= 0.98', pass: worstEnergy >= 0.98 });

    const pw = (f: (r: number) => number) => regions.reduce((s, r) => s + f(r.id) * peopleIn(w.state, r.id), 0) / pEnd;
    // With nothing happening, people's backing for their government stays where the polls put it, give or take its drift.
    const backing = pw((r) => shareOf(w.state, r, KIND.backing)), seed = seedOf(g, w.state, o.id, KIND.backing), band = 0.02 + sim.params.wander;
    checks.push({ owner: o.iso, name: 'backing for the government at year end', got: backing, want: `${seed.toFixed(2)} +-${band.toFixed(2)}`, pass: Math.abs(backing - seed) <= band });

    // Energy trade by value at 2024 prices: crude, fuel, gas and coal bought less sold, against goods.json's.
    const G = GOODS, gd = g.goods, energy = [GOOD.crude, GOOD.fuel, GOOD.gas, GOOD.coal];
    const traded = reports.reduce((s, rep) => s + energy.reduce((a, k) => a + gd.price0[k] * (rep.imports[o.id * G + k] - rep.exports[o.id * G + k]), 0), 0) / years;
    const real = energy.reduce((a, k) => a + gd.price0[k] * gd.net0[o.id * G + k] * 365, 0);
    const ratio = real > 0 ? traded / real : 1;
    checks.push({ owner: o.iso, name: 'energy imports / real net imports', got: ratio, want: '1 +-0.25', pass: Math.abs(ratio - 1) <= 0.25 });

    // Prices hold within a tenth of 2024's when nothing happens, in every region and good.
    let dearest = 1, cheapest = 1;
    for (const r of regions) for (let k = 0; k < G; k++) {
      const x = last.price[r.id * G + k] / gd.price0[k];
      dearest = Math.max(dearest, x);
      cheapest = Math.min(cheapest, x);
    }
    const spread = Math.max(dearest - 1, 1 - cheapest);
    checks.push({ owner: o.iso, name: 'prices at year end, most off 2024', got: spread, want: '0 +-0.10', pass: spread <= 0.1 });

    // The snapshot balances each nation's books, so an untouched treasury should barely move.
    const money = w.state.amount[cell(seatHolder(g, o.id), KIND.money)];
    const drift = ((money - g.spend0[o.id] * START_TREASURY_DAYS) / gdp0(g, o.id) / years) * 100;
    // A nation that has raised its military budget against a buildup it saw pays for it: up to a year of the rise.
    const base = fact('militaryUsd'), budget = w.state.setting[o.id * SETTINGS + SETTING.militaryBudget] * 365;
    const raised = base > 0 ? (Math.max(0, budget - base) / gdp0(g, o.id)) * 100 : 0;
    checks.push({ owner: o.iso, name: 'treasury change, % of output a year', got: drift, want: raised > 0 ? `${(-0.2 - raised).toFixed(2)} to 0.2` : '0 +-0.2', pass: drift <= 0.2 && drift >= -0.2 - raised });
  }
  const battles = reports.reduce((s, rep) => s + rep.battles.length, 0);
  const captures = reports.reduce((s, rep) => s + rep.captures.length, 0);
  checks.push({ owner: 'all', name: 'battle-days in a peaceful year', got: battles, want: '0', pass: battles === 0 });
  checks.push({ owner: 'all', name: 'regions changing hands', got: captures, want: '0', pass: captures === 0 });
  const embargoes = w.state.embargo.reduce((n, x) => n + x, 0);
  checks.push({ owner: 'all', name: 'trade stopped in a peaceful year', got: embargoes, want: '0', pass: embargoes === 0 });
  // Elections come on their real dates, and in a settled year no government falls.
  const events = reports.flatMap((rep) => rep.politics);
  const falls = events.filter((e) => e.kind === 'lost' || e.kind === 'toppled' || e.kind === 'postponed').length;
  checks.push({ owner: 'all', name: 'governments falling or elections put off', got: falls, want: '0', pass: falls === 0 });
  for (const o of g.owners) {
    const due = o.facts.nextElectionDay?.value ?? -1;
    if (due < 0 || due >= days) continue;
    const held = events.filter((e) => e.owner === o.id && e.kind === 'held').length;
    checks.push({ owner: o.iso, name: 'elections held on schedule', got: held, want: '1', pass: held === 1 });
  }
  return { checks };
}

/** The people in a nation's forces, wherever they stand. */
function inForces(w: World, o: number): number {
  const f = w.state.forms;
  let n = 0;
  for (let i = 0; i < f.alive.length; i++) if (f.alive[i] && f.owner[i] === o) n += peopleOf(w.geo, w.state, i);
  return n;
}
