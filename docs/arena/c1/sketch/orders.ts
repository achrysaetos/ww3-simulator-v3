// Orders: the single way anything acts, for the player and for every AI owner alike.
//
// The UI gesture is "drag a thing onto a thing". An Order records exactly that:
// who, which verb, the dragged thing, the thing it was dropped on, and an optional
// quantity. Orders never touch amounts. Resolving one yields structural events
// (a new intent, a pending setting, an ended intent). Reactions then realize intents
// over real time at rates the world allows. Limits are consequences, not permissions:
// an infeasible order still becomes an intent, which stalls or ends as impossible.

import type {
  ArmyId, Day, IntentId, KindId, LinkId, OrderSeq, OwnerId, RegionId, SettingKey,
} from './ids';
import type { Lens } from './knowledge';

export type Verb = 'take' | 'hold' | 'strike' | 'give' | 'move' | 'change' | 'watch';

/** Anything the map can show and the player can grab or drop onto. */
export type Thing =
  | { readonly t: 'region'; readonly region: RegionId }
  | { readonly t: 'link'; readonly link: LinkId }
  | { readonly t: 'amount'; readonly region: RegionId; readonly kind: KindId }
  | { readonly t: 'owner'; readonly owner: OwnerId }
  | { readonly t: 'army'; readonly army: ArmyId }
  | { readonly t: 'setting'; readonly key: SettingKey; readonly at: SettingSite };

export type SettingSite =
  | { readonly scope: 'owner' }                                   // the ordering owner's own law
  | { readonly scope: 'region'; readonly region: RegionId }
  | { readonly scope: 'ownerPair'; readonly other: OwnerId };     // embargo, alliance, war

export interface Order {
  readonly by: OwnerId;
  readonly verb: Verb;
  readonly subject: Thing;      // what was dragged (for `change`, the setting)
  readonly target: Thing;       // what it was dropped on (for `change`, the same setting)
  readonly quantity?: number;   // how much to move/give, or the new setting value
}

/** An order as logged for replay: the day it lands and its arrival sequence that day. */
export interface StampedOrder {
  readonly day: Day;
  readonly seq: OrderSeq;
  readonly order: Order;
}

/**
 * What an order turns into. A closed union, so the step and the lens must handle each.
 * Fronts are armies whose task is take or hold; there is no separate front type.
 */
export type Task =
  | { readonly t: 'take'; readonly region: RegionId }                       // advance and capture
  | { readonly t: 'hold'; readonly regions: readonly RegionId[] }           // defend a footprint, incl. sea zones
  | { readonly t: 'strike'; readonly target: Thing }                        // destroy amounts or cut a link
  | { readonly t: 'move'; readonly kind: KindId; readonly from: RegionId; readonly to: RegionId; readonly quantity: number }
  | { readonly t: 'give'; readonly what: Thing; readonly to: OwnerId; readonly quantity: number }
  | { readonly t: 'watch'; readonly target: Thing };

export interface Intent {
  readonly id: IntentId;
  readonly by: OwnerId;
  /** 'will' is the player's hand; 'habit' is the owner's own routine. Will is never overwritten by habit. */
  readonly author: 'will' | 'habit';
  readonly task: Task;
  readonly since: Day;
  /** Armies hold forces in their own cells; non-military intents hold nothing. */
  readonly army: { readonly cells: readonly number[]; readonly footprint: readonly RegionId[] } | null;
  /** One live intent per key per owner. A new intent on the same key replaces the old (idempotent re-issue). */
  readonly key: string;
}

export type Resolution =
  | { readonly ok: true; readonly effects: readonly OrderEffect[] }
  | { readonly ok: false; readonly reason: 'meaningless' };   // e.g. giving a setting to a link

export type OrderEffect =
  | { readonly t: 'startIntent'; readonly author: Intent['author']; readonly task: Task; readonly armyFrom: Thing | null }
  | { readonly t: 'endIntent'; readonly id: IntentId; readonly why: 'replaced' | 'withdrawn' }
  | { readonly t: 'scheduleSetting'; readonly key: SettingKey; readonly at: SettingSite; readonly value: number }
  | { readonly t: 'setStance'; readonly other: OwnerId; readonly stance: 'allied' | 'neutral' | 'hostile' };

/**
 * The verb the UI performs on a plain drag. The ring of seven appears only when this
 * returns `momentous: true` (hard to undo, against a thing's usual purpose, or giving away).
 */
export function obviousVerb(by: OwnerId, subject: Thing, target: Thing, view: OwnerFacts): { verb: Verb; momentous: boolean } {
  // TODO: table over (subject.t, target.t, own/foreign/hostile of each):
  //   army -> foreign region      : take,   momentous (it starts a war if not hostile)
  //   army -> own region          : hold
  //   amount -> own region        : move
  //   amount -> owner             : give,   momentous
  //   region -> owner             : give,   momentous
  //   army -> link | foreign amount: strike, momentous
  //   anything -> foreign region  : watch
  throw new Error('not implemented');
}

/** The facts resolution needs, read from the ordering owner's own Lens (never the truth). */
export type OwnerFacts = Pick<Lens, 'owner' | 'holder' | 'stance'>;

/**
 * Pure. Turns an order into structural effects using the same table for every owner.
 * Uses the ordering owner's facts, never the truth: you can order a strike on a
 * region you wrongly believe is empty, and the world decides what happens.
 * Re-resolving the same order yields the same effects (keys make startIntent idempotent).
 */
export function resolveOrder(order: Order, author: Intent['author'], facts: OwnerFacts): Resolution {
  // TODO: dispatch on order.verb with an exhaustive switch.
  //   take/hold with subject amount(forces) -> startIntent with armyFrom = that amount (forms an army)
  //   take/hold/strike on a non-hostile owner's thing -> also setStance hostile (war is a consequence)
  //   change -> scheduleSetting (lag from rules applied by causes.applyEvent)
  throw new Error('not implemented');
}

/** The stable key that makes "one live intent per thing" hold, e.g. `army:12` or `move:food:340->512`. */
export function intentKey(by: OwnerId, task: Task, army: ArmyId | null): string {
  throw new Error('not implemented');
}
