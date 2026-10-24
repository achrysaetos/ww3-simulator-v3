/**
 * Headless calibration. Runs a year in Node, compares to real 2025 figures,
 * and tells you which labelled guesses move the error most.
 *
 *   const report = calibrate(snapshot, rulebook, targets, { seed: 1, days: 365 });
 *   report.misses           // targets outside tolerance, worst first
 *   report.sensitivity      // guess-labelled coefficients ranked by effect
 *
 * Because every rate is a row with a Label, tuning is editing JSON. The
 * harness never edits files; it returns patches a script can apply.
 */

import type { Label, Labeled } from './tables';

/** What to measure, in snapshot names so targets survive id changes. */
export type Probe =
  /** Stock of a kind summed over an owner's places (and pool) on the last day. */
  | { readonly by: 'stock'; readonly owner: string; readonly kind: string }
  /** Total runs of a rule for an owner over the run (e.g. 'farm' = food made). */
  | { readonly by: 'ruleTotal'; readonly owner: string; readonly rule: string }
  /** Flow total over links of a class between two owners (trade). */
  | { readonly by: 'flowBetween'; readonly from: string; readonly to: string; readonly rule: string };

export interface Target {
  readonly name: string; // 'Japan rice output 2025'
  readonly probe: Probe;
  readonly real: Labeled<number>; // sourced, usually
  readonly tolerance: number; // relative, e.g. 0.1
}

/** Points at one coefficient in the rulebook JSON, by rule name and field path. */
export interface Knob {
  readonly rule: string;
  readonly path: string; // 'perThroughput' | 'inputs[1].perRun' | 'lethality' ...
  readonly label: Label;
}

export interface Patch {
  readonly knob: Knob;
  readonly value: number;
}

export interface CalibrationReport {
  readonly results: readonly { readonly target: Target; readonly simulated: number; readonly relError: number }[];
  readonly misses: readonly string[];
  /** Each guess knob nudged +-10% one at a time; d(total error)/d(knob). */
  readonly sensitivity: readonly { readonly knob: Knob; readonly effect: number }[];
  readonly msPerDay: number;
}

export function calibrate(
  snapshotJson: unknown,
  rulebookJson: unknown,
  targets: readonly Target[],
  options: { readonly seed: number; readonly days: number; readonly sensitivity?: boolean },
): CalibrationReport {
  throw new Error('not implemented');
}

/** Applies patches to rulebook JSON (pure), for sweeps and for writing tuned values back via a script. */
export function patchRulebook(rulebookJson: unknown, patches: readonly Patch[]): unknown {
  throw new Error('not implemented');
}

/** Every Labeled coefficient in a rulebook, so a sweep can target all guesses at once. */
export function knobs(rulebookJson: unknown): readonly Knob[] {
  throw new Error('not implemented');
}
