/**
 * Orders: the one way anyone changes the world on purpose.
 *
 * The player and every AI owner emit the same Order value. An order is an
 * owner applying a verb to a target, optionally committing amounts. It takes
 * real time because it becomes a task: a holder in the graph that holds the
 * committed amounts and drives rules until it ends.
 *
 * Validation happens once, in `issue`, against the issuing owner's View (you
 * can only order what you know exists) and against truth (you can only commit
 * what you actually hold). Consequences, not permissions: an order that
 * cannot succeed is still accepted if it is well formed; its task goes
 * `impossible` and the front shows why.
 */

import type { Day, HolderId, KindId, OwnerId, SettingId, TaskId } from './ids';
import type { Verb } from './tables';
import type { TransferBuffer } from './step';
import type { World } from './world';

/** A thing the UI or an AI can point at. */
export type Ref =
  | { readonly at: 'holder'; readonly holder: HolderId }
  | { readonly at: 'amount'; readonly holder: HolderId; readonly kind: KindId }
  | { readonly at: 'setting'; readonly holder: HolderId; readonly setting: SettingId };

export interface Commit {
  readonly from: HolderId; // own place, own pool, or own task (to reassign a front)
  readonly kind: KindId;
  readonly qty: number; // Infinity = all of it
}

export interface Order {
  readonly by: OwnerId;
  readonly verb: Verb;
  readonly target: Ref;
  /** Amounts moved into the task holder when it starts. */
  readonly commit: readonly Commit[];
  /** Places the task spans (a front). Empty = the engine picks a path or the target. */
  readonly span: readonly HolderId[];
  /** For change: the new setting value. */
  readonly value?: number;
  /** Day the order starts; defaults to the next step. Replays use it. */
  readonly atDay?: Day;
}

export type IssueResult =
  | { readonly ok: true; readonly task: TaskId; readonly startsOn: Day }
  | { readonly ok: false; readonly reason: 'unknown-target' | 'not-yours' | 'no-task-slot' | 'malformed' };

/**
 * Allocates the task slot now (status 'forming', so the UI has a handle
 * at once) and queues the order for the start of its day. Orders on the same day apply in
 * (owner id, issue sequence) order, which is part of the replay contract.
 * Re-issuing an identical order for a target that already has the same live
 * task from the same owner merges into that task (adds commits) instead of
 * creating a second one, so a habit firing every day is idempotent.
 */
export function issue(world: World, order: Order, origin: 'will' | 'habit'): IssueResult {
  throw new Error('not implemented');
}

/** Ends a task by its owner's will; remaining amounts return home over time. */
export function recall(world: World, by: OwnerId, task: TaskId): void {
  throw new Error('not implemented');
}

/**
 * Drag-onto: what `dragged` onto `target` would do for `by`, from the
 * DragRow table and the relation between owners as `by` knows it.
 * Returns a ready Order plus whether the UI must show the verb ring.
 * A momentous verb never fires from a plain drop; the ring confirms it.
 */
export function inferOrder(
  world: World,
  by: OwnerId,
  dragged: Ref,
  target: Ref,
): { readonly order: Order; readonly momentous: boolean } {
  throw new Error('not implemented');
}

/**
 * Called by stepDay for orders due today: set the task's verb, span and
 * target, and append ORDER_RULE bundles that move committed amounts
 * into the task's cells (so the why-chain reads "moved by China's order").
 * It writes task fields but never amounts: amounts change only in apply.
 * `change` orders become tasks that accrue effort; when effort reaches the
 * setting's enactDays, updateTasks writes the setting and ends the task.
 */
export function genOrderStarts(world: World, buf: TransferBuffer): void {
  throw new Error('not implemented');
}
