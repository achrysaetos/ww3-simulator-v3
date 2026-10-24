// Branded primitives and provenance labels shared by every module.
// Brands are minted only by the snapshot parser, the rules loader, and the
// engine's own allocators. Inside the core they are trusted.

declare const brand: unique symbol;
export type Brand<T, B extends string> = T & { readonly [brand]: B };

/** Index into Geography.regions. Land, sea, and seat regions share one space. */
export type RegionId = Brand<number, 'RegionId'>;
/** Index into Geography.links. */
export type LinkId = Brand<number, 'LinkId'>;
/** Index into Structure.owners. Owners can be appended (groups splitting off), never removed. */
export type OwnerId = Brand<number, 'OwnerId'>;
/** Index into Rules.kinds: people, food, fuel, ... The engine never names one. */
export type KindId = Brand<number, 'KindId'>;
/** Index into Rules.properties: mood, readiness, ... */
export type PropertyId = Brand<number, 'PropertyId'>;
/** Index into Rules.recipes. */
export type RecipeId = Brand<number, 'RecipeId'>;
/** Index into Rules.settings: tax rate, conscription, ration share, alert, ... */
export type SettingKey = Brand<number, 'SettingKey'>;
/** Index into Rules.params, the flat calibration vector. */
export type ParamId = Brand<number, 'ParamId'>;

/** Flat index into State.amount. Static cells are region * K + kind; army cells follow. */
export type CellId = Brand<number, 'CellId'>;
/** Flat index into Network reaction arrays. Static reactions keep their index for the whole game. */
export type ReactionId = Brand<number, 'ReactionId'>;

export type IntentId = Brand<number, 'IntentId'>;
export type ArmyId = IntentId; // an army is the forces held by one military intent
export type EventId = Brand<number, 'EventId'>;
export type OrderSeq = Brand<number, 'OrderSeq'>;

/** Whole simulated days since the snapshot date. The internal clock is a fixed daily step. */
export type Day = Brand<number, 'Day'>;
export type Seed = Brand<number, 'Seed'>; // uint32

/** Every input number says where it came from (docs/design.md, rules for building). */
export type Label =
  | { readonly kind: 'measured'; readonly script: string; readonly input: string }
  | { readonly kind: 'sourced'; readonly document: string; readonly locator: string }
  | { readonly kind: 'guess'; readonly note: string };

export interface Labelled<T> {
  readonly value: T;
  readonly label: Label;
}
