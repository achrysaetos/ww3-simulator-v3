// The engine: the world as a reaction network.
//
// All four processes are one shape. A reaction has a rate (units per day) computed by
// its law, and a list of terms (cell, coefficient) it adds rate * coefficient to:
//
//   convert  recipe in a region: -inputs, +outputs           (law: Leontief)
//   flow     along a link: -1 at A, +1 at B                  (law: pressure x capacity)
//   contest  in a region: hostile forces destroy each other  (law: Lanchester square)
//   change   on one cell: births, wear, decay, mood drift    (law: linear / relax)
//
// So a daily step is: rates by law -> ration shared inputs -> scatter terms. One loop
// per law over a contiguous segment, no per-reaction dispatch, no topic code.
//
// Reaction indices for everything implied by geography + rules (every recipe in every
// region, every link x mobile kind, every drift on every cell, one contest slot per
// region) are fixed at load and never move. Rates read Structure (holder, stance,
// settings) each day, so a captured region or a cut link changes a rate, not the index
// space. Only intents (army moves, strikes, transfers) live in a small dynamic segment,
// rebuilt when intents change. Stable indices are what make cause history a flat array.

import type { IntentId, OwnerId, ReactionId, RegionId, Seed } from './ids';
import type { Rules } from './rules';
import type { Geography, State, Structure } from './world';

export const enum Law {
  Recipe = 0,
  Flow = 1,
  Contest = 2,
  Drift = 3,
  Move = 4,     // dynamic: army forces along a route, or a `move` of goods
  Strike = 5,   // dynamic: destroy a target amount or degrade a link
  Transfer = 6, // dynamic: `give` amounts to another owner's seat
}

/**
 * Where a term's cell is found at step time. Seat and army slots resolve through
 * Structure, which is why a captured region's taxes go to its new holder with no rebuild.
 */
export const enum Slot {
  Site = 0,        // the reaction's region
  Other = 1,       // the far end of the reaction's link
  HolderSeat = 2,  // seat of the site region's current holder
  ArmyCell = 3,    // an army cell named in termArg
}

/**
 * Why a reaction ran at the rate it did: the single binding constraint, packed as
 * (LimitKind << 27) | index. The why-chain follows this pointer to the next fact.
 */
export const enum LimitKind {
  None = 0,
  Capacity = 1,   // index: recipe capacity read (factories, arable land, people at work)
  Input = 2,      // index: CellId of the scarcest input (Leontief argmin)
  Rationed = 3,   // index: CellId shared by several reactions and short today
  Link = 4,       // index: LinkId at capacity or degraded (State.linkCondition)
  Denied = 5,     // index: RegionId of the sea zone where a hostile navy cuts the link
  Setting = 6,    // index: setting key; policy throttles it (embargo, ration share)
  Stance = 7,     // index: owner pair; not allowed to trade or flow at all
  Intent = 8,     // index: IntentId driving a dynamic reaction (terminal: leads to an order)
  Opponent = 9,   // index: IntentId of the hostile army a contest is against
}

export type Limiter = number; // packed LimitKind + index

export interface Network {
  readonly count: number;
  /** [start, end) of each Law's segment; static segments first, dynamic last. */
  readonly segment: Int32Array;      // length 2 * lawCount
  readonly staticCount: number;

  // Per reaction (struct of arrays).
  readonly site: Int32Array;         // RegionId
  readonly link: Int32Array;         // LinkId or -1
  readonly def: Int32Array;          // RecipeId | flow def index | drift def index | -1
  readonly intent: Int32Array;       // IntentId for dynamic reactions, else -1

  // Terms (CSR). coef is a ParamId (negative for consumption): rules.params[coef] * sign.
  readonly termPtr: Int32Array;      // length count + 1
  readonly termSlot: Uint8Array;
  readonly termKind: Uint16Array;
  readonly termArg: Int32Array;      // army cell for Slot.ArmyCell, else 0
  readonly termParam: Int32Array;
  readonly termSign: Int8Array;

  // Written by step; read by causes and the lens. Not part of the save file (recomputable).
  readonly rate: Float64Array;       // today's final rate per reaction
  readonly limiter: Int32Array;      // today's binding constraint per reaction
  /** Integral of rate since day 0. Contribution of reaction r to cell c over [a, b] is coef * (cum_b - cum_a). */
  readonly cum: Float64Array;
}

/** Built once from geography and rules. Pure. */
export function compileStatic(geo: Geography, rules: Rules): Network {
  // TODO: for each recipe x region whose kind is in recipe.sites -> Recipe reaction.
  //       for each link x mobile kind (flow defs) -> Flow reaction (skip kinds a link kind cannot carry).
  //       for each region -> one Contest slot (terms filled per day from present forces).
  //       for each drift def x region -> Drift reaction; each kind's decay -> Drift reaction.
  //       ~25k reactions for the slice, ~350k for the whole world.
  throw new Error('not implemented');
}

/**
 * Rebuild only the dynamic segment from live intents, in IntentId order. Called by the
 * sim when an event starts or ends an intent; a no-op otherwise. Returns a new Network
 * sharing every static array with `net`.
 */
export function withIntents(net: Network, geo: Geography, rules: Rules, st: Structure): Network {
  throw new Error('not implemented');
}

/** Something discrete the continuous step noticed. Turned into structural events by causes.ts. */
export type Crossing =
  | { readonly t: 'captured'; readonly region: RegionId; readonly by: OwnerId; readonly contest: ReactionId }
  | { readonly t: 'intentImpossible'; readonly intent: IntentId; readonly limiter: Limiter }
  | { readonly t: 'intentDone'; readonly intent: IntentId }
  | { readonly t: 'armyDestroyed'; readonly intent: IntentId; readonly contest: ReactionId };

export interface StepInput {
  readonly geo: Geography;
  readonly rules: Rules;
  readonly structure: Structure;
  readonly seed: Seed;
}

/**
 * Advance State one day in place. Deterministic: index-order loops, det.ts math only.
 *
 * 1. Derive today's conditions from State + Structure: per-region strength by owner,
 *    per-sea-zone denial for each owner, holder seat per region.
 * 2. Raw rates by law, one tight loop per segment, writing rate[] and limiter[].
 * 3. Ration: demand per cell from negative terms; ratio = min(1, amount / demand); each
 *    reaction's rate *= min ratio over its inputs. Proportional and order-independent,
 *    so two recipes sharing fuel get the same share no matter which was compiled first.
 *    If rationing binds harder than the law's own limit, limiter becomes Rationed(cell).
 * 4. Scatter: amount[cell] += rate * coef for every term; properties mix amount-weighted
 *    on positive terms; floor at 0 unless the kind may go negative.
 * 5. cum += rate. Detect crossings (capture, army wiped out, intent impossible or done).
 */
export function step(state: State, net: Network, input: StepInput): readonly Crossing[] {
  throw new Error('not implemented');
}

// ---------------------------------------------------------------- laws (pure, per segment)

/** Leontief: scale * min(capacity, min_i available_i / per_i), times modifiers. */
export function recipeRates(state: State, net: Network, input: StepInput, from: number, to: number): void {
  throw new Error('not implemented');
}

/**
 * Pressure flow: capacity_eff * conductance * max(0, scarcity_B - scarcity_A), both
 * directions per link, net of the reverse. capacity_eff = base * linkCondition *
 * (1 - denial of the moving owner in every zone the link crosses) * stance gate * setting gate.
 */
export function flowRates(state: State, net: Network, input: StepInput, from: number, to: number): void {
  throw new Error('not implemented');
}

/**
 * The one plain contest rule. In a region where hostile parties hold forces:
 *   E_x = forces_x * readiness_x * (1 + techWeight * tech_x) * supplyRatio_x * (terrain if defender)
 *   loss_x per day = attrition * E_(all hostile to x) * forces_x / sum(forces of x's side)
 * The contest slot writes terms onto each party's force cell; limiter = Opponent(intent).
 * Strikes and uprisings reuse this rule with the struck amount as the passive side.
 */
export function contestRates(state: State, net: Network, input: StepInput, from: number, to: number): void {
  throw new Error('not implemented');
}

/** Linear growth or relaxation toward base + sum(weight * driver) with time constant tau. */
export function driftRates(state: State, net: Network, input: StepInput, from: number, to: number): void {
  throw new Error('not implemented');
}

/** Moves, strikes, transfers: rate bounded by link capacity, striking strength, or quantity left. */
export function intentRates(state: State, net: Network, input: StepInput, from: number, to: number): void {
  throw new Error('not implemented');
}

export function packLimiter(kind: LimitKind, index: number): Limiter {
  return (kind << 27) | index;
}

export function unpackLimiter(l: Limiter): { kind: LimitKind; index: number } {
  return { kind: (l >>> 27) as LimitKind, index: l & 0x7ffffff };
}

