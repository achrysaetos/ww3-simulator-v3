// harness.ts - headless year run + calibration. Build step 1 of the design, so it is part of the core API.
// Reads only Sim.truth and the Ruleset. A tuning loop is: edit numbers in ruleset JSON -> run -> read the table.

import type { Ruleset } from './ruleset';
import type { Snapshot, Target } from './snapshot';
import type { Label } from './ids';

export interface Series {
  readonly everyDays: number;
  readonly keys: readonly string[]; // "china.food", "taiwan.people" ...
  readonly values: Float64Array; // [sample][key] row-major
  readonly fingerprintEnd: string;
}

export interface Miss {
  readonly target: Target;
  readonly simulated: number;
  readonly relError: number; // (sim - real)/real
  /** Worst label among the rule params feeding this column: if 'guess', the miss is a tuning job, not a bug. */
  readonly leans: Label;
}

/** Run `days` from a snapshot. Samples totals per owner x column every `everyDays`. */
export declare function runYear(snap: Snapshot, rs: Ruleset, seed: number, days?: number, everyDays?: number): Series;

/** Compare end-of-run totals to snapshot.targets (real 2025 figures). The table the calibration loop reads. */
export declare function score(series: Series, snap: Snapshot, tolerance?: number): { misses: Miss[]; worst: number };

/** Sweep one parameter path over values, return worst-error per value. One axis at a time, on purpose. */
export declare function sweep(snap: Snapshot, rs: Ruleset, path: string, values: number[], seed: number): { value: number; worst: number }[];

/** Determinism gate: run twice, and once from a save/load midpoint; fingerprints must match. */
export declare function checkDeterminism(snap: Snapshot, rs: Ruleset, seed: number, days: number): boolean;

/** Speed gate: ms per simulated year on this machine; the budget is a few seconds in a browser. */
export declare function timeYear(snap: Snapshot, rs: Ruleset): number;
