// sim.ts - the public facade. The UI and the harness import ONLY this file (plus type re-exports).
// Small surface on purpose: build, step, submit, look, ask why. Everything else is internal.

import type { CellRef, ColId, Day, OwnerId, RegionId } from './ids';
import type { Ruleset } from './ruleset';
import type { Snapshot } from './snapshot';
import type { Order, Accepted, Refusal, OrderRecord } from './orders';
import type { View } from './knowledge';
import type { WhyChain } from './cause';
import type { TickReport } from './processes';

export type { Order, Act, Target, Verb, Accepted, Refusal } from './orders';
export type { View, Estimate } from './knowledge';
export type { WhyChain, WhyStep } from './cause';
export type { Ruleset } from './ruleset';

export interface Sim {
  readonly day: Day;
  /**
   * One daily tick, fixed order:
   *  1 advanceOrders  2 runHabits  3 convert  4 flow  5 contest  6 drift  7 observe  8 sweep(causes)
   * Deterministic: no wall clock, no Math.random, no Map iteration order, no Date.
   */
  step(): TickReport;
  /** Run n days headless. Same as n x step() with the report folded: this is what the harness uses. */
  run(days: number): void;

  /** The player and every AI speak here. */
  submit(order: Order): Accepted | Refusal;
  cancel(id: import('./ids').OrderId): void;
  orders(owner: OwnerId): readonly OrderRecord[];

  /** What the nation knows. The map renders this; nothing returns truth to the UI. */
  view(owner: OwnerId): View;
  /** Click an amount, ask why. Answerable for own cells and for cells in the owner's picture (the chain is truth-side; see risks). */
  why(cell: CellRef, at?: Day): WhyChain;

  /** For the harness only: god's-eye aggregates. Typed apart from view() so the UI never imports it. */
  readonly truth: Truth;
  /** Bit-exact fingerprint of the world; equal fingerprints = equal worlds. */
  fingerprint(): string;
  /** Opaque, structured-clone-safe save of the world (the three buffers, order book, journal). */
  save(): Uint8Array;
}

export interface Truth {
  total(col: ColId, scope: { owner: OwnerId } | { region: RegionId } | 'world'): number;
  holder(r: RegionId): OwnerId | null;
}

/** Pure construction. Throws only on a malformed Ruleset (a programmer error); data errors come back from parseSnapshot. */
export declare function createSim(snapshot: Snapshot, ruleset: Ruleset, seed: number): Sim;
export declare function loadSim(bytes: Uint8Array, ruleset: Ruleset): Sim;

/**
 * Clock (UI side, ~20 lines): turns real milliseconds and a speed dial into whole sim days.
 * Auto-slows on TickReport.regionFlips / notable cells that are in the player's view. Never prompts.
 * Lives in the UI package; the core has no notion of wall time.
 */
export interface Clock {
  advance(sim: Sim, realMs: number, speed: number /* game days per real second */): void;
}
