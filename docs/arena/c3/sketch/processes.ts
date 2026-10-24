// processes.ts - the four processes, nothing else. Each is one function over typed arrays, driven by
// Program rows. All writes go through cause.post(). Rule order and iteration order are fixed, so a tick
// is a pure function of (World, Program) + counter-based Rng. No process knows what "food" or "army" is.
//
// Cost model per daily tick (R regions incl. sea, E directed links, K active engagements):
//   convert  = sum over rules of R         (flat column sweeps; skip rows where driver == 0)
//   flow     = sum over rules of E         (two passes: demand on read-only state, then pro-rata apply)
//   contest  = K                           (only where an engagement or an at-war adjacency exists)
//   drift    = sum over rules of R
// First slice: ~15 convert + ~6 flow + ~2 contest + ~10 drift rules over R=1,100, E~4,500 -> ~65k cell-ops/day,
// ~24M/year. World scale: R=15k, E~60k -> ~0.9M/day, 30 days/s ~ 27M cell-ops/s. Both are far inside budget.

import type { Day } from './ids';
import type { World, Program } from './world';
import type { Ledger } from './cause';

/**
 * 1. CONVERT. For each ConvertRule (array order = priority):
 *   for r in regions with driver[r] > 0:
 *     work   = driver[r] * perDay * prod(scale cols at r)
 *     work   = min(work, stock_i[r] / qty_i for each input i)        // scarcest input limits; no negatives, ever
 *     post(-work*qty_i) for inputs; post(+work*qty_j) for outputs    // src = the driver's CellRef
 * Reads LIVE stock, so earlier rules ration later ones. Priority is data order, not code.
 */
export declare function convert(w: World, p: Program, l: Ledger): void;

/**
 * 2. FLOW. For each FlowRule, for each directed link l (from a to b) whose class is carried:
 *   gap   = pressure(a) - pressure(b),  pressure = stock / ref (ref=1 if null)       // read-only pass
 *   want  = max(0, gap) * stiffness * min(refA, refB)   ; capped at capacity[l]*condition[l]*gate[l]
 *   Then per source, if sum(want) > stock, scale all by stock/sum (pro rata). // apply pass
 *   post(-moved at a), post(+moved at b)  src = link CellRef  <- this is how "the lane was cut" is blamed
 *   carried props are mixed stock-weighted at b; `pays` posts money the other way across owner boundaries.
 * Also consumes World.orders.transfers (move/give) as directed demands with the same capacity limits.
 */
export declare function flow(w: World, p: Program, l: Ledger): void;

/**
 * 3. CONTEST. For each Engagement (and each hostile pair co-located while at war):
 *   A = striker stock * prod(strikerScale); D = defender stock * prod(defenderScale) * (hold ? holdBonus : 1)
 *   post(-kLoss*D) to striker stock, post(-kLoss*A) to defender stock          // square-law attrition, one rule
 *   surplus = max(0, A - D); each EffectTerm posts surplus*per to its column / link condition / prop
 *   capture: if defender stock < flipBelow*startingStock and A > D: regionOwner[r] = striker owner
 *            (an ownership change is journaled as a cause on the region's own cell, src = engagement order)
 * "Hold" is the same rule with the roles reversed and a bonus; there is no separate defence code.
 */
export declare function contest(w: World, p: Program, l: Ledger): void;

/**
 * 4. CHANGE OVER TIME. For each DriftRule, each region:
 *   d = col*growth - col*decay + (target - col)*pull ;  target = clamp(numer/(denom*perHead), lo, hi)
 *   post(d * prod(scale))   src = numer's CellRef when `pull` dominates (so mood blames food, not "drift")
 * Births, wear, mood, technology accrual, and the slew of settings toward ordered values are all this.
 */
export declare function drift(w: World, p: Program, l: Ledger): void;

/** Used by the harness and the Clock to read what just happened without re-scanning: totals touched by day. */
export interface TickReport {
  readonly day: Day;
  readonly postsTouched: number;
  readonly regionFlips: number; // regions that changed owner this day (the Clock slows on these)
  readonly notable: readonly import('./ids').CellRef[]; // cells whose |net change| exceeded engine.causeFloor x stock
}
