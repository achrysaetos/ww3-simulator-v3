/**
 * Branded indices into the one graph.
 *
 * The whole world is one index space of holders. A holder is anything that
 * holds amounts: a place (land region or sea zone), an owner's national pool,
 * a link (amounts in transit), or a task (an order in progress, such as an
 * army on a front). Every amount lives in a cell = (holder, kind).
 *
 * Holder ids are laid out in contiguous ranges by class so kernels iterate a
 * class with a plain for loop and class tests are two comparisons:
 *
 *   [ places | owners | links | task slots ]
 *
 * The layout is fixed when the world is built. Task slots are a preallocated
 * pool, so starting an order never resizes an array.
 */

declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

export type HolderId = Brand<number, 'HolderId'>;
export type PlaceId = Brand<HolderId, 'PlaceId'>;
export type OwnerId = Brand<HolderId, 'OwnerId'>;
export type LinkId = Brand<HolderId, 'LinkId'>;
export type TaskId = Brand<HolderId, 'TaskId'>;

/** Row index into the kinds table. Small dense int, at most ~32 kinds. */
export type KindId = Brand<number, 'KindId'>;
/** Row index into the settings table (laws and policies). */
export type SettingId = Brand<number, 'SettingId'>;
/** Row index into the rules table (recipes, flows, contests, upkeep alike). */
export type RuleId = Brand<number, 'RuleId'>;

/** holder * kindCount + kind. The address of one amount. */
export type CellId = Brand<number, 'CellId'>;

/** Whole days since the snapshot date. The only clock the engine knows. */
export type Day = Brand<number, 'Day'>;

export interface Layout {
  readonly kindCount: number;
  readonly placeEnd: number; // places are [0, placeEnd)
  readonly ownerEnd: number; // owners are [placeEnd, ownerEnd)
  readonly linkEnd: number; // links are [ownerEnd, linkEnd)
  readonly taskEnd: number; // task slots are [linkEnd, taskEnd)
}

export type HolderClass = 'place' | 'owner' | 'link' | 'task';

export function cellOf(layout: Layout, holder: HolderId, kind: KindId): CellId {
  throw new Error('not implemented');
}

export function holderOfCell(layout: Layout, cell: CellId): HolderId {
  throw new Error('not implemented');
}

export function kindOfCell(layout: Layout, cell: CellId): KindId {
  throw new Error('not implemented');
}

export function classOf(layout: Layout, holder: HolderId): HolderClass {
  throw new Error('not implemented');
}
