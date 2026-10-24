/**
 * The rules of the world, as data.
 *
 * Every topic (farming, industry, taxes, trade, migration, war, blockade,
 * uprising, intelligence) is rows in these tables. The engine has exactly one
 * kernel per process and no topic code. Adding "semiconductors" means one
 * KindRow and a few RuleRows; no TypeScript changes.
 *
 * Every number a human chose carries a Label so the harness can list which
 * guesses dominate an error.
 */

import type { HolderClass, KindId, RuleId, SettingId } from './ids';

export type Label =
  | { readonly kind: 'measured'; readonly script: string; readonly input: string }
  | { readonly kind: 'sourced'; readonly document: string; readonly locator: string }
  | { readonly kind: 'guess'; readonly note: string };

export interface Labeled<T> {
  readonly value: T;
  readonly label: Label;
}

/**
 * Piecewise-linear curve. The engine uses only + - * / sqrt min max and these
 * curves, never Math.exp/pow/log, because those differ in the last bit across
 * JS engines and would break bit-for-bit determinism.
 * Invariant: xs strictly increasing, same length as ys, at least 2 points.
 */
export interface Curve {
  readonly xs: Float64Array;
  readonly ys: Float64Array;
}

// ---------------------------------------------------------------- kinds

/**
 * One row per kind of amount. A property (mood, readiness) is stored as an
 * extensive amount riding on a carrier: moodMass = sum of mood over people.
 * Because it is extensive, every flow, loss and conversion of the carrier
 * moves its property in proportion with no special code, and the reading is
 * moodMass / people. Static facts (area, roughness, coastline) are kinds no
 * rule touches.
 */
export interface KindRow {
  readonly id: KindId;
  readonly name: string; // 'people', 'food', 'moodMass', 'grip', ...
  readonly unit: string; // 'persons', 't', 'USD', 'brigade-eq', ...
  /** Set for property kinds. Display value = this / carrier. */
  readonly carrier?: KindId;
  /** Visible to watchers. Static traits are visible; grip is not. */
  readonly observable: boolean;
  /** Relative noise of an estimate at observation quality 1. */
  readonly estimateNoise: Labeled<number>;
}

// ---------------------------------------------------------------- rules

/** Where a port reads or writes, relative to the holder the rule runs on. */
export type PortSite = 'self' | 'ownerPool';

export interface Port {
  readonly kind: KindId;
  readonly perRun: Labeled<number>;
  readonly site: PortSite;
}

/** Scales a rule's rate. All multipliers of a rule are multiplied together. */
export type Multiplier =
  /** A law or policy value on the holder's owner or the place itself. */
  | { readonly by: 'setting'; readonly setting: SettingId; readonly curve: Curve }
  /** A property reading (e.g. mood = moodMass / people) through a curve. */
  | { readonly by: 'property'; readonly kind: KindId; readonly curve: Curve }
  /** Ratio of one amount to another on the holder (e.g. food per person). */
  | { readonly by: 'ratio'; readonly num: KindId; readonly den: KindId; readonly curve: Curve };

/**
 * Which holders a rule runs on. Tags come from the snapshot ('land', 'sea',
 * 'thin'), so the same recipe can skip sea zones or thin powers.
 */
export interface Scope {
  readonly classes: readonly HolderClass[];
  readonly tags?: readonly string[];
}

/**
 * Convert and change over time share one shape: a holder's own amounts turn
 * into other amounts at a rate. They differ only in the `process` tag, which
 * the why-chain shows ("made by", "aged", "wore out").
 *
 * runs/day = throughputAmount * perThroughput * product(multipliers),
 * then capped by inputs (the resolver scales the bundle).
 *
 * Examples:
 *   farm:    (nothing) -> food, throughput cropland, multiplier ratio(people/cropland)
 *   make:    people + fuel -> goods, throughput factories
 *   eat:     food -> (nothing); shortfall drives moodMass down via 'hunger'
 *   tax:     goods(self) -> money(ownerPool), multiplier setting 'taxRate'
 *   muster:  goods + money(ownerPool) -> forces, multiplier setting 'conscription'
 *   births:  (nothing) -> people, throughput people, process 'change'
 *   wear:    forces -> (nothing), throughput forces, process 'change'
 *   drift:   moodMass -> moodMass toward baseline via curve, process 'change'
 */
export interface TransformRule {
  readonly id: RuleId;
  readonly process: 'convert' | 'change';
  readonly name: string;
  readonly scope: Scope;
  readonly inputs: readonly Port[];
  readonly outputs: readonly Port[];
  readonly throughput: KindId;
  readonly perThroughput: Labeled<number>;
  readonly multipliers: readonly Multiplier[];
}

/** Link classes are snapshot data ('road', 'rail', 'sea', 'pipe', 'border', 'treaty'). */
export type LinkClass = string;

/**
 * Amounts move along links toward need. One rule per (kind, link classes).
 *
 * pressure(h) = stock(h) - want(h), want(h) = wantPer * amount(wantOf, h)
 * flow(a->b)/day = rate * (pressure(a) - pressure(b)) / 2,
 *   capped by link capacity(kind) * link condition, then by stock.
 * A gradient drive (migration) uses a property reading instead of pressure.
 * Crossing an owner border multiplies by the source owner's `borderSetting`
 * (export bans, closed borders) so trade policy is a setting, not code.
 */
export interface FlowRule {
  readonly id: RuleId;
  readonly process: 'flow';
  readonly name: string;
  readonly kind: KindId;
  readonly over: readonly LinkClass[];
  readonly drive:
    | { readonly by: 'need'; readonly wantOf: KindId; readonly wantPer: Labeled<number> }
    | { readonly by: 'gradient'; readonly property: KindId };
  readonly rate: Labeled<number>;
  readonly borderSetting?: SettingId;
}

/**
 * The one plain contest rule, parameterised per use. It runs wherever a task
 * of an attacking verb targets a holder, and wherever a `spontaneous` source
 * (people below a mood threshold) exists.
 *
 * strength(side) = sum(amount(k) * weight(k)) * property curves * terrain
 * Lanchester linear: lossA = lethality * strength(D), lossD = lethality * strength(A)
 * Grip: the target's `grip` amount falls by gripRate * max(0, A - D).
 *   When grip reaches 0 the place's owner flips to the attacker and grip
 *   refills from the attacker's committed forces. Control is an amount that
 *   empties, so it obeys the same delay and cause rules as food.
 * Strike damage: amounts in `damages` fall by A * damage(k).
 * Contested sea zones and land places scale the capacity of links that run
 * through them by D / (A + D): blockade is not a separate rule.
 */
export interface ContestRule {
  readonly id: RuleId;
  readonly process: 'contest';
  readonly name: string; // 'battle', 'strike', 'uprising', 'blockade'
  readonly attacker: Side;
  readonly defender: Side;
  readonly lethality: Labeled<number>;
  readonly gripRate: Labeled<number>;
  readonly damages: readonly { readonly kind: KindId; readonly perStrength: Labeled<number> }[];
  /** Present for contests nobody orders, e.g. uprisings from low mood. */
  readonly spontaneous?: { readonly when: Multiplier; readonly threshold: number };
}

export interface Side {
  readonly weights: readonly { readonly kind: KindId; readonly weight: Labeled<number> }[];
  readonly multipliers: readonly Multiplier[];
}

export type RuleRow = TransformRule | FlowRule | ContestRule;

// ---------------------------------------------------------------- settings

/** A law or policy. Lives on an owner or on a place. Changed only by `change`. */
export interface SettingRow {
  readonly id: SettingId;
  readonly name: string; // 'taxRate', 'conscription', 'exportsTo:<owner>', 'rationing'
  readonly on: 'owner' | 'place';
  readonly min: number;
  readonly max: number;
  readonly initial: Labeled<number>;
  /** Days of effort for a change to take effect; see orders.ts. */
  readonly enactDays: Labeled<number>;
}

// ---------------------------------------------------------------- verbs

export type Verb = 'take' | 'hold' | 'strike' | 'give' | 'move' | 'change' | 'watch';

/**
 * What a verb does to the graph, as data. A task is a holder; its verb row
 * says which rules it drives and when it ends.
 */
export interface VerbRow {
  readonly verb: Verb;
  /** The contest rule a task of this verb feeds, if any. */
  readonly contest?: RuleId;
  /** Hard to undo, against the thing's usual purpose, or gives away what's yours. */
  readonly momentous: boolean;
}

/**
 * Drag-onto inference. First matching row wins. The UI never decides a verb;
 * it asks `inferVerb` with what was dragged and where it was dropped.
 */
export interface DragRow {
  readonly dragged: HolderClass | 'kind';
  readonly target: HolderClass | 'kind';
  readonly relation: 'own' | 'ally' | 'neutral' | 'hostile' | 'any';
  readonly verb: Verb;
}

// ---------------------------------------------------------------- habits

/**
 * An owner's habits: what it does where no will steps in. Read only from the
 * owner's own View, never from truth. Thresholds are on real amounts.
 */
export interface HabitRow {
  readonly name: string;
  readonly when: {
    readonly subject: 'ownPlaces' | 'borderPlaces' | 'ownPool';
    readonly measure: Multiplier; // reuses the property/ratio vocabulary
    readonly below?: number;
    readonly above?: number;
  };
  readonly then: { readonly verb: Verb; readonly setting?: SettingId; readonly value?: number };
  /** Per-owner weights let one table produce different national habits. */
  readonly priority: Labeled<number>;
}

// ---------------------------------------------------------------- sight

/**
 * How well an owner sees a holder today, 0..1. The max of:
 *   presence:  holders it owns (1, read from truth, not stored)
 *   hops:      curve over link hops from its own places and tasks
 *   watchers:  amount of `watcherKind` committed in a `watch` task on or
 *              next to the holder, through a curve
 *   pool:      other owners' pool cells, a flat quality per relation (trade
 *              partners publish budgets)
 * Quality above `refresh` resets the cell's age and redraws its error.
 */
export interface SightRow {
  readonly hops: Curve;
  readonly watcherKind: KindId;
  readonly watchers: Curve;
  readonly poolByRelation: Readonly<Record<'ally' | 'neutral' | 'hostile', Labeled<number>>>;
  readonly refresh: number;
  /** Days an estimate's error stays fixed, so pictures do not flicker. */
  readonly errorWindowDays: number;
}

// ---------------------------------------------------------------- the book

/** Every table, frozen after parse. Rules are sorted by id; ids are dense. */
export interface Rulebook {
  readonly kinds: readonly KindRow[];
  readonly rules: readonly RuleRow[];
  readonly settings: readonly SettingRow[];
  readonly verbs: Readonly<Record<Verb, VerbRow>>;
  readonly drag: readonly DragRow[];
  readonly habits: readonly HabitRow[];
  readonly sight: SightRow;
  /** Kinds the engine itself names. Resolved by name at parse time. */
  readonly well: {
    readonly people: KindId;
    readonly forces: KindId;
    readonly grip: KindId;
    readonly effort: KindId; // progress of a task toward done
    /** 0..1 on links: share of base capacity usable today. Written by contest. */
    readonly condition: KindId;
  };
}

export function evalCurve(curve: Curve, x: number): number {
  throw new Error('not implemented');
}
