// What each owner believes. Pictures are per-owner state, written only by that owner's
// observe pass (per separate-before-serializing: no two actors write one picture).
// Observation is a read of the truth through noise, not a fifth process: it changes
// no amount in the world. Watching does change the world when it costs something,
// and that cost is an ordinary `watch` intent consuming forces or money.
//
// Two resolutions, so memory stays bounded at world scale:
//   aggregate  every owner's national totals per kind (O x O x K), refreshed on the
//              owner's statistics cadence: how a government knows another's GDP or army size.
//   detail     per region per kind, only for the owner's attention set: its own regions
//              (read straight from truth, never copied), neighbours, regions under watch,
//              and regions its forces stand in or next to. Bounded by rules, not by world size.
// Foreign army presence is detail too: estimated forces per (region, other owner).

import type { Day, KindId, OwnerId, RegionId, Seed } from './ids';
import type { Rules } from './rules';
import type { Geography, Stance, State, Structure } from './world';
import type { Intent } from './orders';
import type { Fact, Why } from './causes';

export interface Picture {
  readonly owner: OwnerId;
  // Aggregate: index (other * K + kind).
  readonly aggEst: Float64Array;
  readonly aggAsOf: Int32Array;      // Day of last refresh
  readonly aggSigma: Float32Array;   // relative error
  // Detail: attended regions sorted ascending; estimates at (slot * K + kind).
  attended: Int32Array;              // RegionId[]
  detEst: Float64Array;
  detAsOf: Int32Array;
  detSigma: Float32Array;
  // Foreign forces seen in attended regions: (slot * O + other).
  foreignForces: Float64Array;
}

/** An estimate as the UI and the habits read it. `sigma` is relative; 0 means certain (own data). */
export interface Estimate {
  readonly value: number;
  readonly asOf: Day;
  readonly sigma: number;
}

export function createPictures(geo: Geography, st: Structure, rules: Rules): Picture[] {
  throw new Error('not implemented');
}

/**
 * Daily, per owner in OwnerId order. Recompute the attention set when Structure changed
 * (cheap: own regions + adjacency + intents). For each attended foreign region compute
 * coverage from sensors (own forces adjacent, watch intents, seat technology), and when
 * covered draw est = truth * (1 + gauss(seed, Observe, owner, cell, day) * sigma(coverage)).
 * Noise is a pure hash, so re-observing the same day gives the same estimate (idempotent).
 */
export function observe(pics: Picture[], state: State, st: Structure, geo: Geography, rules: Rules, seed: Seed): void {
  throw new Error('not implemented');
}

export type FrontState = 'advancing' | 'stalled' | 'falling back' | 'stopped';

export interface ArmyView {
  readonly intent: Intent;
  readonly forces: Estimate;            // own: exact
  readonly footprint: readonly RegionId[];
  readonly state: FrontState;           // derived from footprint and losses over the last 7 days
  readonly lossesPerDay: number;
  readonly supply: number;              // fulfilment of its food and fuel draw, 0..1
}

/**
 * The read surface for the UI and for habits: the world as one owner knows it.
 * The UI never sees State, Network, or another owner's Picture. It cannot ask for truth.
 */
export interface Lens {
  readonly owner: OwnerId;
  readonly day: Day;
  amount(region: RegionId, kind: KindId): Estimate | null;   // null: never observed
  property(region: RegionId, kind: KindId, prop: number): Estimate | null;
  holder(region: RegionId): OwnerId;                        // holders and stances are public
  stance(a: OwnerId, b: OwnerId): Stance;
  national(owner: OwnerId, kind: KindId): Estimate;         // aggregate picture
  foreignForces(region: RegionId): readonly { readonly owner: OwnerId; readonly forces: Estimate }[];
  armies(): readonly ArmyView[];                            // own armies and fronts only
  intents(): readonly Intent[];                             // own intents only
  knows(f: Fact): boolean;
  /** Why did this change? Truncated at the edge of this owner's knowledge. */
  why(f: Fact, windowDays?: number): Why;
}

export function lensFor(owner: OwnerId, pics: readonly Picture[], state: State, st: Structure, geo: Geography, rules: Rules, why: (asker: OwnerId, f: Fact, windowDays: number) => Why): Lens {
  throw new Error('not implemented');
}
