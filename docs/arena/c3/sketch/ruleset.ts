// ruleset.ts - ALL topic knowledge. Pure data (JSON-serialisable). No functions.
// "A new kind of thing is a new row": a new amount is a KindDef, a new industry is a ConvertRule,
// a new weapon effect is an EffectTerm, a new law is a SettingDef. No new code path.
// Tuning = editing numbers here by path; the harness does that without recompiling kernels.

import type { Label, Labelled } from './ids';

export type P = Labelled<number>; // a tunable parameter with provenance
export type ColName = string; // "food", "people.mood", "law.conscription". Resolved by compile().

// ---------- what exists ----------

/** An amount kind. `stock` is the quantity column; `props` are intensive columns riding along. */
export interface KindDef {
  name: string; // "people"
  unit: string; // "persons"
  where: 'land' | 'sea' | 'both'; // sea zones hold forces and nothing else in the slice
  /** Property columns, e.g. people.mood, forces.readiness. Each is a per-stock average in [min,max]. */
  props: { name: string; min: number; max: number }[];
  /** false: owners cannot see it exactly (pictures carry it with error). Own regions always exact. */
  watchable: boolean;
  /** Stock may not go below zero; rules ration instead (pro rata). Always true in the slice. */
  nonNegative: true;
}

/** A setting: a law/policy/posture/ceasefire. A column in region/link/owner domain changed with `change`. */
export interface SettingDef {
  name: string; // "law.conscription", "policy.tax", "border.open"
  domain: 'region' | 'link' | 'owner';
  min: number;
  max: number;
  /** Max change per day when ordered. Makes `change` take real time without a special case. */
  slewPerDay: P;
}

// ---------- the four processes, as row shapes ----------

/** Factor list: product of columns (stock, prop or setting) scaling a rate. All in the same row's region. */
export type Scale = ColName[];

export interface Term {
  col: ColName;
  qty: P; // units of col per unit of work
}

/** 1. CONVERT. Inside a region, `driver` does work and turns inputs into outputs. */
export interface ConvertRule {
  process: 'convert';
  name: string; // "farming", "refining", "army-upkeep", "tax"
  driver: ColName; // factories, people, forces...
  perDay: P; // work per driver unit per day at full scale
  scale: Scale; // e.g. ["law.workweek", "people.mood"]
  inputs: Term[]; // consumed; work is limited by the scarcest input (pro-rata rationing)
  outputs: Term[];
  /** Run order = array order. Earlier rules get first call on scarce stock. That IS the priority. */
}

/**
 * 2. FLOW. Amounts move along links toward lower pressure, limited by capacity x link condition.
 * pressure(region) = stock / ref (ref = people for food, a constant for money...).
 * Owner pairs gate it: a link only flows if `gate` (an owner-pair or border setting) > 0.
 */
export interface FlowRule {
  process: 'flow';
  name: string; // "food-by-rail", "fuel-by-sea", "trade-goods", "move-forces"
  col: ColName;
  linkClass: string[]; // which link classes carry it: "road","rail","sea","pipeline","border"
  ref: ColName | null; // pressure denominator; null = raw stock
  stiffness: P; // fraction of the pressure gap moved per day
  gate: ColName | null; // link-domain setting, e.g. "border.open"; null = always
  /** Counter-flow paid for the amount that crosses an owner boundary (trade). */
  pays: { col: ColName; pricePerUnit: P } | null;
  /** Carry the named props along (mood stays with people; readiness with forces), as stock-weighted mix. */
  carries: ColName[];
}

/**
 * 3. CONTEST. One rule shape: square-law attrition between a striking stock and a defending stock.
 *   Astrength = A.stock * A.prop(readiness) * prod(scale)      (likewise D, with hold bonus)
 *   A loses  kLoss * Dstrength per day;  D loses kLoss * Astrength per day   (both clamp at zero)
 * `effects` are what the strike does to the target besides killing the defender: capture, damage.
 */
export interface ContestRule {
  process: 'contest';
  name: string; // "land-battle", "naval-blockade", "air-strike-industry"
  against: 'region' | 'link' | 'amount';
  striker: ColName; // "forces"
  strikerScale: Scale; // ["forces.readiness","tech.military"]
  defender: ColName | null; // null for undefended targets (a link, a stockpile)
  defenderScale: Scale;
  kLoss: P;
  /** Per unit of surplus striker strength per day. */
  effects: EffectTerm[];
  /** Region capture: owner flips when defender stock < flipBelow x its starting stock and striker holds. */
  captures: { flipBelow: P } | null;
}
export type EffectTerm =
  | { kind: 'damage'; col: ColName; perStrength: P } // destroy factories, goods, fuel...
  | { kind: 'cut'; perStrength: P } // lower link condition (sea lane, rail line)
  | { kind: 'unrest'; col: ColName; perStrength: P }; // shove a prop (people.mood)

/** 4. CHANGE OVER TIME. growth/decay and drift of a column toward a target that is a ratio of columns. */
export interface DriftRule {
  process: 'drift';
  name: string; // "births", "equipment-wear", "mood-from-food", "tech-accrual"
  col: ColName;
  /** d col/day = col*growth - col*decay  + (target - col) * pull */
  growth: P;
  decay: P;
  pull: P;
  /** target for `pull`. ratio = numer / (denom * perHead), clamped to [lo,hi]. */
  target: { numer: ColName; denom: ColName; perHead: P; lo: number; hi: number } | null;
  scale: Scale;
}

export type Rule = ConvertRule | FlowRule | ContestRule | DriftRule;

// ---------- how owners decide (data, not code) ----------

/**
 * A habit: when a ratio of the owner's PICTURE crosses a threshold, queue an order template.
 * Same Verb surface as the player. Habits are the whole AI in the first slice.
 */
export interface Habit {
  name: string; // "ration-when-hungry", "cover-fuel-by-trade"
  ownerClass: 'deep' | 'thin' | 'any';
  everyDays: number;
  when: { numer: ColName; denom: ColName; perHead: number; op: '<' | '>'; threshold: number; over: 'own' | 'neighbour' };
  then: OrderTemplate;
}
export type OrderTemplate = { verb: 'change'; setting: ColName; to: number } | { verb: 'give'; col: ColName; fraction: number; toNearestNeed: true } | { verb: 'watch'; nearestRival: true };

// ---------- the bundle ----------

export interface Ruleset {
  version: string;
  kinds: KindDef[];
  settings: SettingDef[];
  rules: Rule[]; // order-significant within each process; processes run convert, flow, contest, drift
  habits: Habit[];
  /** Observation: how fast a watched cell is refreshed and how noisy, per sensor strength unit. */
  observation: { sigmaPerAgeDay: P; sigmaFloor: P; staleCap: P; sensorCol: ColName };
  /** Contest/flow scheduling constants and the cause-journal's significance floor. */
  engine: { dayLength: 1; causeFloor: P; journalCapacity: number };
}

/** Override one parameter by dotted path, e.g. "rules.farming.perDay". Returns a new Ruleset; used by the harness. */
export declare function withParam(rs: Ruleset, path: string, v: number): Ruleset;
export declare function listParams(rs: Ruleset): { path: string; value: number; label: Label; src: string }[];
