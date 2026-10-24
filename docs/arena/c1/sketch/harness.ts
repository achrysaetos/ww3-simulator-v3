// Calibration: run a year headless and score it against real figures.
// The whole tunable surface is Rules.params (one Float64Array with names, labels, bounds),
// so a tuner is: vector in, score out. No engine hooks, no per-topic knobs.

import type { Label, ParamId, Seed } from './ids';
import type { Rules } from './rules';
import type { World0 } from './snapshot';

/** A quantity read from the true State (never a picture) at a sampling day. */
export type Probe =
  | { readonly t: 'ownerTotal'; readonly owner: string; readonly kind: string }               // China total food
  | { readonly t: 'ownerFlow'; readonly owner: string; readonly recipe: string }              // China yearly steel-equivalent goods output
  | { readonly t: 'linkFlow'; readonly from: string; readonly to: string; readonly kind: string } // China -> Japan trade in goods
  | { readonly t: 'regionAmount'; readonly region: string; readonly kind: string };

export interface Target {
  readonly name: string;           // 'China population end-2025'
  readonly probe: Probe;
  readonly day: number;            // when to read it (365 = end of the year)
  readonly value: number;
  readonly label: Label;           // sourced figures, e.g. NBS, FAO, World Bank, SIPRI
  readonly tolerance: number;      // relative; inside it the target is met
  readonly weight: number;
}

export interface RunResult {
  readonly samples: ReadonlyMap<string, Float64Array>; // per target name, value at every sampled day
  readonly millis: number;                             // wall time, for the "a year in a few seconds" budget
}

export interface TargetReport {
  readonly target: Target;
  readonly simulated: number;
  readonly relError: number;
  readonly met: boolean;
  /** Params whose reactions contribute most to the probed quantity, from Network.cum: where to tune. */
  readonly drivers: readonly { readonly param: ParamId; readonly name: string; readonly share: number }[];
}

export interface Report {
  readonly targets: readonly TargetReport[];
  readonly score: number;          // weighted sum of squared relative errors outside tolerance
  readonly guessesInPlay: readonly string[]; // guess-labelled params with large driver share
}

/** Run untouched (player null, all habits) for `days`. Deterministic: same args, same RunResult.samples. */
export function run(world0: World0, rules: Rules, targets: readonly Target[], seed: Seed, days: number): RunResult {
  throw new Error('not implemented');
}

export function compare(world0: World0, rules: Rules, targets: readonly Target[], result: RunResult): Report {
  throw new Error('not implemented');
}

/**
 * Coordinate search over the named free params within their bounds. Each evaluation is
 * one `run`, a few seconds or less, so a few hundred evaluations fit a coffee break.
 * Writes nothing: returns the tuned vector for a script to save into the rules file
 * with label { kind: 'measured', script: 'calibrate.ts', input: <targets file> }.
 */
export function tune(world0: World0, rules: Rules, targets: readonly Target[], free: readonly string[], seed: Seed, budget: number): { params: Float64Array; report: Report } {
  throw new Error('not implemented');
}

