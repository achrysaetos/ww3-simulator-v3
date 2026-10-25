import { type Params } from '../rules';
import { COHORTS, FORCE, KIND, cell, forceCell, seatHolder, type Geography, type State } from '../world';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { atWar, forceTotal, isOccupied, moodPer, people } from './shared';

/**
 * People's simple responses, and the nation's own repair. Under an enemy they are at war with,
 * unhappy people take up arms for their home nation. Where a region is fought over or starving,
 * people flee to the calmest neighbouring region held by the same holder or by their own nation,
 * until only those who would never leave remain. Where the nation still rules, lost output
 * capacity is rebuilt toward its trend; the treasury pays the public share, as much as it
 * takes in taxes, and private owners the rest.
 */
export function peopleLaws(g: Geography, s: State, P: Params, prev: DayReport, rx: Reactions) {
  const O = g.owners.length;
  const fought = new Uint8Array(g.regions.length);
  for (const b of prev.battles) fought[b.region] = 1;
  const grown = g.outputTrend.map((t) => Math.exp(t * s.day));
  for (let r = 0; r < g.regions.length; r++) {
    const reg = g.regions[r], o = s.holder[r], home = g.homeOwner[r];
    if (reg.kind !== 'land' || o < 0) continue;
    const pp = people(s, r);
    if (pp <= 0) continue;
    const m = moodPer(s, r);

    if (isOccupied(g, s, r) && home >= 0 && atWar(s, O, home, o) && m < P.moodBase) {
      const fighters = forceCell(g, r, home, FORCE.troops);
      if (s.amount[fighters] < P.uprisingCap * pp) {
        rx.begin(LAW.uprising, r, P.uprising * pp * (P.moodBase - m) / P.moodBase, packLimit(LIMIT.occupied, r));
        rx.term(fighters, 1);
        rx.term(cell(r, KIND.working), -1);
        rx.term(cell(r, KIND.mood), -m);
      }
    }

    if ((fought[r] || prev.foodMet[r] < P.fleeFoodMet) && pp > P.stayShare * reg.people0) {
      let to = -1, best = -Infinity;
      for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
        const l = g.links[g.adjLink[k]];
        const v = l.a === r ? l.b : l.a;
        if ((s.holder[v] !== o && s.holder[v] !== home) || fought[v] || g.regions[v].kind !== 'land') continue;
        // People under an enemy go to their own side when they can.
        const calm = prev.foodMet[v] + moodPer(s, v) + (o !== home && s.holder[v] === home ? 10 : 0);
        if (calm > best) { best = calm; to = v; }
      }
      if (to >= 0) {
        rx.begin(LAW.flight, r, P.flight * pp, fought[r] ? packLimit(LIMIT.enemy, enemyOf(g, s, r, o)) : packLimit(LIMIT.hunger, r));
        // Whole families leave: each age group in its share of those who go.
        for (const k of COHORTS) {
          const share = s.amount[cell(r, k)] / pp;
          rx.term(cell(r, k), -share);
          rx.term(cell(to, k), share);
        }
        rx.term(cell(r, KIND.mood), -m);
        rx.term(cell(to, KIND.mood), m);
      }
    }

    const nation = g.owners[o].depth === 'deep' ? o : -1;
    if (nation >= 0 && !isOccupied(g, s, r)) {
      const trend = reg.output0 * grown[nation];
      const gap = trend - s.amount[cell(r, KIND.capacity)];
      if (gap > P.rebuildMinGap * trend) {
        rx.begin(LAW.rebuild, r, P.rebuildPerDay * gap, packLimit(LIMIT.trend, nation));
        rx.term(cell(r, KIND.capacity), 1);
        rx.term(cell(seatHolder(g, nation), KIND.money), -365 * P.rebuildCostYears * g.revenueShare[nation]);
      }
    }
  }
}

/** An enemy of the holder with forces in the region, the cause of the fighting there. */
function enemyOf(g: Geography, s: State, r: number, holder: number): number {
  const O = g.owners.length;
  for (let b = 0; b < O; b++) if (atWar(s, O, holder, b) && forceTotal(g, s, r, b) > 0) return b;
  return holder;
}
