// Every change remembers its cause, at two costs, matched to two kinds of change.
//
// Discrete changes (a region changes hands, a setting takes effect, an intent starts
// or ends, a stance flips) are rare. Each is a WorldEvent with an explicit Cause, and
// applyEvent is the only function that produces a new Structure. So every structural
// fact carries the EventId that set it (world.Stamped), and the log is the history.
//
// Continuous changes (amounts moving every day) are never logged per change. The step
// already computes, per reaction, its rate and its single binding constraint (limiter),
// and keeps the running integral `cum`. Checkpoints every 7 days copy cum + limiter.
// A why-question is then comparative statics over two windows: which reaction's
// contribution to this cell moved the most, and what limited it. The limiter points at
// the next fact: another cell (recurse), a link or sea zone (whose denial comes from a
// contest, whose opponent is an intent), a setting or stance (stamped with an event),
// or an intent (whose event names the order). Chains end at an order, a habit, a drift,
// the snapshot, or the edge of what the asking owner knows.
//
// Cost while running: one Float64 add per reaction per day, plus a copy of two arrays
// every 7 days (slice: ~25k reactions -> ~300 KB per checkpoint). Nothing per amount change.

import type { Day, EventId, IntentId, KindId, LinkId, OwnerId, ReactionId, RegionId, SettingKey } from './ids';
import type { Crossing, Law, Limiter, Network } from './network';
import type { Intent, OrderEffect, StampedOrder } from './orders';
import type { Rules } from './rules';
import type { SettingChange, Stance, State, Structure } from './world';

export type StructuralChange =
  | { readonly t: 'holder'; readonly region: RegionId; readonly to: OwnerId }
  | { readonly t: 'stance'; readonly a: OwnerId; readonly b: OwnerId; readonly to: Stance }
  | { readonly t: 'settingScheduled'; readonly change: SettingChange; readonly at: Day }
  | { readonly t: 'settingApplied'; readonly change: SettingChange }
  | { readonly t: 'intentStarted'; readonly intent: Intent }
  | { readonly t: 'intentEnded'; readonly intent: IntentId; readonly why: 'done' | 'impossible' | 'replaced' | 'withdrawn' | 'destroyed' };

export type Cause =
  | { readonly t: 'snapshot' }
  | { readonly t: 'order'; readonly order: StampedOrder; readonly author: Intent['author'] }
  | { readonly t: 'crossing'; readonly reaction: ReactionId | null; readonly limiter: Limiter | null }
  | { readonly t: 'matured'; readonly scheduled: EventId };   // a lagged setting reached its day

export interface WorldEvent {
  readonly id: EventId;
  readonly day: Day;
  readonly change: StructuralChange;
  readonly cause: Cause;
}

/** Append-only. EventIds are dense indices, so lookup by id is an array read. */
export interface EventLog {
  readonly events: WorldEvent[];
}

/**
 * The only writer of Structure. Pure: (structure, event) -> next structure.
 * Idempotent on replay: applying an event whose effect already holds returns the same
 * structure (an intent with a live key replaces; a holder already set is unchanged).
 */
export function applyEvent(st: Structure, ev: WorldEvent, rules: Rules): Structure {
  throw new Error('not implemented');
}

/** Order effects and step crossings become events with causes. Pure. */
export function eventsFromOrder(effects: readonly OrderEffect[], order: StampedOrder, author: Intent['author'], st: Structure, rules: Rules, nextId: EventId): WorldEvent[] {
  throw new Error('not implemented');
}

export function eventsFromCrossings(crossings: readonly Crossing[], day: Day, nextId: EventId): WorldEvent[] {
  throw new Error('not implemented');
}

// ---------------------------------------------------------------- checkpoints

export interface Checkpoint {
  readonly day: Day;
  readonly state: State;          // cloned typed arrays
  readonly structure: Structure;  // shared by reference (persistent)
  readonly cum: Float64Array;     // static reactions only; dynamic ones are keyed below
  readonly limiter: Int32Array;
  readonly dynamicCum: ReadonlyMap<IntentId, Float64Array>;
  readonly eventCount: number;    // events[0, eventCount) were applied
}

/** Ring of checkpoints, every `every` days, keeping `keep` of them (default 7 and 26: half a year). */
export interface History {
  readonly every: number;
  readonly keep: number;
  readonly ring: Checkpoint[];
}

export function maybeCheckpoint(h: History, state: State, st: Structure, net: Network, log: EventLog): void {
  throw new Error('not implemented');
}

// ---------------------------------------------------------------- why

/** What the player clicked. */
export type Fact =
  | { readonly t: 'amount'; readonly region: RegionId; readonly kind: KindId }
  | { readonly t: 'holder'; readonly region: RegionId }
  | { readonly t: 'link'; readonly link: LinkId }
  | { readonly t: 'zone'; readonly region: RegionId }
  | { readonly t: 'setting'; readonly key: SettingKey; readonly region: RegionId }
  | { readonly t: 'stance'; readonly a: OwnerId; readonly b: OwnerId };

export interface WhyStep {
  readonly fact: Fact;
  /** Net change over the window, or the before/after of a discrete fact. */
  readonly change: { readonly from: number; readonly to: number };
  /** The process that carried it: which law, where, along which link. Null for discrete facts. */
  readonly via: { readonly law: Law; readonly site: RegionId; readonly link: LinkId | null; readonly share: number } | null;
}

export type WhyRoot =
  | { readonly t: 'order'; readonly by: OwnerId; readonly order: StampedOrder; readonly author: Intent['author'] }
  | { readonly t: 'drift' }        // births, wear, mood drifting with nothing behind it
  | { readonly t: 'snapshot' }
  | { readonly t: 'unknown' }      // the next fact is outside what the asking owner knows
  | { readonly t: 'depth' };       // chain hit maxDepth

/** Effect first, root last: "Taipei food fell" -> "sea link cut" -> "strait denied" -> "China's fleet holds it" -> order. */
export interface Why {
  readonly steps: readonly WhyStep[];
  readonly root: WhyRoot;
}

export interface WhyQuery {
  readonly asker: OwnerId;
  readonly fact: Fact;
  /** Compare the last `windowDays` with the `windowDays` before. Rounded to checkpoint spacing. */
  readonly windowDays: number;
  readonly maxDepth: number;      // default 5
}

/**
 * Pure read over History + EventLog + live Network. No replay, no step.
 *
 * For an amount: for each reaction with a term on the cell, contribution in window B
 * minus window A (coef * delta cum). Take the largest magnitude in the direction of the
 * change. Emit a step. Follow that reaction's limiter at the latest checkpoint:
 *   Input/Rationed(cell) -> recurse on that amount
 *   Link(link)           -> link condition fact; its fall comes from a Strike intent
 *   Denied(zone)         -> zone fact; the dominant hostile army there -> its intent's event
 *   Setting/Stance       -> the Stamped fact's EventId -> its Cause
 *   Intent/Opponent(id)  -> intentStarted event -> Cause (order or habit) = root
 * For a discrete fact: its Stamped.by event's Cause directly.
 * Each hop checks the asker's knowledge: a fact the asker cannot see ends the chain at 'unknown'.
 */
export function why(q: WhyQuery, h: History, log: EventLog, net: Network, st: Structure, knows: (f: Fact) => boolean): Why {
  throw new Error('not implemented');
}
