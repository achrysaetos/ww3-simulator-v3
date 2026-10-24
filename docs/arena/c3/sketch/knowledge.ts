// knowledge.ts - each deep owner's picture of the world, and the one read interface decisions and UI use.
//
// A Picture is a shadow of the region Table restricted to the watchable columns, plus two more
// columns per cell: `age` (days since a watcher last saw it) and `sigma` (current error scale).
// Cells in the owner's own regions are NOT stored: View reads the truth for them (exact, age 0).
// So the picture costs  deepOwners x foreignRegions x watchableCols x 3 floats  - for the slice
// 10 x 1,000 x 8 x 3 x 4B = ~1 MB; at 15k regions with ~30 deep owners it is ~65 MB, and the thin
// powers (US/EU/Russia/RoW, one aggregate region each) carry no Picture and see truth of themselves only.

import type { ColId, Day, OwnerId, RegionId } from './ids';
import type { World, Program } from './world';

export interface Picture {
  readonly owner: OwnerId;
  readonly est: Float32Array; // [watchableCol][region] estimated value
  readonly age: Uint16Array; // days since seen (saturating)
  readonly sigma: Float32Array; // error scale; est ~ truth +- sigma
  /** Watch rows: standing sensors. Sensor strength of a region is derived from forces/tech there. */
  readonly watching: Watch[];
}
export interface Watch {
  readonly from: RegionId; // where the sensor sits (own region)
  readonly target: RegionId | OwnerId; // watch a region, or every region an owner holds
  readonly kind: 'region' | 'owner';
  readonly order: number; // the `watch` order that set it, for why-chains
}

/** What a decider or the map reads. One shape for own and foreign cells. */
export interface Estimate {
  readonly value: number;
  readonly ageDays: number; // 0 for own regions
  readonly sigma: number; // 0 for own regions
}

/**
 * The only way the player UI or an owner's habits read the world. Truth is never handed out.
 * `owner` fixed at construction; a View for the player's nation is the screen.
 */
export interface View {
  readonly owner: OwnerId;
  readonly day: Day;
  read(col: ColId, r: RegionId): Estimate;
  /** Regions this owner holds (truth) - the player knows its own. */
  held(): readonly RegionId[];
  /** Who the owner believes holds r (ownership is a visible fact with age like anything else). */
  holder(r: RegionId): OwnerId | null;
  /** Settings of own regions/links are truth; foreign ones are Estimates like amounts. */
  setting(col: ColId, r: RegionId): Estimate;
}

export declare function createPictures(w: World, p: Program): (Picture | null)[];

/**
 * Process-adjacent step run at tick end (it IS the flow of information: truth -> picture along Watch rows).
 *  seen cell : est = truth + sigmaFloor / sensor * N(0,1) from Rng(tick, owner, cell); age = 0; sigma = floor/sensor
 *  unseen    : age++, sigma = min(staleCap, sigma + sigmaPerAgeDay)   (the estimate goes stale, never exactly wrong-free)
 * Cost: O(watched cells + unseen cells of deep owners) per tick = pictures are touched, not rebuilt.
 * Optimisation allowed later: age/sigma update lazily on read from lastSeen day; the contract (View) does not change.
 */
export declare function observe(w: World, p: Program): void;

export declare function viewOf(w: World, p: Program, owner: OwnerId): View;
