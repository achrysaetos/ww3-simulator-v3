import { exportLoss } from '../statecraft';
import { type Params } from '../rules';
import { type Geography, type State } from '../world';
import { TALLY, TALLY_KINDS, type Tally } from '../formations';
import type { DayReport } from '../report';
import { atWar, friendly, tradeCut } from './shared';
import { regionShare } from '../sites';

/**
 * Per (sea zone, owner): the share of shipping to that owner a hostile navy denies there.
 * denial = hostile / (hostile + escorts + floor). Only sea zones are computed. `air` is the day's
 * aircraft weight over each zone by owner (DayReport.skyAir), so the side that holds the air over a
 * lane denies it more.
 */
export function navalDenial(g: Geography, s: State, t: Tally, P: Params, air: ArrayLike<number>): Float64Array {
  const R = g.regions.length, O = g.owners.length;
  const out = new Float64Array(R * O);
  const strength = new Float64Array(O), there = new Int32Array(O);
  const amount = t.amount, readiness = t.readiness, quality = g.quality;
  for (let z = 0; z < R; z++) {
    if (g.regions[z].kind !== 'sea') continue;
    let n = 0, any = false;
    for (let o = 0; o < O; o++) {
      const c = (z * O + o) * TALLY_KINDS;
      // A plane over the lane counts like half an air force member did: a quarter of its fighting weight in sailors.
      strength[o] = amount[c + TALLY.sailors] * quality[o] * readiness[z * O + o] + (0.25 * P.planeWeight * air[z * O + o]) / P.shipWeight;
      if (strength[o] !== 0) there[n++] = o;
      if (strength[o] > 0) any = true;
    }
    if (!any) continue;
    for (let o = 0; o < O; o++) {
      let hostile = 0, escort = 0;
      for (let j = 0; j < n; j++) {
        const b = there[j];
        if (atWar(s, O, b, o)) hostile += strength[b];
        else if (friendly(s, O, b, o)) escort += strength[b];
      }
      if (hostile > 0) out[z * O + o] = hostile / (hostile + escort + P.navalFloor);
    }
  }
  return out;
}

/**
 * Destination owner of a lane's cargo is the holder of the port it ends at. A lane carries what
 * hostile navies along it and damage to the ports at its ends leave open. A nation's exports reach
 * market along its open lanes, less what nations it no longer trades with used to buy.
 */
export function lanesOpen(g: Geography, s: State, denial: Float64Array, report: DayReport) {
  const O = g.owners.length, R = g.regions.length;
  const sum = new Float64Array(O), cnt = new Float64Array(O);
  for (const lane of g.lanes) {
    const o = s.holder[lane.to];
    let open = regionShare(g, s, lane.to, 'port') * (lane.from < R ? regionShare(g, s, lane.from, 'port') : 1);
    if (o >= 0) for (const z of lane.via) open *= 1 - denial[z * O + o];
    report.laneOpen[lane.id] = open;
    if (lane.purpose === 'import' && o >= 0) { sum[o] += open; cnt[o]++; }
  }
  for (let o = 0; o < O; o++) {
    let lost = 0;
    for (let b = 0; b < O; b++) if (b !== o && tradeCut(s, O, o, b)) lost += g.tradeShare[o * O + b];
    report.marketsLost[o] = lost = Math.min(1, lost + exportLoss(g, s, o));
    report.exportAccess[o] = (cnt[o] > 0 ? sum[o] / cnt[o] : 1) * (1 - lost);
  }
}

/** The zone on a lane that denies the most, for the why-chain. */
export function worstZone(g: Geography, s: State, laneId: number, denial: Float64Array): number {
  const lane = g.lanes[laneId];
  const o = s.holder[lane.to];
  let best = -1, bd = 0;
  for (const z of lane.via) if (denial[z * g.owners.length + o] > bd) { bd = denial[z * g.owners.length + o]; best = z; }
  return best;
}
