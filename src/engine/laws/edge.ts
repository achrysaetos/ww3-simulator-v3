import { banAt } from '../statecraft';
import { GOOD, GOODS, type Geography, type State } from '../world';
import type { Params } from '../rules';
import type { DayReport } from '../report';
import type { GoodsDay } from './shared';
import { tradeCut } from './shared';

/** Share of a nation's sea lanes open: its export access before the markets it has lost. */
const lanesOf = (report: DayReport, o: number) => (report.marketsLost[o] < 1 ? report.exportAccess[o] / (1 - report.marketsLost[o]) : 0);

/**
 * Leading-edge chips come only from the nations that make them, in their shares of the world's
 * making. A nation that uses chips gets each maker's share as far as both their lanes are open and they still trade
 * and the maker does not withhold chips from it; its own share it always has. It runs on its stock
 * while supply falls short, and once the stock is gone it has only what still arrives. Stocks
 * refill over restockDays once supply is whole.
 */
export function edgeLaws(g: Geography, s: State, P: Params, report: DayReport, day: GoodsDay) {
  const O = g.owners.length, made = g.goods.edge;
  for (let o = 0; o < O; o++) {
    if (g.owners[o].depth !== 'deep' || !(g.goods.use0[o * GOODS + GOOD.chips] > 0)) { day.edgeMet[o] = 1; continue; }
    let supply = made[o];
    for (let m = 0; m < O; m++) {
      if (m === o || made[m] <= 0 || tradeCut(s, O, m, o) || s.ban[banAt(O, m, o, GOOD.chips)]) continue;
      supply += made[m] * lanesOf(report, m) * lanesOf(report, o);
    }
    const full = g.goods.stockDays[o * GOODS + GOOD.chips];
    day.edgeMet[o] = s.edge[o] > 0 ? 1 : supply;
    s.edge[o] = Math.max(0, Math.min(full, s.edge[o] + (supply - 1) + (supply >= 0.999 ? (full - s.edge[o]) / P.restockDays : 0)));
  }
}
