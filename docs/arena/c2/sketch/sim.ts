/**
 * The public surface. The map, the headless harness and tests import only
 * this file (plus the id and table types).
 *
 *   const sim = createSim(snapshotJson, rulebookJson, { seed: 7 });
 *   const china = sim.ownerByName('China');
 *   sim.inhabit(china);
 *   const { task } = sim.order(sim.dropOnto(dragged, target).order);
 *   const notable = sim.advance(1);        // one day; the UI loop calls this
 *   const picture = sim.view();            // what China knows
 *   const why = sim.why(taipei, food);     // as China can tell
 *
 * The UI never imports world.ts, step.ts or knowledge.ts internals.
 */

import type { Day, HolderId, KindId, OwnerId, TaskId } from './ids';
import type { CauseStep, View } from './knowledge';
import type { IssueResult, Order, Ref } from './orders';
import type { ParseError } from './snapshot';

export interface SimOptions {
  readonly seed: number;
  /** Task pool size. Default 4096. */
  readonly taskSlots?: number;
  /** Days between an AI owner's decisions. Default 3. */
  readonly decideCadence?: number;
}

/** Things the clock slows for. Derived from the cause history ring, never asked. */
export type Notable =
  | { readonly kind: 'owner-changed'; readonly place: HolderId; readonly from: OwnerId; readonly to: OwnerId; readonly day: Day }
  | { readonly kind: 'task-ended'; readonly task: TaskId; readonly why: 'done' | 'impossible'; readonly day: Day }
  | { readonly kind: 'sharp-change'; readonly holder: HolderId; readonly amount: KindId; readonly ratio: number; readonly day: Day };

export interface Sim {
  readonly day: Day;
  ownerByName(name: string): OwnerId;
  /** Which nation the will lives in. Changes nothing but the default observer and order origin. */
  inhabit(owner: OwnerId): void;
  /** Player orders carry origin 'will'. */
  order(order: Order): IssueResult;
  dropOnto(dragged: Ref, target: Ref): { readonly order: Order; readonly momentous: boolean };
  recall(task: TaskId): void;
  /**
   * Runs `days` whole days: each day, due deciders run `decide` on their
   * own View and issue orders, then stepDay. Returns notables visible to
   * the inhabited owner, oldest first. A month is 30 calls of stepDay.
   */
  advance(days: number): readonly Notable[];
  view(observer?: OwnerId): View;
  why(holder: HolderId, kind: KindId, observer?: OwnerId): readonly CauseStep[];
  /** Orders log since the snapshot; with snapshot + rulebook + seed it replays bit for bit. */
  orderLog(): readonly (Order & { readonly origin: 'will' | 'habit'; readonly issuedOn: Day })[];
  /** For the harness only: totals per rule per owner over the last advance. */
  ledger(): Ledger;
}

/** Per-rule, per-owner daily totals (runs of each rule), kept always: ruleCount * ownerCount floats. */
export interface Ledger {
  total(rule: string, owner: OwnerId): number;
}

export function createSim(snapshotJson: unknown, rulebookJson: unknown, options: SimOptions): { ok: true; sim: Sim } | { ok: false; errors: readonly ParseError[] } {
  throw new Error('not implemented');
}
