// ids.ts - branded ints and the one packed reference type everything else shares.
// Every id is a dense index into a typed array. Nothing here allocates.

declare const tag: unique symbol;
type Brand<T, B extends string> = T & { readonly [tag]: B };

export type RegionId = Brand<number, 'Region'>; // land or sea zone, dense 0..R-1
export type OwnerId = Brand<number, 'Owner'>; // dense 0..O-1
export type LinkId = Brand<number, 'Link'>; // dense 0..E-1
export type ColId = Brand<number, 'Col'>; // a column within one Domain
export type RuleId = Brand<number, 'Rule'>; // index into Program.rules; pseudo-rules below
export type OrderId = Brand<number, 'Order'>;
export type FormationId = Brand<number, 'Formation'>;
export type Day = Brand<number, 'Day'>; // integer sim day since snapshot date

/** Where a number lives. Three tables, one Table class. */
export type Domain = 'region' | 'link' | 'owner';

/**
 * One address for "an amount somewhere": domain(2 bits) | col(8) | row(20) packed in an int32.
 * 255 columns and ~1M rows per domain; world needs ~15k regions x ~20 columns.
 * Used as a cause pointer, an order target, a picture key, a harness probe.
 * Domain tag 3 is reserved for "an order" so a cause can point at one (see cause.ts).
 */
export type CellRef = Brand<number, 'Cell'>;

export declare function cell(domain: Domain, col: ColId, row: number): CellRef;
export declare function unpack(c: CellRef): { domain: Domain | 'order'; col: ColId; row: number };
export declare function orderRef(o: OrderId): CellRef;

/** Pseudo-rules that can appear as a cause but are not in the ruleset. */
export const RULE_SNAPSHOT = -1 as RuleId; // initial load
export const RULE_ORDER = -2 as RuleId; // an order's immediate effect (change, give)
export const RULE_NONE = -3 as RuleId;

/** Every number in data carries where it came from. Stored beside the number, never inside it. */
export type Label = 'measured' | 'sourced' | 'guess';
export interface Labelled<T = number> {
  readonly v: T;
  readonly label: Label;
  /** measured: script + input name. sourced: document name. guess: one-line reason. */
  readonly src: string;
}
