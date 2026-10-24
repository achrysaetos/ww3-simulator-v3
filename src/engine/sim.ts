// The public face of the engine. The map, the harness and tests use this and nothing deeper.

import { defaultParams, type Params } from './rules';
import { parseWorld, type RawWorld } from './snapshot';
import { createCauses, type Causes } from './reactions';
import type { DayReport } from './report';
import { createScratch, step, type StepScratch } from './step';
import { issue, type Intent, type Issued, type Order } from './orders';
import { decide } from './habits';
import { cellCount, cloneState, fingerprint, type World } from './world';

export interface Sim {
  readonly world: World;
  readonly params: Params;
  readonly causes: Causes;
  readonly intents: Intent[];
  /** The owner the player inhabits, or -1 to watch with every nation on its habits. */
  player: number;
  /** The last day's report. */
  readonly report: () => DayReport;
  advance(days: number): DayReport[];
  order(order: Order): Issued;
  fingerprint(): string;
}

export interface SimOptions {
  readonly params?: Partial<Params>;
  readonly player?: number;
  /** Whether AI nations act on their habits. Off gives a world with no decisions at all. */
  readonly habits?: boolean;
}

export function createSim(raw: RawWorld, opts: SimOptions = {}): Sim {
  const world = parseWorld(raw);
  const params = { ...defaultParams(), ...opts.params };
  const causes = createCauses(cellCount(world.geo));
  const scratch: StepScratch = createScratch(world.geo, cellCount(world.geo));
  const intents: Intent[] = [];
  let id = 0;
  const nextId = () => id++;
  const habits = opts.habits ?? true;

  const sim: Sim = {
    world, params, causes, intents,
    player: opts.player ?? -1,
    report: () => scratch.report,
    advance(days) {
      const out: DayReport[] = [];
      for (let d = 0; d < days; d++) {
        if (habits) {
          for (const order of decide(world, intents, scratch.report, params, sim.player)) issue(world, intents, order, nextId);
        }
        out.push(step(world, intents, params, causes, scratch));
        // Keep the intent list short: finished intents older than a month are dropped.
        for (let i = intents.length - 1; i >= 0; i--) {
          const it = intents[i];
          if (it.status !== 'moving' && it.status !== 'striking' && world.state.day - it.issuedDay > 30) intents.splice(i, 1);
        }
      }
      return out;
    },
    order(order) {
      return issue(world, intents, order, nextId);
    },
    fingerprint: () => fingerprint(world.state),
  };
  return sim;
}

export { cloneState };
