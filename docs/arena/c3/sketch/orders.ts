// orders.ts - the whole order surface. The player, habits and generals all call submit().
// An order is: an owner applies one of seven verbs to a target. It takes real time and has a cause.
//
// Orders do not run their own logic. Each active order is compiled each day into a row in one of two
// scratch lists the four processes already consume:
//   engagements -> contest   (take, strike, hold)
//   transfers   -> flow      (move, give)
// `change` slews a setting column (via post, RULE_ORDER) and `watch` adds a Picture sensor.
// So a verb is a thin mapping onto the four processes, not a fifth system.

import type { CellRef, ColId, Day, FormationId, LinkId, OrderId, OwnerId, RegionId } from './ids';
import type { World, Program } from './world';

export type Verb = 'take' | 'hold' | 'strike' | 'give' | 'move' | 'change' | 'watch';

/** Things an order can name. A `Target` is what the player drags onto. */
export type Target =
  | { readonly kind: 'region'; readonly id: RegionId }
  | { readonly kind: 'link'; readonly id: LinkId }
  | { readonly kind: 'amount'; readonly region: RegionId; readonly col: ColId } // a stock somewhere
  | { readonly kind: 'owner'; readonly id: OwnerId };

/**
 * The seven acts. Payloads are per-verb so a nonsense order (strike with a value, change with no setting)
 * cannot be written. `by` is the formation that carries it out (take/hold/strike/move forces);
 * omit it and the engine picks every own formation that can reach (the "obvious verb" path of drag-and-drop).
 */
export type Act =
  | { readonly verb: 'take'; readonly target: Extract<Target, { kind: 'region' | 'link' }>; readonly by?: FormationId }
  | { readonly verb: 'hold'; readonly target: Extract<Target, { kind: 'region' }>; readonly by?: FormationId }
  | { readonly verb: 'strike'; readonly target: Target; readonly by?: FormationId } // damage a region, link or stock
  | { readonly verb: 'give'; readonly what: Extract<Target, { kind: 'amount' }>; readonly to: OwnerId; readonly qty: number }
  | { readonly verb: 'move'; readonly what: Extract<Target, { kind: 'amount' }> | { readonly kind: 'formation'; readonly id: FormationId }; readonly to: RegionId; readonly qty?: number }
  | { readonly verb: 'change'; readonly setting: CellRef; readonly value: number } // a law/policy/posture cell
  | { readonly verb: 'watch'; readonly target: Extract<Target, { kind: 'region' | 'owner' }>; readonly from?: RegionId };

export interface Order {
  readonly owner: OwnerId;
  readonly act: Act;
  /** Who is speaking. 'will' (the player stepping in) outranks 'habit' on the same conflict key. */
  readonly origin: 'will' | 'habit';
  /** For habits: the picture cell that tripped it. Ends a why-chain at "Beijing estimated X". */
  readonly trigger?: CellRef;
}

/** Refusals are world facts, not permissions: "no formation can reach it", "no such stock there". */
export type Refusal = { readonly ok: false; readonly reason: string };
export type Accepted = { readonly ok: true; readonly id: OrderId; readonly etaDays: number };

export type OrderState = 'underway' | 'done' | 'impossible' | 'superseded' | 'cancelled';

export interface OrderRecord {
  readonly id: OrderId;
  readonly order: Order;
  readonly started: Day;
  state: OrderState;
  /** Days of travel/prep left before effects begin (distance over link speed). Orders take real time. */
  remaining: number;
  /** Why it ended, in world terms ("route cut at link 38"), when state != underway. */
  endedBecause: string | null;
  /** Cause id seen by journal: orderRef(id). */
}

/** Struct-of-arrays per-day scratch the processes read. Rebuilt by advanceOrders; capacity fixed. */
export interface Engagements {
  n: number;
  readonly owner: Int16Array;
  readonly formation: Int32Array;
  readonly region: Int32Array; // target region, or the link's endpoint for a link target
  readonly link: Int32Array; // -1 unless target is a link
  readonly col: Int32Array; // -1 unless target is an amount
  readonly mode: Uint8Array; // 0 take, 1 hold, 2 strike
  readonly order: Int32Array;
}
export interface Transfers {
  n: number;
  readonly col: Int32Array;
  readonly from: Int32Array;
  readonly to: Int32Array;
  readonly qty: Float64Array; // per-day desired
  readonly order: Int32Array;
}

export interface OrderBook {
  readonly records: OrderRecord[]; // append-only; ids are indices. Ended records stay (why-chains cite them).
  readonly active: OrderId[];
  readonly engagements: Engagements;
  readonly transfers: Transfers;
}

/**
 * Validate against the world (structure only), cost it in days, register it.
 * Idempotent per (owner, act key): resubmitting an identical underway order returns the same id.
 * A 'will' order on the same conflict key (same formation, or same setting cell) supersedes a habit order.
 */
export declare function submit(w: World, p: Program, o: Order): Accepted | Refusal;
export declare function cancel(w: World, id: OrderId): void;

/**
 * Daily, first step of the tick. For each active order: count down travel, then emit its
 * engagement/transfer row, slew a setting, or add a sensor. Ends orders whose task became impossible
 * (route cut, target region now held by an ally, formation destroyed): "stops if its task becomes impossible".
 */
export declare function advanceOrders(w: World, p: Program): void;
