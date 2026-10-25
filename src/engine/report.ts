import type { Geography } from './world';
import type { Intent, IntentStatus } from './orders';

/** What the day produced, per region and per owner, for the map and the harness. */
export interface DayReport {
  readonly output: Float64Array; // per region, US$ today
  readonly outputLimit: Float64Array; // per region, the packed limit that bound its production today
  readonly opinionLimit: Float64Array; // per region x 2 (backing, war), the packed limit behind today's biggest pull on that belief
  readonly opinionDrift: Float64Array; // per region x 2 (backing, war), today's change in the belief's share from what people live through
  readonly foodMet: Float64Array; // per region, share of food need met today
  readonly energyMet: Float64Array; // per region, share of production's energy met today
  readonly laneOpen: Float64Array; // per lane, share of capacity not denied
  readonly network: Int32Array; // per region, its supply network (lowest region id), -1 if none
  readonly supplied: Float64Array; // per region x owner, share of that force's food and fuel met today
  readonly exportAccess: Float64Array; // per owner
  readonly marketsLost: Float64Array; // per owner, share of its exports bought by nations it no longer trades with
  readonly imports: Float64Array; // per owner x 2 (food, energy) today
  readonly casualties: Float64Array; // per owner, its people and forces killed or wounded by the enemy today (battles and strikes)
  readonly captures: { region: number; from: number; to: number; order: number }[];
  readonly battles: { region: number; sides: number[]; losses: number }[];
  /** Each strike today; `site` is the site aimed at or -1, and `hit` is false when nothing it could damage was left. */
  readonly strikes: { from: number; to: number; site: number; owner: number; damage: number; hit: boolean }[];
  /** Intents that stopped being live today: arrived, or ended with a reason. */
  readonly ended: EndedOrder[];
  readonly politics: PoliticalEvent[];
}

/**
 * A turn in a nation's politics: an election held, lost or put off while enemies hold its land, its
 * capital taken by an enemy, protests and strikes spreading (or dying down) as backing for the
 * government falls (or recovers), a government brought down by a public that has turned against it,
 * or, where no elections are held, by generals who have turned against a losing war.
 */
export interface PoliticalEvent {
  readonly owner: number;
  readonly kind: 'held' | 'lost' | 'postponed' | 'toppled' | 'coup' | 'capital' | 'protests' | 'calm';
}

/** How an order ended, as it stood that day. */
export interface EndedOrder {
  readonly id: number;
  readonly owner: number;
  readonly verb: Intent['verb'];
  readonly origin: Intent['origin'];
  /** The region the order was for. */
  readonly to: number;
  readonly status: IntentStatus;
  readonly reason: string;
}

/** The report for day zero: the snapshot is a normal day, so output is at its sourced level. */
export function snapshotReport(g: Geography): DayReport {
  const report = emptyReport(g);
  for (const r of g.regions) report.output[r.id] = r.output0;
  return report;
}

export function emptyReport(g: Geography): DayReport {
  const R = g.regions.length, O = g.owners.length;
  return {
    output: new Float64Array(R),
    outputLimit: new Float64Array(R),
    opinionLimit: new Float64Array(R * 2),
    opinionDrift: new Float64Array(R * 2),
    foodMet: new Float64Array(R).fill(1),
    energyMet: new Float64Array(R).fill(1),
    laneOpen: new Float64Array(g.lanes.length).fill(1),
    network: new Int32Array(R).fill(-1),
    supplied: new Float64Array(R * O).fill(1),
    exportAccess: new Float64Array(O).fill(1),
    marketsLost: new Float64Array(O),
    imports: new Float64Array(O * 2),
    casualties: new Float64Array(O),
    captures: [],
    battles: [],
    strikes: [],
    ended: [],
    politics: [],
  };
}
