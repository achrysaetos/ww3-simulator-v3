// cause.ts - "every change remembers its cause", as a by-product of the one write path.
//
// Design: every kernel changes a cell ONLY through post(). post() adds the delta and keeps, per touched
// cell, the single largest-magnitude (rule, src) of the tick (the "dominant cause"). At tick close,
// sweep() compares each touched cell's dominant cause with the head of its journal run; if it differs,
// a new run is appended. Steady states (a farm feeding a town every day) write NOTHING after day one.
// The journal is a ring of SoA entries; each cell has a head pointer and each entry a pointer to the
// previous run of the same cell, so "why did X change on day d" is a short linked walk, no scan.
//
// A cause's `src` is itself a CellRef (or an order), so chains cross domains with no extra machinery:
//   region(taipei).food  <- flow rule "food-by-sea", src = link(strait-3).condition  (the lane it rode)
//   link(strait-3).condition <- contest rule "naval-blockade", src = order#412 (China: take sea zone)
//   order#412 <- habit/will, trigger = picture cell the owner acted on.

import type { CellRef, Day, OrderId, RuleId } from './ids';

export interface Journal {
  readonly capacity: number;
  /** Ring-buffer SoA. Index = entry slot. */
  readonly tick: Int32Array; // run start day
  readonly cell: Int32Array;
  readonly rule: Int32Array; // RuleId or a RULE_* pseudo-rule
  readonly src: Int32Array; // CellRef of what drove it (link, other region cell, order), or -1
  readonly delta: Float32Array; // accumulated signed change over the run so far (updated in place on the head)
  readonly prev: Int32Array; // previous run slot for the same cell, -1 at end (or overwritten by the ring)
  /** head[cell index] = slot of current run, -1 if none. Sized to total cells across the three tables. */
  readonly head: Int32Array;
  next: number;
}

/** Per-tick scratch for dominant-cause tracking. Reset by sweep() over touched cells only. */
export interface Ledger {
  readonly domMag: Float32Array; // largest |delta| seen this tick, per cell
  readonly domRule: Int32Array;
  readonly domSrc: Int32Array;
  readonly sum: Float32Array; // net delta this tick, per cell (feeds `delta` of the run)
  readonly touched: Int32Array; // dense list of cells touched this tick
  nTouched: number;
}

/**
 * THE write path. Every process calls this for every change; nothing else mutates a table cell
 * (except createWorld and order-immediate `change`, which also go through post with RULE_ORDER).
 * Hot: inlined small, no allocation. Returns the value actually applied (after clamping to [min,max]).
 */
export declare function post(
  data: Float64Array,
  idx: number, // offset into the table buffer = col*rows+row
  cellIndex: number, // global cell index for ledger/journal (domain base + idx)
  delta: number,
  rule: RuleId,
  src: CellRef | -1,
  ledger: Ledger,
): number;

/** Close the tick: turn dominant causes into journal runs for touched cells, clear scratch. */
export declare function sweep(day: Day, ledger: Ledger, journal: Journal): void;

// ---------- reading ----------

export interface WhyStep {
  cell: CellRef; // the amount that changed
  rule: RuleId; // what changed it
  ruleName: string; // "naval-blockade" (from Program.rules)
  src: CellRef | null; // what drove it; null if the rule acted on this cell alone (e.g. births)
  since: Day; // when this cause began to dominate
  delta: number; // net change under this cause so far
  orderId: OrderId | null; // set when src is an order, ending the chain at a decision
}
export type WhyChain = readonly WhyStep[]; // newest-cause first, <= maxDepth

/**
 * "Why did this change?" For `cell`, find its run at `at` (default now), then follow src's run at the
 * same `at` (not now: the lane was cut LAST week), up to maxDepth (default 6) or until an order or no src.
 * Pure read of Journal + Program; no engine state touched. Cost: O(depth) array hops.
 * Honest about the ring: if a run was overwritten the chain ends with a step whose rule is RULE_NONE.
 */
export declare function why(w: import('./world').World, p: import('./world').Program, cell: CellRef, at?: Day, maxDepth?: number): WhyChain;

/** Journal sizing: ~ (changes of dominant cause per day) x (days kept). Sized from a measured year in the harness. */
export declare function createJournal(totalCells: number, capacity: number): Journal;
export declare function createLedger(totalCells: number): Ledger;
