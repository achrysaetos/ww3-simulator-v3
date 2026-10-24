/**
 * One day of the world. The only file that writes amounts (in apply).
 *
 * Every process compiles to the same thing: bundles of transfers between
 * cells. A transfer moves `qty` of one kind from a source cell to a target
 * cell, where either end may be VOID (created or destroyed). A bundle is the
 * set of transfers one term makes (one rule at one holder); its transfers
 * scale together so a recipe never consumes without producing.
 *
 *   generate  each process kernel reads start-of-day truth and appends
 *             bundles to the day's TransferBuffer. Kernels never write truth.
 *   resolve   per source cell: demand = sum of qty drawn from it;
 *             cellScale = min(1, stock / demand).
 *             bundleScale = min over the bundle's source cells.
 *             The source cell that set bundleScale is the bundle's limiter.
 *   apply     add scaled qty to targets, subtract from sources, in buffer
 *             order. Record each cell's dominant term into Causes.
 *   discrete  grip at zero flips place owners; tasks update status, end.
 *
 * Because generation reads only start-of-day state and resolution is
 * pro-rata, the result does not depend on rule or holder order except
 * through floating-point summation, which is fixed by buffer order. Buffer
 * order is fixed: process, then rule id, then holder id. That gives bit-for-
 * bit replay in any JS engine.
 *
 * Every number added to the buffer is a plain product of amounts, table
 * coefficients and Curve lookups (see tables.ts on why no Math.exp).
 */

import type { CellId, Day, HolderId, RuleId, TaskId } from './ids';
import type { ContestRule, FlowRule, TransformRule } from './tables';
import type { World } from './world';

export const VOID = -1 as CellId | -1;

/**
 * Preallocated, reused every day. Struct-of-arrays; grows by doubling only on
 * the first days of a run, then never allocates.
 */
export interface TransferBuffer {
  count: number;
  readonly src: Int32Array; // CellId or VOID
  readonly dst: Int32Array; // CellId or VOID
  readonly qty: Float64Array; // wanted, before scaling
  readonly bundle: Int32Array; // index into bundle arrays
  bundleCount: number;
  readonly bundleRule: Int16Array;
  readonly bundleAt: Int32Array; // holder the term ran on
  readonly bundleTask: Int32Array; // TaskId or -1
  /**
   * A limiter known at generation time, e.g. a flow capped by link condition
   * rather than stock. Resolve overrides it if a source stock binds harder.
   */
  readonly bundleLimiter: Int32Array;
  readonly bundleScale: Float64Array; // filled by resolve
}

/** Runs one day: start pending orders, generate, resolve, apply, discrete. Mutates world. */
export function stepDay(world: World, buf: TransferBuffer): void {
  // genOrderStarts(world, buf)       orders.ts: open tasks, bundles move commits into them
  // genTransforms(world, buf)        convert + change
  // genFlows(world, buf)             flow, including task movement and `give`
  // genContests(world, buf)          battles, strikes, uprisings, blockades
  // resolve(world, buf); apply(world, buf)
  // flipOwners(world); updateTasks(world)
  // observe(world)                   knowledge.ts: watchers refresh lenses
  // world.day++
  throw new Error('not implemented');
}

// ---------------------------------------------------------------- generators

/**
 * Convert and change: for each TransformRule, for each holder in its scope,
 * runs = amount(throughput) * perThroughput * product(multipliers);
 * one bundle: inputs VOID-ward, outputs from VOID, each port's site resolved
 * to the holder or its owner's pool.
 * Multipliers read settings of the holder's owner, so laws act through here.
 */
export function genTransforms(world: World, buf: TransferBuffer, rules: readonly TransformRule[]): void {
  throw new Error('not implemented');
}

/**
 * Flow: for each FlowRule, for each link of a matching class, compare the
 * two ends' pressure (or property gradient); one bundle moving the kind from
 * the high end to the low end, capped by capacity * condition. When the cap
 * binds, the bundle's limiter is the link's condition cell, so the why-chain
 * reaches whoever damaged or contested the link.
 *
 * Task cells flow too: a `move` task's committed forces step along the path
 * to its target at the link's speed; a `give` task drains into the target
 * owner's pool along treaty links. Same bundle shape.
 */
export function genFlows(world: World, buf: TransferBuffer, rules: readonly FlowRule[]): void {
  throw new Error('not implemented');
}

/**
 * Contest: for each active task whose verb row names a contest rule, and for
 * each spontaneous contest whose trigger passes, compute both strengths from
 * start-of-day amounts and emit bundles:
 *   attacker losses, defender losses (forces and their readinessMass alike),
 *   grip drain on the target place, damage to target kinds,
 *   condition drain on links whose `via` is the target place.
 * The defender is everything the target's owner has there: the place's own
 * forces plus that owner's tasks spanning the place. Task forces are spread
 * over the task's places in proportion to the places' frontage (a snapshot
 * trait), so generals fight and the player only names the front.
 */
export function genContests(world: World, buf: TransferBuffer, rules: readonly ContestRule[]): void {
  throw new Error('not implemented');
}

// ---------------------------------------------------------------- resolve and apply

/** Pro-rata scaling and limiter attribution. Pure over (truth, buf). */
export function resolve(world: World, buf: TransferBuffer): void {
  throw new Error('not implemented');
}

/**
 * Applies scaled transfers to truth.amount and writes each touched cell's
 * dominant term (largest |scaled delta|) into world.causes; pushes notable
 * ones to the history ring.
 */
export function apply(world: World, buf: TransferBuffer): void {
  throw new Error('not implemented');
}

// ---------------------------------------------------------------- discrete

/**
 * Places whose grip reached zero change owner to the strongest attacker
 * present. The flip is written as an ORDER_RULE cause on the place's grip
 * cell pointing at the attacking task. Contested ties hold the old owner.
 */
export function flipOwners(world: World): void {
  throw new Error('not implemented');
}

/**
 * Derives each task's status from its own deltas today (grip drained on
 * target: advancing; none: stalled; lost places: falling back), marks a task
 * `impossible` when its committed forces are gone or no path exists, and
 * `done` when its target condition is met. Ended tasks return their
 * remaining amounts to the nearest own place and free the slot.
 */
export function updateTasks(world: World): void {
  throw new Error('not implemented');
}

export function createTransferBuffer(initialTransfers: number): TransferBuffer {
  throw new Error('not implemented');
}

export type { Day, HolderId, RuleId, TaskId };
