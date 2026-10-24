// How an owner carries on when the player's will is not on a thing. Habits see only
// the owner's Lens and emit ordinary Orders, the same type the player emits. They never
// suggest anything to the player; the player's nation simply runs them on every key
// the player has not touched (orders.Intent.author === 'will' wins).
//
// Habits are data rows evaluated by one interpreter, so tuning AI behaviour is editing
// rules, not code. First slice: a handful of rows, deliberately simple.

import type { Day, OwnerId, ParamId, Seed } from './ids';
import type { Lens } from './knowledge';
import type { Order } from './orders';
import type { Read, Rules } from './rules';

export interface HabitDef {
  readonly name: string; // 'reinforce threatened border', 'ration when food short', 'retaliate'
  /** Fires when every condition holds on the owner's own picture. */
  readonly when: readonly { readonly read: Read | { readonly t: 'threat'; readonly radius: number }; readonly above?: ParamId; readonly below?: ParamId }[];
  /** An order template filled from the matching region or owner. */
  readonly then: { readonly verb: Order['verb']; readonly template: string };
  /** Days between evaluations; owners are staggered by OwnerId so not all decide on one day. */
  readonly everyDays: number;
}

/**
 * Pure: (what I know, my habits, today) -> orders for tomorrow. Draws, if any, come
 * from det.noise(seed, Habit, owner, habitIndex, day), so decisions replay exactly.
 * Never reads State. Cannot: it only receives a Lens.
 */
export function decide(owner: OwnerId, lens: Lens, rules: Rules, seed: Seed, day: Day): Order[] {
  throw new Error('not implemented');
}
