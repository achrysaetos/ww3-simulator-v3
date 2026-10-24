/**
 * The world as struct-of-arrays over one holder index space.
 *
 * Three layers share the same cell addressing:
 *   truth          amount[cell]                      what is
 *   lenses         lens[o].value[cell], .seenDay     what owner o believes
 *   causes         cause[cell]                       why the last change happened
 *
 * Nothing here is a class with methods. Kernels in step.ts and knowledge.ts
 * read and write these arrays; everything outside the engine reads through
 * View (knowledge.ts).
 */

import type { Day, HolderId, KindId, Layout, LinkId, OwnerId, PlaceId, SettingId, TaskId } from './ids';
import type { LinkClass, Rulebook, Verb } from './tables';

// ---------------------------------------------------------------- topology

/**
 * Static per-holder facts, set once from the snapshot. Indexed by HolderId
 * (only the matching class range is meaningful for class-specific arrays).
 */
export interface Topology {
  readonly layout: Layout;
  readonly name: readonly string[]; // by holder
  readonly tags: readonly (readonly string[])[]; // by holder: 'land' | 'sea' | 'thin' | ...

  /** Places: polygon ids for the map; centroid for distance. */
  readonly placeCentroid: Float64Array; // [lon, lat] * places

  /** Links: endpoints are holders (places, or owners for treaty links). */
  readonly linkA: Int32Array; // by link offset
  readonly linkB: Int32Array;
  readonly linkClass: readonly LinkClass[];
  /** Base capacity per kind per day. linkOffset * kindCount + kind. */
  readonly linkCapacity: Float64Array;
  /** Place the link runs through (a sea zone or strait), or -1. Contest there throttles it. */
  readonly linkVia: Int32Array;

  /** CSR adjacency: links touching each holder, in ascending link id. */
  readonly adjStart: Int32Array; // by holder, length holders + 1
  readonly adjLinks: Int32Array;
}

// ---------------------------------------------------------------- truth

export interface Truth {
  /** amount[holder * kindCount + kind]. Float64 for exact replay. */
  readonly amount: Float64Array;
  /** Owner of each holder. Places flip by contest; tasks belong to their issuer. */
  readonly owner: Int32Array; // by holder, values are OwnerId
  /** Settings on owners and places: setting * holders + holder. */
  readonly setting: Float64Array;
}

// ---------------------------------------------------------------- tasks

/**
 * An order in progress is a holder. Committed forces, money or goods are
 * moved INTO the task's cells, so they are counted once, flow along links
 * like anything else, and are lost in contests like anything else.
 * The fields below are the only per-task state that is not an amount.
 */
export interface Tasks {
  readonly verb: (Verb | null)[]; // by task slot; null = free slot
  /** Target holder (a place, link, owner, or another task). */
  readonly target: Int32Array;
  /** Target kind for strike/give/change-of-amount, or -1. */
  readonly targetKind: Int32Array;
  /** Setting and value for `change`. */
  readonly setting: Int32Array;
  readonly settingValue: Float64Array;
  /** Places a front or army spans. CSR into regionList; rewritten on move. */
  readonly regionStart: Int32Array;
  readonly regionList: Int32Array;
  readonly startedDay: Int32Array;
  /** Who wanted it. Habits never touch a 'will' task. */
  readonly origin: ('will' | 'habit')[];
  /** Derived each day from deltas; never set by callers. */
  readonly status: TaskStatus[];
}

export type TaskStatus = 'forming' | 'advancing' | 'stalled' | 'falling back' | 'done' | 'impossible';

// ---------------------------------------------------------------- knowledge

/**
 * One owner's picture. Same cell addressing as truth so view code is uniform,
 * stored in pages of LENS_PAGE holders allocated on first sight. An owner
 * only ever sees its neighbourhood, its watch targets and other owners'
 * pools, so at whole-world scale (15,000 places, ~40 depth owners) memory
 * follows what each owner has seen, not owners * cells.
 * Cells the owner holds itself are never stored: view reads truth for them.
 * Only observable kinds have slots (kindSlot maps KindId -> slot or -1).
 */
export const LENS_PAGE = 64;

export interface Lens {
  readonly observer: OwnerId;
  readonly kindSlot: Int8Array; // by kind
  /** By holder page; null = nothing on the page ever seen. */
  readonly value: (Float32Array | null)[]; // page: LENS_PAGE * observableKinds
  readonly seenDay: (Int32Array | null)[]; // same shape; -1 = never
  /** Last known owner per holder, -1 = unknown. Dense: 4 bytes per holder. */
  readonly ownerSeen: Int32Array;
}

// ---------------------------------------------------------------- causes

/**
 * Every change remembers its cause, inline, about 24 bytes per cell.
 *
 * For each cell: the term with the largest |delta| on the last day the cell
 * moved by more than its noise floor. A term is one rule applied at one
 * holder (place, link or task). Each term records its limiter: the cell whose
 * scarcity capped it (an input stock, a link's `condition` amount, a
 * defender's forces). A why-chain is a walk:
 *   cell -> its term -> limiter cell -> that cell's term -> ...
 * ending at a task (an order: who decided) or a term with no limiter.
 *
 * Storing the term inline per cell (not in a term log) means memory is fixed
 * at build time, nothing is garbage collected, and the walk is O(chain length).
 * The cost: only the latest dominant cause per cell is kept. "Why did this
 * change three weeks ago" is answered from the sparse history ring below.
 */
export interface Causes {
  readonly rule: Int16Array; // by cell: RuleId, ORDER_RULE for a direct order effect, -1 = untouched
  readonly at: Int32Array; // by cell: holder the term ran on
  readonly limiter: Int32Array; // by cell: CellId or -1
  readonly task: Int32Array; // by cell: TaskId or -1
  readonly delta: Float32Array; // by cell: the term's delta that day
  readonly day: Int32Array; // by cell
  /**
   * Sparse ring of notable past terms (delta above a per-kind threshold or a
   * change of dominant rule), fixed capacity, overwritten oldest first.
   */
  readonly history: CauseRing;
}

export const ORDER_RULE = 32767;

export interface CauseRing {
  readonly capacity: number;
  readonly cell: Int32Array;
  readonly rule: Int16Array;
  readonly at: Int32Array;
  readonly limiter: Int32Array;
  readonly task: Int32Array;
  readonly delta: Float32Array;
  readonly day: Int32Array;
  head: number;
}

// ---------------------------------------------------------------- the world

export interface World {
  readonly rules: Rulebook;
  readonly topo: Topology;
  readonly truth: Truth;
  readonly tasks: Tasks;
  readonly lenses: readonly Lens[]; // by owner offset
  readonly causes: Causes;
  /** Runs of each rule per owner today: rule * owners + owner. Calibration reads this. */
  readonly ledger: Float64Array;
  /** Who last changed each setting cell (same index as truth.setting). */
  readonly settingOrigin: Uint8Array; // 0 = snapshot, 1 = habit, 2 = will
  day: Day;
  readonly seed: number;
  /** Orders accepted but not yet started, sorted by (day, owner, seq). */
  readonly pending: import('./orders').Order[];
}

export function amountAt(world: World, holder: HolderId, kind: KindId): number {
  throw new Error('not implemented');
}

/** Places a task spans, as a view over its CSR slice. */
export function taskPlaces(world: World, task: TaskId): Int32Array {
  throw new Error('not implemented');
}

export function ownerOf(world: World, holder: HolderId): OwnerId {
  throw new Error('not implemented');
}

/** Free task slot, or null if the pool is exhausted (pool size is a snapshot setting). */
export function allocTask(world: World): TaskId | null {
  throw new Error('not implemented');
}

export type { PlaceId, LinkId, SettingId };
