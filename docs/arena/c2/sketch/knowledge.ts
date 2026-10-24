/**
 * What each owner knows, and why things changed, as that owner can tell.
 *
 * The lens is the same shape as truth (see world.ts), so an owner's View is
 * truth for its own holders and its lens elsewhere, through one accessor.
 * The player's map and every AI read only a View. Nothing outside the engine
 * reads World directly.
 */

import type { Day, HolderId, KindId, OwnerId, SettingId, TaskId } from './ids';
import type { TaskStatus, World } from './world';
import type { Verb } from './tables';

// ---------------------------------------------------------------- observing

/**
 * Runs at the end of each day. For each depth owner, for each holder in its
 * sight set (own holders' neighbourhood by hops, watch-task targets, other
 * owners' pools), computes quality q from SightRow; where q >= refresh, sets
 * lens.value = truth * (1 + noise * (1 - q) * e) with e drawn from
 * hash(seed, observer, cell, floor(day / errorWindowDays)), and seenDay = day.
 * Cells not refreshed keep their old value and grow older. Visibility of
 * other owners' tasks is through their amounts at places; enemy fronts are
 * known only as forces seen where they stand.
 *
 * Cost: the sight set is maintained incrementally from own places and task
 * spans, so a day touches only frontier cells, not the whole map.
 */
export function observe(world: World): void {
  throw new Error('not implemented');
}

// ---------------------------------------------------------------- view

export interface Estimate {
  readonly value: number;
  /** Days since last seen. 0 and exact for own holders. null if never seen. */
  readonly age: number | null;
  readonly exact: boolean;
}

export interface TaskView {
  readonly id: TaskId;
  readonly verb: Verb;
  readonly target: HolderId;
  readonly span: readonly HolderId[];
  readonly status: TaskStatus;
  /** Committed amounts left, by kind. */
  readonly holding: readonly { readonly kind: KindId; readonly qty: number }[];
  /** Losses and grip moved today, so a front shows advancing / losses / supply. */
  readonly today: { readonly lost: number; readonly gripMoved: number; readonly supplied: number };
}

/**
 * An owner's picture. Cheap to create (closes over arrays), valid for the
 * current day only. Property kinds read as their carrier ratio (mood, not
 * moodMass) via `reading`.
 */
export interface View {
  readonly observer: OwnerId;
  readonly day: Day;
  amount(holder: HolderId, kind: KindId): Estimate;
  /** Property reading: amount(kind) / amount(carrier). */
  reading(holder: HolderId, kind: KindId): Estimate;
  ownerOf(holder: HolderId): { readonly owner: OwnerId; readonly age: number | null };
  setting(holder: HolderId, setting: SettingId): number | null; // own holders only
  ownTasks(): readonly TaskView[];
  /** Holders whose estimate changed notably today, for the map to repaint. */
  changedToday(): Iterable<HolderId>;
}

export function view(world: World, observer: OwnerId): View {
  throw new Error('not implemented');
}

// ---------------------------------------------------------------- why

export interface CauseStep {
  readonly holder: HolderId;
  readonly kind: KindId;
  /** Rule name ('farm', 'sea trade', 'blockade') or 'order'. */
  readonly how: string;
  readonly delta: number;
  readonly day: Day;
  /** The order behind it, if the observer can see it was an order. */
  readonly by: { readonly owner: OwnerId; readonly verb: Verb } | null;
  /** The observer cannot see this cell; the chain stops here honestly. */
  readonly hidden: boolean;
}

/**
 * Why did this amount change? Walks world.causes from the cell through
 * limiters, at most `maxSteps` (default 6), stopping at an order, a hidden
 * cell, a cycle, or a term with no limiter. A step the observer cannot see
 * is returned once with hidden: true and the walk stops: the player learns
 * "Taipei food fell because the Taiwan Strait lane was cut because something
 * in that sea zone contests it", and only learns it is China's navy if
 * China's forces there are in their lens.
 *
 * Example walk for Taipei food:
 *   food@Taipei      term 'sea trade' on link Keelung-Xiamen, limiter condition@link
 *   condition@link   term 'blockade' at sea zone Strait, task #41
 *   task #41         order: China, strike
 */
export function explain(world: World, observer: OwnerId, holder: HolderId, kind: KindId, maxSteps?: number): readonly CauseStep[] {
  throw new Error('not implemented');
}
