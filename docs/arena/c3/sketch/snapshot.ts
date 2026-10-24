// snapshot.ts - the ONLY place raw JSON is touched. Parse, then trust types everywhere else.

import type { Labelled, Label } from './ids';
import type { Ruleset } from './ruleset';

/** Wire shape (what the data scripts write). Never leaves this file. */
interface RawSnapshot {
  date: string; // "2025-01-01"
  regions: { key: string; kind: 'land' | 'sea' | 'aggregate'; owner: string; name: string; lonLat: [number, number];
             amounts: Record<string, Labelled | Labelled[]>; }[]; // column name -> value
  links: { from: string; to: string; class: string; capacity: Labelled; }[];
  owners: { key: string; name: string; depth: 'deep' | 'thin'; settings: Record<string, Labelled>; }[];
  relations: { a: string; b: string; setting: string; v: Labelled }[]; // treaties/trade deals = link-domain settings
  formations: { owner: string; name: string; regions: string[]; }[]; // armies/fronts present at start
  targets?: { key: string; col: string; owner?: string; region?: string; v: Labelled }[]; // real 2025 figures for the harness
}

/** Typed result of parsing. Domain types only; no strings left except display names. */
export interface Snapshot {
  readonly date: string;
  readonly nRegions: number;
  readonly nLinks: number;
  readonly nOwners: number;
  /** Everything below is flat typed arrays ready to be copied into a World. */
  readonly regionKind: Uint8Array; // 0 land, 1 sea, 2 aggregate
  readonly regionOwner: Int16Array; // -1 = nobody (open sea)
  readonly linkFrom: Int32Array;
  readonly linkTo: Int32Array;
  readonly linkClass: Uint8Array;
  readonly ownerDeep: Uint8Array; // 1 = in depth (gets a Picture)
  /** Initial table contents, column-major, matching `layoutOf(ruleset)`. */
  readonly regionData: Float64Array;
  readonly linkData: Float64Array;
  readonly ownerData: Float64Array;
  /** One label byte per cell so the harness can report "this calibration error rests on a guess". */
  readonly regionLabel: Uint8Array;
  readonly names: { regions: string[]; owners: string[]; links: string[] };
  readonly formations: { owner: number; name: string; regions: number[] }[];
  readonly targets: Target[];
}

/** A real 2025 figure the headless run is graded against. */
export interface Target {
  key: string;
  col: string;
  scope: { owner: number } | { region: number };
  value: number;
  label: Label;
  src: string;
}

export type ParseError = { path: string; problem: string };

/** Validate (unknown column, dangling region key, negative stock, missing label) then build typed arrays. */
export declare function parseSnapshot(json: unknown, rs: Ruleset): { ok: true; snap: Snapshot } | { ok: false; errors: ParseError[] };
