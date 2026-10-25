import { type Params } from '../rules';
import { KIND, cell, seatHolder, type Geography, type State } from '../world';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { isOccupied } from './shared';

/**
 * Growth and rebuilding. Each region's capacity grows by what its people and firms save of today's
 * output, at the capital-output ratio, and wears out at a steady rate; a war or blockade that cuts
 * output cuts the investment with it. Where the nation still rules, capacity strikes wrecked is
 * rebuilt at a fixed pace; the treasury pays the public share, as much as it takes in taxes, and
 * private owners the rest.
 */
export function investLaws(g: Geography, s: State, P: Params, prev: DayReport, rx: Reactions) {
  const O = g.owners.length;
  // Wear is set so that, at the snapshot, investment less wear grows capacity at the sourced rate.
  const wear = new Float64Array(O);
  for (let o = 0; o < O; o++) wear[o] = g.savings[o] / (P.rebuildCostYears * 365) - g.outputTrend[o];
  for (let r = 0; r < g.regions.length; r++) {
    const o = s.holder[r];
    if (g.regions[r].kind !== 'land' || o < 0 || g.owners[o].depth !== 'deep') continue;
    const cap = cell(r, KIND.capacity), lost = cell(r, KIND.wrecked);
    const net = (g.savings[o] * prev.output[r]) / (P.rebuildCostYears * 365) - wear[o] * s.amount[cap];
    if (net !== 0) {
      rx.begin(LAW.invest, r, Math.abs(net), packLimit(LIMIT.invest, o));
      rx.term(cap, net > 0 ? 1 : -1);
    }
    const wrecked = s.amount[lost];
    if (isOccupied(g, s, r) || wrecked <= P.rebuildMinGap * (s.amount[cap] + wrecked)) continue;
    rx.begin(LAW.rebuild, r, P.rebuildPerDay * wrecked, packLimit(LIMIT.trend, o));
    rx.term(cap, 1);
    rx.term(lost, -1);
    rx.term(cell(seatHolder(g, o), KIND.money), -365 * P.rebuildCostYears * g.revenueShare[o]);
  }
}
