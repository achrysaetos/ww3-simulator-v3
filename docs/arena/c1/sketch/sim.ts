// The public surface. The UI, the harness, and tests import only this file
// (plus harness.ts for calibration). Five verbs: issue, advance, lens, save, and
// the clock. Everything else is behind it.
//
// Usage:
//   const world0 = parseSnapshot(await loadJson('snapshot-2025-01-01.json'), rules);
//   const sim = createSim(world0, rules, { seed: 7 as Seed, player: china });
//   sim.issue({ by: china, verb: 'hold', subject: { t: 'army', army: eastFleet },
//               target: { t: 'region', region: taiwanStrait } });
//   sim.advance(30);
//   const me = sim.lens(china);
//   me.amount(taipei, food);              // { value, asOf, sigma } as China believes it
//   me.why({ t: 'amount', region: taipei, kind: food });

import type { Day, OrderSeq, OwnerId, Seed } from './ids';
import type { Lens } from './knowledge';
import type { Order, StampedOrder } from './orders';
import type { Rules } from './rules';
import type { World0 } from './snapshot';

// The only other values a caller needs: the boundary parser and the drag-to-verb table.
export { parseSnapshot } from './snapshot';
export { obviousVerb } from './orders';
export type { Lens, Order, Rules, World0 };

export interface SimOptions {
  readonly seed: Seed;
  /** The owner the player inhabits, or null for a headless run with every owner on habits. */
  readonly player: OwnerId | null;
  /** Checkpoint spacing and retention for why-chains and rewind. Default 7 and 26. */
  readonly history?: { readonly every: number; readonly keep: number };
}

export type IssueResult =
  | { readonly ok: true; readonly lands: Day; readonly seq: OrderSeq }
  | { readonly ok: false; readonly reason: 'meaningless' | 'notYourOwner' };

export interface Sim {
  readonly day: Day;
  /**
   * Queue an order from the player (author 'will') or a test. It lands at the start of
   * the next day, ordered by (day, seq), so the order log replays bit for bit.
   * `order.by` must be the player's owner; AI owners issue through habits inside advance.
   */
  issue(order: Order): IssueResult;
  /**
   * Run whole days. Per day, in this order:
   *   1. land queued orders: resolveOrder -> events -> applyEvent; rebuild the dynamic segment if intents changed
   *   2. apply settings whose lag matured
   *   3. network.step -> crossings -> events -> applyEvent
   *   4. observe (every owner's picture)
   *   5. habits for owners due today -> orders queued for tomorrow (author 'habit')
   *   6. checkpoint if due
   * Returns the notable events of the span so the UI can slow the clock for them.
   */
  advance(days: number): readonly Notable[];
  /** The world as `owner` knows it. Cheap: a view over live arrays, valid until the next advance. */
  lens(owner: OwnerId): Lens;
  /** Snapshot reference + seed + order log. Loading replays from day 0 (or the nearest kept checkpoint). */
  save(): SaveFile;
}

/** Things worth slowing the clock for, as the player's nation would hear of them. */
export type Notable =
  | { readonly t: 'captured'; readonly day: Day; readonly region: number; readonly by: OwnerId }
  | { readonly t: 'stance'; readonly day: Day; readonly a: OwnerId; readonly b: OwnerId; readonly to: string }
  | { readonly t: 'frontStopped'; readonly day: Day; readonly army: number };

export interface SaveFile {
  readonly snapshot: string;   // content hash of the snapshot file
  readonly rules: string;      // content hash of rules + params
  readonly seed: Seed;
  readonly player: OwnerId | null;
  readonly orders: readonly StampedOrder[];   // player orders only; habit orders are re-derived
  readonly day: Day;
}

export function createSim(world0: World0, rules: Rules, opts: SimOptions): Sim {
  // TODO: compileStatic once; withIntents on the snapshot's intents (US forces in Japan
  // and Korea start as hold intents); createPictures; empty History; EventLog seeded
  // with one 'snapshot' event that every initial Stamped fact points at.
  throw new Error('not implemented');
}

export function loadSim(world0: World0, rules: Rules, save: SaveFile): Sim {
  throw new Error('not implemented');
}
