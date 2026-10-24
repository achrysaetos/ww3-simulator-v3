// world.ts - the state. Three Tables (region, link, owner) of one class, plus topology and entity lists.
// Column-major in ONE Float64Array per table: column c of row r is data[c * rows + r].
// One buffer per table means: snapshot = memcpy, determinism check = hash of three buffers,
// fork-for-lookahead = three memcpys, and every process is a tight loop over a contiguous slice.

import type { ColId, Day, Domain, FormationId, LinkId, OrderId, OwnerId, RegionId } from './ids';
import type { Rule, Ruleset } from './ruleset';
import type { Snapshot } from './snapshot';
import type { Journal } from './cause';
import type { Picture } from './knowledge';
import type { OrderBook } from './orders';

/** Column layout compiled from the ruleset: name -> id, per domain. Static for a run. */
export interface Layout {
  readonly cols: { readonly [d in Domain]: readonly ColSpec[] };
  /** Throws on unknown name; compile-time-of-ruleset only, never in a tick. */
  id(domain: Domain, name: string): ColId;
}
export interface ColSpec {
  readonly id: ColId;
  readonly name: string;
  readonly role: 'stock' | 'prop' | 'setting';
  /** For props: the stock it averages over. Used when forces/people merge or move (weighted mix). */
  readonly weightedBy: ColId | null;
  readonly min: number;
  readonly max: number;
  readonly watchable: boolean;
}

export declare class Table {
  readonly domain: Domain;
  readonly layout: Layout;
  readonly rows: number;
  readonly data: Float64Array;
  constructor(domain: Domain, layout: Layout, rows: number);
  /** Column slice view (no copy): the unit every kernel iterates. */
  col(c: ColId): Float64Array;
  get(c: ColId, row: number): number;
}

/** Static topology. CSR by source so "links out of region r" is a range, not a search. */
export interface Topology {
  readonly regionKind: Uint8Array; // 0 land, 1 sea, 2 aggregate (thin power)
  readonly linkFrom: Int32Array;
  readonly linkTo: Int32Array;
  readonly linkClass: Uint8Array;
  readonly outStart: Int32Array; // length R+1; links with from=r are outIdx[outStart[r]..outStart[r+1])
  readonly outIdx: Int32Array;
  readonly reverse: Int32Array; // reverse[l] = the opposite-direction link, for symmetric flow
}

/** Armies and fronts. The smallest thing ordered. A label over forces already sitting in regions. */
export interface Formation {
  readonly id: FormationId;
  readonly owner: OwnerId;
  readonly name: string;
  /** Regions where this formation's forces are. Forces are amounts in regions; a formation owns no stock. */
  regions: RegionId[];
  /** Task = the order it is executing, if any. A front with no task holds where it stands. */
  task: OrderId | null;
  /** Shown on the map as state: advancing | stalled | falling-back, with losses and supply. Derived each tick. */
  status: FrontStatus;
}
export interface FrontStatus {
  motion: 'idle' | 'advancing' | 'stalled' | 'falling-back';
  lossesLastMonth: number;
  supply: number; // fuel+food on hand / daily need, real ratio
}

/** Deterministic randomness: stateless hash of (seed, tick, stream, index). No generator state to diverge. */
export interface Rng {
  /** Uniform [0,1). Same args, same result, any call order, Node or browser (integer ops only). */
  u(tick: Day, stream: number, index: number): number;
  /** Standard normal via Box-Muller on two u() draws using sqrt/log-free polynomial approximations. */
  n(tick: Day, stream: number, index: number): number;
}

export interface World {
  readonly seed: number;
  tick: Day;
  readonly layout: Layout;
  readonly regions: Table;
  readonly links: Table; // link condition (1 = intact), capacity, border.open ...
  readonly owners: Table; // owner-level settings and tallies
  readonly topo: Topology;
  regionOwner: Int16Array; // mutable: contest flips it. -1 = nobody.
  readonly formations: Formation[];
  readonly orders: OrderBook;
  /** One Picture per deep owner (null for thin powers and the unwatched). Built by knowledge.ts. */
  readonly pictures: (Picture | null)[];
  readonly journal: Journal;
  readonly rng: Rng;
}

/** Compiled ruleset: names resolved to ids once, so kernels see only typed-array indices. */
export interface Program {
  readonly ruleset: Ruleset;
  readonly layout: Layout;
  readonly convert: readonly CompiledConvert[];
  readonly flow: readonly CompiledFlow[];
  readonly contest: readonly CompiledContest[];
  readonly drift: readonly CompiledDrift[];
  /** Index back to the Rule row for why-chain text: ruleId -> Rule. */
  readonly rules: readonly Rule[];
}
// Compiled forms are the Rule rows with ColName replaced by ColId and Scale by Int32Array. Shapes mirror ruleset.ts.
export interface CompiledConvert { readonly ruleId: number; readonly driver: ColId; readonly perDay: number; readonly scale: Int32Array; readonly inCols: Int32Array; readonly inQty: Float64Array; readonly outCols: Int32Array; readonly outQty: Float64Array }
export interface CompiledFlow { readonly ruleId: number; readonly col: ColId; readonly classMask: number; readonly ref: ColId | -1; readonly stiffness: number; readonly gate: ColId | -1; readonly payCol: ColId | -1; readonly price: number; readonly carries: Int32Array }
export interface CompiledContest { readonly ruleId: number; readonly striker: ColId; readonly strikerScale: Int32Array; readonly defender: ColId | -1; readonly defenderScale: Int32Array; readonly kLoss: number; readonly effects: readonly { kind: 'damage' | 'cut' | 'unrest'; col: ColId | -1; per: number }[]; readonly flipBelow: number; readonly against: 0 | 1 | 2 }
export interface CompiledDrift { readonly ruleId: number; readonly col: ColId; readonly growth: number; readonly decay: number; readonly pull: number; readonly numer: ColId | -1; readonly denom: ColId | -1; readonly perHead: number; readonly lo: number; readonly hi: number; readonly scale: Int32Array }

/** Resolve names, check every ColName exists in the right domain, check rule invariants. Throws on a bad ruleset. */
export declare function compile(rs: Ruleset): Program;

/** Build a fresh World from a parsed Snapshot. Pure: same snapshot + seed -> identical buffers. */
export declare function createWorld(snap: Snapshot, program: Program, seed: number): World;

/** Hash of all three tables + regionOwner + order book. Equality here IS the determinism contract. */
export declare function fingerprint(w: World): string;

/** Structural copy for lookahead/tests. */
export declare function fork(w: World): World;

// Convenience reads for UI/harness; they are views, not a second API over state.
export declare function ownerOf(w: World, r: RegionId): OwnerId | null;
export declare function linksOut(w: World, r: RegionId): Int32Array; // subarray of outIdx
export declare function totalByOwner(w: World, col: ColId, owner: OwnerId): number; // sum over regions held
export declare function reverseOf(w: World, l: LinkId): LinkId;
