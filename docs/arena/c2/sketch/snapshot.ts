/**
 * The boundary. JSON in, domain types out. Nothing past here validates.
 *
 * Two files enter: the snapshot (facts per place, link and owner on one
 * date, each number labelled) and the rulebook (the tables in tables.ts).
 * They are separate so a calibration run swaps rulebooks over one snapshot.
 * Names are resolved to dense ids here; a rule that names an unknown kind is
 * a parse error with its JSON path, not a runtime surprise.
 */

import type { Label, Labeled, Rulebook } from './tables';
import type { World } from './world';

export interface ParseError {
  readonly path: string; // e.g. 'places[412].amounts.food'
  readonly message: string;
}

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly ParseError[] };

/** Initial value provenance by cell, kept beside the world for the info panel and the harness. */
export interface Provenance {
  labelOf(cell: number): Label | null;
}

/**
 * Wire shape, private to this file in the real code. Shown for reviewers.
 *   places:  { id, name, tags[], centroid, frontage, owner, amounts: {kind: Labeled}, settings }
 *   owners:  { id, name, tags[] ('depth' | 'thin'), amounts, settings, relations: {owner: rel} }
 *   links:   { a, b, class, via?, capacity: {kind: Labeled} }
 */
interface WireSnapshot {
  readonly date: string;
  readonly places: readonly unknown[];
  readonly owners: readonly unknown[];
  readonly links: readonly unknown[];
}

export function parseRulebook(json: unknown): Parsed<Rulebook> {
  throw new Error('not implemented');
}

/**
 * Builds the full World: layout ranges, CSR adjacency, truth arrays,
 * empty lenses for depth owners seeded with what each knew on the date
 * (own region truth, neighbours at refresh quality), cause arrays at -1,
 * task pool of `taskSlots` free slots.
 */
export function buildWorld(snapshotJson: unknown, rules: Rulebook, seed: number, taskSlots: number): Parsed<{ readonly world: World; readonly provenance: Provenance }> {
  throw new Error('not implemented');
}

export type { Labeled, WireSnapshot };
