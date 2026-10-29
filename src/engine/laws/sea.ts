import { exportLoss } from '../statecraft';
import { type Params } from '../rules';
import { FOOTING, GOOD, GOODS, cell, goodKind, peopleIn, type Geography, type State } from '../world';
import { TALLY, TALLY_KINDS, type Tally } from '../formations';
import type { DayReport, Word } from '../report';
import { ENERGY } from '../goods';
import { atWar, friendly, tradeCut } from './shared';
import { regionShare } from '../sites';

/** Per (sea zone, owner): the share of shipping to that owner a hostile navy denies there, and the share of its energy cargo a quarantine turns back. */
export interface SeaControl {
  readonly denied: Float64Array;
  readonly inspected: Float64Array;
}

/**
 * denied = hostile / (hostile + escorts + floor), hostile being navies at war with the owner.
 * inspected = inspecting / (inspecting + escorts + inspectFloor), inspecting being the ships of nations at
 * peace with it that stand at quarantine toward it; its own, its allies' and its partners' ships there
 * escort the tankers through. Only sea zones are computed. `air` is the day's aircraft weight over
 * each zone by owner (DayReport.skyAir), so the side that holds the air over a lane denies it more.
 */
export function navalDenial(g: Geography, s: State, t: Tally, P: Params, air: ArrayLike<number>): SeaControl {
  const R = g.regions.length, O = g.owners.length;
  const denied = new Float64Array(R * O), inspected = new Float64Array(R * O);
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
      // A partner's ships escort tankers through a quarantine; only allies escort through a blockade.
      let hostile = 0, escort = 0, partner = 0, inspecting = 0;
      for (let j = 0; j < n; j++) {
        const b = there[j];
        if (atWar(s, O, b, o)) hostile += strength[b];
        else if (friendly(s, O, b, o)) escort += strength[b];
        else if (g.partners[b * O + o]) partner += strength[b];
        else if (s.footing[b * O + o] === FOOTING.quarantine) inspecting += strength[b];
      }
      if (hostile > 0) denied[z * O + o] = hostile / (hostile + escort + P.navalFloor);
      if (inspecting > 0) inspected[z * O + o] = inspecting / (inspecting + escort + partner + P.inspectFloor);
    }
  }
  return { denied, inspected };
}

/**
 * Destination owner of a lane's cargo is the holder of the port it ends at. A lane carries what
 * hostile navies along it and damage to the ports at its ends leave open, and its energy cargo what
 * quarantines along it let through. A nation's exports reach market along its open lanes, less what
 * nations it no longer trades with used to buy.
 */
export function lanesOpen(g: Geography, s: State, sea: SeaControl, report: DayReport) {
  const O = g.owners.length, R = g.regions.length;
  const sum = new Float64Array(O), cnt = new Float64Array(O);
  for (const lane of g.lanes) {
    const o = s.holder[lane.to];
    let open = regionShare(g, s, lane.to, 'port') * (lane.from < R ? regionShare(g, s, lane.from, 'port') : 1), passed = 1;
    if (o >= 0) for (const z of lane.via) { open *= 1 - sea.denied[z * O + o]; passed *= 1 - sea.inspected[z * O + o]; }
    report.laneOpen[lane.id] = open;
    report.laneInspected[lane.id] = 1 - passed;
    if (lane.purpose === 'import' && o >= 0) { sum[o] += open; cnt[o]++; }
  }
  for (let o = 0; o < O; o++) {
    let lost = 0;
    for (let b = 0; b < O; b++) if (b !== o && tradeCut(s, O, o, b)) lost += g.tradeShare[o * O + b];
    report.marketsLost[o] = lost = Math.min(1, lost + exportLoss(g, s, o));
    report.exportAccess[o] = (cnt[o] > 0 ? sum[o] / cnt[o] : 1) * (1 - lost);
  }
}

/** The zone on a lane that denies (or inspects) the most, for the why-chain. */
export function worstZone(g: Geography, s: State, laneId: number, denial: Float64Array): number {
  const lane = g.lanes[laneId];
  const o = s.holder[lane.to];
  let best = -1, bd = 0;
  for (const z of lane.via) if (denial[z * g.owners.length + o] > bd) { bd = denial[z * g.owners.length + o]; best = z; }
  return best;
}

/**
 * Each 7th day of a quarantine, its numbers as the inspections announce them: the share of the energy
 * shipping bound for the target that was turned back yesterday (its lanes weighed by the energy they
 * carry), how long the target's LNG and oil last at yesterday's use, and who escorts its tankers: the
 * target and its friends with ships on its inspected lanes.
 */
export function sayQuarantine(g: Geography, s: State, t: Tally, yesterday: DayReport, words: Word[]) {
  const O = g.owners.length, G = GOODS;
  for (let x = 0; x < O; x++) for (let b = 0; b < O; b++) {
    const i = x * O + b;
    if (s.footing[i] !== FOOTING.quarantine || s.day === s.footingDay[i] || (s.day - s.footingDay[i]) % 7 !== 0) continue;
    const stock = new Float64Array(G), need = new Float64Array(G);
    let people = 0, lit = 0;
    for (let r = 0; r < g.regions.length; r++) {
      if (s.holder[r] !== b || g.regions[r].kind !== 'land') continue;
      for (let k = 0; k < G; k++) { stock[k] += s.amount[cell(r, goodKind(k))]; need[k] += yesterday.need[r * G + k]; }
      const n = peopleIn(s, r);
      people += n;
      lit += n * yesterday.energyMet[r];
    }
    const days = (have: number, use: number) => (use > 0 ? have / use : Infinity);
    const zones = new Set(g.lanes.filter((l) => l.purpose === 'import' && s.holder[l.to] === b && yesterday.laneInspected[l.id] > 0).flatMap((l) => l.via));
    const escorts: number[] = [];
    for (let e = 0; e < O; e++) {
      if (e !== x && (e === b || friendly(s, O, e, b) || g.partners[e * O + b]) && [...zones].some((z) => t.amount[(z * O + e) * TALLY_KINDS + TALLY.sailors] >= 1)) escorts.push(e);
    }
    words.push({
      kind: 'quarantine', owner: x, toward: b, week: (s.day - s.footingDay[i]) / 7, inspected: turnedBack(g, s, yesterday, b),
      gasDays: days(stock[GOOD.gas], need[GOOD.gas]), oilDays: days(stock[GOOD.crude] + stock[GOOD.fuel], need[GOOD.fuel]), power: people > 0 ? lit / people : 1, escorts,
    });
  }
}

/** The share of the energy shipping bound for b that quarantines turned back on the report's day, its import lanes weighed by the energy they carry. */
export function turnedBack(g: Geography, s: State, report: DayReport, b: number): number {
  let carried = 0, turned = 0;
  for (const lane of g.lanes) {
    if (lane.purpose !== 'import' || s.holder[lane.to] !== b) continue;
    let energy = 0;
    for (let k = 0; k < GOODS; k++) if (ENERGY[k]) energy += g.goods.laneShare[lane.id * GOODS + k];
    carried += energy;
    turned += energy * report.laneInspected[lane.id];
  }
  return carried > 0 ? turned / carried : 0;
}
