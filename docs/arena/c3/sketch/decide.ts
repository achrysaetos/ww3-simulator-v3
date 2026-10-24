// decide.ts - owners deciding. Habits are data (ruleset.habits); this file is the single interpreter.
// An owner decides from its View ONLY (its picture), and speaks through submit(), like the player.
//
// The player's nation runs its habits too. "Wherever the player steps in, the nation follows that intent;
// everywhere else it carries on by its habits": a 'will' order supersedes a conflicting habit order, and
// habits whose conflict key a live 'will' order holds are skipped. No "AI mode" flag, just origins.

import type { OwnerId, Day } from './ids';
import type { Order } from './orders';
import type { View } from './knowledge';
import type { Program } from './world';

/**
 * Pure: (view, habits due today) -> orders. No world access, so it cannot cheat and is unit-testable
 * with a hand-built View. Cadence: owner i decides on days where (day + i) % habit.everyDays == 0
 * (staggered, deterministic, no clock). Threshold test uses Estimates, not truth; a habit that fires on a
 * stale estimate is the intended behaviour and is what the why-chain shows ("because Beijing estimated...").
 */
export declare function decide(view: View, p: Program, day: Day): Order[];

/** Called by Sim.step for every owner whose habits are due; submits results with origin 'habit'. */
export declare function runHabits(w: import('./world').World, p: Program): void;
