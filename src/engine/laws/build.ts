import { type Params } from '../rules';
import { BUILDS, BUILD_KINDS, GOOD, GOODS, KIND, SITE_BUILDS, buildCell, cell, goodKind, seatHolder, type Geography, type SiteBuildKind, type State } from '../world';
import { BUILD_DEFS, CONSTRUCTION } from '../build';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { DONE, slotOf } from '../sites';
import { isOccupied, type GoodsDay } from './shared';

/** guess: the share of a region's workers rebuilding can take, about three times construction's usual share of jobs. */
const REBUILD_HANDS = 0.2;

/**
 * Growth and rebuilding. Each region's capacity grows by what its people and firms save of today's
 * output, at the capital-output ratio, and wears out at a steady rate; a war or blockade that cuts
 * output cuts the investment with it. Where the nation still rules, capacity strikes wrecked is
 * rebuilt at a fixed pace; the treasury pays the public share, as much as it takes in taxes, and
 * private owners the rest. Rebuilding takes materials and workers like any other building.
 */
export function investLaws(g: Geography, s: State, P: Params, prev: DayReport, report: DayReport, rx: Reactions, day: GoodsDay) {
  for (let r = 0; r < g.regions.length; r++) {
    const o = s.holder[r];
    if (g.regions[r].kind !== 'land' || o < 0 || g.owners[o].depth !== 'deep') continue;
    const cap = cell(r, KIND.capacity), lost = cell(r, KIND.wrecked), reg = g.regions[r];
    // Wear is set so that while output keeps up with what the region's workers make of its capacity,
    // investment less wear grows capacity at the sourced rate. Economies whose workforce shrinks keep
    // growing by putting more capital behind each worker, so fewer workers alone do not shrink it (guess).
    const per = g.savings[o] / (P.rebuildCostYears * 365), atWork = reg.working0 > 0 ? Math.min(1.2, s.amount[cell(r, KIND.working)] / reg.working0) : 1;
    const net = per * prev.output[r] - (per * atWork - g.outputTrend[o]) * s.amount[cap];
    if (net !== 0) {
      rx.begin(LAW.invest, r, Math.abs(net), packLimit(LIMIT.invest, o));
      rx.term(cap, net > 0 ? 1 : -1);
    }
    const wrecked = s.amount[lost];
    if (isOccupied(g, s, r) || wrecked <= P.rebuildMinGap * (s.amount[cap] + wrecked)) continue;
    // Rebuilding goes as fast as its pace allows, or as a share of the region's workers can carry it.
    const cost = 365 * P.rebuildCostYears;
    const perUnit = reg.output0 > 0 ? (cost * CONSTRUCTION.labour.value * reg.working0) / reg.output0 : 0;
    const most = perUnit > 0 ? (REBUILD_HANDS * s.amount[cell(r, KIND.working)]) / perUnit : Infinity;
    const rate = Math.min(P.rebuildPerDay * wrecked, most);
    rx.begin(LAW.rebuild, r, rate, rate < P.rebuildPerDay * wrecked ? packLimit(LIMIT.labour, r) : packLimit(LIMIT.trend, o));
    rx.term(cap, 1);
    rx.term(lost, -1);
    rx.term(cell(seatHolder(g, o), KIND.money), -cost * g.revenueShare[o]);
    materials(g, r, rate, cost, report, rx, day);
  }
}

/** guess: building slows only once a region has lost more than a tenth of its working-age people; builders are found until then. */
const SPARE_HANDS = 0.9;

/**
 * Building under way. Each day the work on a thing a nation ordered built moves on by a day of its
 * build time, as far as the region's workers allow, and its treasury pays a day's share of the cost;
 * steel and cement (as coal), fuel and machinery (as chips) come from the region's stocks, so a
 * shortage slows the work. Workers on site are not at their usual jobs. Crews stand down the day
 * after a strike on the work. A finished site counts from the next day; a finished factory or arms
 * works adds its capacity then.
 */
export function constructionLaws(g: Geography, s: State, P: Params, prev: DayReport, report: DayReport, rx: Reactions, day: GoodsDay) {
  const struck = new Set<number>(), bombed = new Set<number>();
  for (const x of prev.strikes) (x.site >= 0 ? struck : bombed).add(x.site >= 0 ? x.site : x.to);
  for (let r = 0; r < g.regions.length; r++) {
    for (let b = 0; b < BUILDS; b++) {
      const i = r * BUILDS + b, o = s.building[i];
      if (o < 0 || s.holder[r] !== o) continue;
      const kind = BUILD_KINDS[b], def = BUILD_DEFS[kind], c = buildCell(g, r, b), done = s.amount[c];
      const limit = packLimit(LIMIT.build, i);
      if (done >= DONE) {
        report.builds.push({ region: r, kind, owner: o, done: true });
        if (b < SITE_BUILDS) continue;
        rx.begin(LAW.construct, r, 1, limit);
        rx.term(c, -done);
        if (kind === 'factory') rx.term(cell(r, KIND.capacity), def.costUsd.value / (365 * P.rebuildCostYears));
        else rx.term(cell(r, KIND.arms), def.size);
        continue;
      }
      if (b < SITE_BUILDS ? struck.has(slotOf(g, r, kind as SiteBuildKind)) : bombed.has(r)) continue;
      const reg = g.regions[r];
      const hands = reg.working0 > 0 ? Math.min(1, s.amount[cell(r, KIND.working)] / (SPARE_HANDS * reg.working0)) : 0;
      const rate = Math.min(1 / def.days.value, 1 - done) * hands;
      if (!(rate > 0)) continue;
      rx.begin(LAW.construct, r, rate, hands < 1 ? packLimit(LIMIT.labour, r) : limit);
      rx.term(c, 1);
      rx.term(cell(seatHolder(g, o), KIND.money), -def.costUsd.value);
      materials(g, r, rate, def.costUsd.value, report, rx, day);
    }
  }
}

/**
 * Terms for what building `usd` a unit at `rate` units a day takes from region r besides money, and
 * its workers: what the market should bring there, and who is away from their usual work.
 */
function materials(g: Geography, r: number, rate: number, usd: number, report: DayReport, rx: Reactions, day: GoodsDay) {
  for (const [k, per] of [[GOOD.coal, CONSTRUCTION.coal.value], [GOOD.fuel, CONSTRUCTION.fuel.value], [GOOD.chips, CONSTRUCTION.chips.value]] as const) {
    rx.term(cell(r, goodKind(k)), -usd * per);
    day.need[r * GOODS + k] += rate * usd * per;
  }
  const reg = g.regions[r], wage = reg.working0 > 0 ? reg.output0 / reg.working0 : 0;
  if (wage > 0) report.builders[r] += (rate * usd * CONSTRUCTION.labour.value) / wage;
}

/**
 * After the day: building that finished is no longer under way, and building in a region that
 * passed to another holder stops, its work left standing for whoever builds there next.
 */
export function finishBuilds(s: State, report: DayReport) {
  for (const ev of report.builds) {
    const i = ev.region * BUILDS + BUILD_KINDS.indexOf(ev.kind);
    s.building[i] = -1;
    if (ev.done) s.works[i]++;
  }
  for (let i = 0; i < s.building.length; i++) {
    const o = s.building[i], r = Math.floor(i / BUILDS);
    if (o < 0 || s.holder[r] === o) continue;
    s.building[i] = -1;
    report.builds.push({ region: r, kind: BUILD_KINDS[i % BUILDS], owner: o, done: false });
  }
}
