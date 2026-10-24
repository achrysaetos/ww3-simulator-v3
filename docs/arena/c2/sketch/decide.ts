/**
 * Owners deciding. Pure: View + habits in, Orders out. No access to World.
 *
 * Every owner, the player's included, runs its habits. The player's will
 * overrides them only where it has acted: habits never recall, merge into, or
 * re-target a task whose order came from the will, and never change a setting
 * the will changed last. Nothing else distinguishes the player.
 */

import type { OwnerId } from './ids';
import type { View } from './knowledge';
import type { Order } from './orders';
import type { HabitRow } from './tables';

export type Origin = 'will' | 'habit';

export interface WilledOrder extends Order {
  readonly origin: Origin;
}

/**
 * Evaluates each habit row over the subject set it names, using only `view`
 * readings; ranks matches by priority * shortfall; emits at most `budget`
 * orders. Ties break by holder id, so the same view gives the same orders.
 * First slice habits: ration when food per person is low, raise conscription
 * when hostile forces seen on the border exceed own, hold a front on any
 * border place where a hostile task is seen, tax toward a budget balance.
 */
export function decide(view: View, habits: readonly HabitRow[], budget: number): readonly WilledOrder[] {
  throw new Error('not implemented');
}

/** Which owners decide on a given day: staggered by owner id every `cadence` days. */
export function decidersOn(day: number, owners: readonly OwnerId[], cadence: number): readonly OwnerId[] {
  throw new Error('not implemented');
}
