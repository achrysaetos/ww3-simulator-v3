// Rules: every topic as rows of data. Adding coal, chips, or refugees is a new
// KindDef / RecipeDef / DriftDef row here, never new engine code.
//
// Every coefficient is a ParamId into one flat Float64Array. The headless
// harness tunes the game by writing that vector; nothing else changes.
// Rules are immutable after load; a tuned variant is a new Rules value.

import type {
  KindId, Label, ParamId, PropertyId, RecipeId, SettingKey,
} from './ids';
import type { HabitDef } from './habits';

export interface KindDef {
  readonly id: KindId;
  readonly name: string; // 'people', 'food', ... for display and data files only
  readonly unit: string; // 'persons', 'tonnes', 'USD', 'brigade-equivalents', ...
  /** Properties that ride along with this amount, mixed amount-weighted on every inflow. */
  readonly properties: readonly PropertyId[];
  /** Only money: a negative seat balance is debt. Every other kind floors at 0. */
  readonly mayGoNegative: boolean;
  /** Per-day fraction lost with no other cause (spoilage, wear). */
  readonly decay: ParamId;
  /** Whether this kind moves by pressure along links (food, fuel, goods, people) or stays (factories). */
  readonly mobile: boolean;
}

export interface PropertyDef {
  readonly id: PropertyId;
  readonly name: string; // 'mood', 'readiness'
  readonly min: number;
  readonly max: number;
}

/** A term that a driver or capacity reads, always local to the reaction's site. */
export type Read =
  | { readonly t: 'amount'; readonly kind: KindId }                 // cell amount in the site region
  | { readonly t: 'perCapita'; readonly kind: KindId; readonly per: KindId } // amount / amount
  | { readonly t: 'property'; readonly kind: KindId; readonly prop: PropertyId }
  | { readonly t: 'fulfilment'; readonly recipe: RecipeId }         // yesterday's allocation ratio of that recipe here
  | { readonly t: 'setting'; readonly key: SettingKey }             // owner setting (region override wins)
  | { readonly t: 'attribute'; readonly name: string }              // static region fact: arable km2, terrain, port
  | { readonly t: 'seatAmount'; readonly kind: KindId };            // owner-level stock (technology, money)

/** Convert. Leontief: rate = scale * min(capacity, min_i input_i / per_i). */
export interface RecipeDef {
  readonly id: RecipeId;
  readonly name: string; // 'farming', 'eating', 'refining', 'arms production', 'taxation'
  /** `from: 'seat'` draws from the holder's national stock (budget money buys forces). */
  readonly inputs: readonly { readonly kind: KindId; readonly per: ParamId; readonly from: 'region' | 'seat' }[];
  readonly outputs: readonly { readonly kind: KindId; readonly per: ParamId; readonly to: 'region' | 'seat' }[];
  /** Units of work per day the region can host: e.g. factories * param, arable * param, people * param. */
  readonly capacity: { readonly read: Read; readonly per: ParamId };
  /** Multipliers in [0, ..): mood scaling work, a policy knob, technology. Product of (1 + w * read). */
  readonly modifiers: readonly { readonly read: Read; readonly weight: ParamId }[];
  /** Region kinds this recipe is instantiated in. */
  readonly sites: readonly ('land' | 'sea' | 'seat')[];
}

/** Change over time. A property relaxes toward a target, or an amount grows or shrinks linearly. */
export type DriftDef =
  | {
      readonly t: 'relax';
      readonly kind: KindId;
      readonly prop: PropertyId;
      readonly tauDays: ParamId;
      readonly base: ParamId;
      readonly drivers: readonly { readonly read: Read; readonly weight: ParamId }[];
    }
  | {
      readonly t: 'grow'; // births, ageing out, technology accumulation from research spending
      readonly kind: KindId;
      readonly perDay: ParamId;
      readonly drivers: readonly { readonly read: Read; readonly weight: ParamId }[];
    };

/** Flow. One pressure law per mobile kind: rate = capacity * conductance * (scarcity_b - scarcity_a)+. */
export interface FlowDef {
  readonly kind: KindId;
  readonly conductance: ParamId;
  /** Daily need per region that defines scarcity: e.g. food need = people * per-capita ration. */
  readonly need: { readonly read: Read; readonly per: ParamId };
  /** People move on mood difference rather than scarcity; this names the pressure source. */
  readonly pressure: 'scarcity' | { readonly prop: PropertyId };
}

/** Contest. The one plain rule (Lanchester square) shared by every fight, strike, and uprising. */
export interface ContestDef {
  readonly combatKind: KindId;              // forces
  readonly readiness: PropertyId;           // effectiveness multiplier
  readonly supplyKinds: readonly KindId[];  // fuel, food: shortage scales strength
  readonly attrition: ParamId;              // k in dA = -k * E_b
  readonly techWeight: ParamId;             // seat technology per capita scales strength
  readonly terrainAttr: string;             // region attribute multiplying the defender
  readonly strikeYield: ParamId;            // amount destroyed per unit strength-day in a strike
  readonly captureFloor: ParamId;           // defender forces below this with attacker present: region changes owner
  readonly seaDenial: ParamId;              // how strongly a hostile navy share cuts link capacity
}

export interface SettingDef {
  readonly key: SettingKey;
  readonly name: string; // 'tax rate', 'conscription', 'ration share', 'export embargo'
  readonly scope: 'owner' | 'region' | 'ownerPair';
  readonly min: number;
  readonly max: number;
  /** Days between `change` and the new value taking effect. Actions take real time. */
  readonly lagDays: ParamId;
}

export interface ParamDef {
  readonly id: ParamId;
  readonly name: string; // 'farming.output.food', unique, used by calibration reports
  readonly label: Label;
  /** Calibration may move it within these bounds; sourced params usually get tight bounds. */
  readonly bounds: readonly [number, number];
}

export interface Rules {
  readonly kinds: readonly KindDef[];
  readonly properties: readonly PropertyDef[];
  readonly recipes: readonly RecipeDef[];
  readonly drifts: readonly DriftDef[];
  readonly flows: readonly FlowDef[];
  readonly contest: ContestDef;
  readonly settings: readonly SettingDef[];
  /** How owners carry on by themselves. Same params vector, so AI behaviour calibrates too. */
  readonly habits: readonly HabitDef[];
  readonly paramDefs: readonly ParamDef[];
  /** The one place coefficients live. Index with ParamId. */
  readonly params: Float64Array;
}

/** Boundary: parse a rules JSON file (hand-written data, labelled) into Rules. */
export function parseRules(json: unknown): Rules {
  // TODO: validate names unique, every ParamId resolves, every Read names a known kind,
  // recipes reference only declared kinds, bounds contain the value.
  throw new Error('not implemented');
}

/** A tuned variant. Same structure, new coefficients. Used by the harness. */
export function withParams(rules: Rules, params: Float64Array): Rules {
  throw new Error('not implemented');
}

export function paramByName(rules: Rules, name: string): ParamId {
  throw new Error('not implemented');
}
