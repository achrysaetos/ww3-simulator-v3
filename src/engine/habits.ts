// How nations carry on by themselves where no player steps in. Habits read the same world the
// player does and return the same orders. The first version keeps the peace: it changes nothing
// unless a nation is at war, and then it sends reserves toward threatened land it holds.

import type { DayReport } from './step';
import type { Intent, Order } from './orders';
import type { World } from './world';

export function decide(w: World, intents: readonly Intent[], report: DayReport, player: number): Order[] {
  void w; void intents; void report; void player;
  return [];
}
