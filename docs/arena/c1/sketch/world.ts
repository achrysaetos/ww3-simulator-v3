// The world's data, split by how often it changes. This split is the load-bearing decision.
//
//   Geography  never changes after the snapshot: regions, links, static attributes.
//   Structure  changes on discrete events (an order lands, a region is captured):
//              owners, who holds each region, settings, intents. Every fact remembers
//              the EventId that last set it, which is how why-chains cross from flows to causes.
//   State      changes every day: amounts and properties as flat Float64Arrays (struct of arrays).
//
// Thin outside powers (US, Europe, Russia, rest of world) are not a special case:
// each is an owner holding one large land region. Every owner also has one `seat`
// region with no area: it holds national stocks (money, technology), and treaties and
// trade deals are links between seats. So "owners hold amounts" and "treaties are
// links between owners" reuse regions and links exactly.

import type {
  ArmyId, CellId, Day, EventId, IntentId, KindId, OwnerId, RegionId, SettingKey,
} from './ids';
import type { Intent } from './orders';

// ---------------------------------------------------------------- Geography

export type RegionKind = 'land' | 'sea' | 'seat';
export type LinkKind = 'road' | 'rail' | 'sea' | 'pipeline' | 'border' | 'treaty';

export interface Geography {
  readonly regionCount: number;
  readonly regionKind: Uint8Array;          // RegionKind code per region
  readonly regionName: readonly string[];
  /** Static facts by attribute name: 'arable_km2', 'terrain', 'port_capacity', 'lon', 'lat'. */
  readonly attribute: ReadonlyMap<string, Float64Array>;
  /** The seat region of each owner known at snapshot time. Seats are regions, so seatOf is total. */
  readonly seatOf: (o: OwnerId) => RegionId;

  readonly linkCount: number;
  readonly linkKind: Uint8Array;
  readonly linkA: Int32Array;               // RegionId
  readonly linkB: Int32Array;               // RegionId
  readonly linkCapacity: Float64Array;      // per-day base capacity, units of the moved kind
  /** Sea zones a link passes through; a hostile navy there cuts the link (CSR). */
  readonly linkZonePtr: Int32Array;
  readonly linkZone: Int32Array;            // RegionId of kind 'sea'
  /** Region adjacency as CSR over link ids, for flow and army movement. */
  readonly adjPtr: Int32Array;
  readonly adjLink: Int32Array;
}

// ---------------------------------------------------------------- Structure

export type Stance = 'allied' | 'neutral' | 'hostile';

export interface OwnerRecord {
  readonly id: OwnerId;
  readonly name: string;
  readonly seat: RegionId;
  /** The single owner the player inhabits is not marked here; Sim knows it. Owners are symmetric. */
  readonly depth: 'district' | 'thin';
  readonly parent: OwnerId | null;          // groups that appear from inside a nation (deferred in slice 1)
}

/** A structural fact plus the event that last set it. One shape for every discrete fact. */
export interface Stamped<T> {
  readonly value: T;
  readonly since: Day;
  readonly by: EventId;
}

/**
 * Persistent (copy-on-write) so a checkpoint is a pointer, not a copy.
 * Only causes.applyEvent produces a new Structure, so no fact can change without a recorded cause.
 */
export interface Structure {
  readonly owners: readonly OwnerRecord[];
  readonly holder: readonly Stamped<OwnerId>[];              // per region
  readonly stance: readonly Stamped<Stance>[];               // owners x owners, row-major
  /** Settings by scope. Region values override owner values where present. */
  readonly ownerSetting: readonly Stamped<number>[];         // owners x settingCount
  readonly regionSetting: ReadonlyMap<number, Stamped<number>>; // key region * S + setting
  readonly pairSetting: ReadonlyMap<number, Stamped<number>>;   // key (a * O + b) * S + setting
  /** Settings changed by an order but still inside their lag. Applied by the step on their day. */
  readonly pendingSettings: readonly { readonly at: Day; readonly change: SettingChange; readonly by: EventId }[];
  /** Live intents: armies with tasks, transfers, strikes, watches. Keyed by IntentKey for the will-beats-habit rule. */
  readonly intents: ReadonlyMap<IntentId, Intent>;
}

export type SettingChange =
  | { readonly scope: 'owner'; readonly owner: OwnerId; readonly key: SettingKey; readonly value: number }
  | { readonly scope: 'region'; readonly region: RegionId; readonly key: SettingKey; readonly value: number }
  | { readonly scope: 'ownerPair'; readonly a: OwnerId; readonly b: OwnerId; readonly key: SettingKey; readonly value: number };

// ---------------------------------------------------------------- State

/**
 * Cell layout. Static cells: region * K + kind, for every region and every kind, so the
 * dominant access "amount of kind k in region r" is one multiply-add and a region's
 * amounts are K adjacent doubles. Army cells (forces held by an intent, one per region
 * in the army's footprint) are appended after R * K and released to a free list.
 */
export interface State {
  day: Day;
  readonly K: number;
  readonly R: number;
  /** Amount per cell. Capacity grows by doubling when armies need cells. */
  amount: Float64Array;
  /** One array per property, indexed by cell. Cells whose kind lacks the property ignore it. */
  readonly prop: Float64Array[];
  /** Working fraction of each link's capacity, 0..1. Lowered by strikes, restored by repair drift. */
  readonly linkCondition: Float64Array;
  /** Army cell bookkeeping: which army and region each appended cell belongs to. */
  cellArmy: Int32Array;
  cellRegion: Int32Array;
  freeCells: number[];
}

export function staticCell(s: Pick<State, 'K'>, region: RegionId, kind: KindId): CellId {
  return (region * s.K + kind) as CellId;
}

/** Allocates one army cell per footprint region. Deterministic: lowest free index first. */
export function allocArmyCells(s: State, army: ArmyId, regions: readonly RegionId[]): CellId[] {
  throw new Error('not implemented');
}

export function releaseArmyCells(s: State, cells: readonly CellId[]): void {
  throw new Error('not implemented');
}

/** Effective setting at a region: region override, else the holder's owner setting. */
export function settingValue(st: Structure, region: RegionId, key: SettingKey, settingCount: number): number {
  // TODO: regionSetting override, else ownerSetting of holder[region].
  throw new Error('not implemented');
}

export function stanceOf(st: Structure, a: OwnerId, b: OwnerId): Stance {
  throw new Error('not implemented');
}

/** Cheap snapshot for checkpoints and save files. Structure is shared by reference. */
export function cloneState(s: State): State {
  throw new Error('not implemented');
}

