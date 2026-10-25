import { GOOD, GOODS, type BuildKind, type Geography } from './world';
import type { Intent, IntentStatus } from './orders';

/** What the day produced, per region and per owner, for the map and the harness. */
export interface DayReport {
  readonly output: Float64Array; // per region, US$ today
  readonly outputLimit: Float64Array; // per region, the packed limit that bound its production today
  readonly foodMet: Float64Array; // per region, share of food need met today
  readonly energyMet: Float64Array; // per region, the least of its grid's working share and the share of its fuel need met today
  /** Per region x good: share of what industry and homes needed of it that they got today. */
  readonly met: Float32Array;
  /** Per region: the packed limit that holds its grid back: a wrecked plant, or the fuel a plant ran short of. */
  readonly gridWhy: Float64Array;
  /** Per region x good: share of what its power plants needed of the fuel that they got today. */
  readonly burnMet: Float32Array;
  /** Per region x good: what was used or wanted there today, by people, industry, plants, refineries and forces. */
  readonly need: Float32Array;
  /** Per region x good: the price in its supply network today (set on every region), US$ per unit. */
  readonly price: Float32Array;
  /** Per good: the world market's price today. */
  readonly worldPrice: Float64Array;
  readonly laneOpen: Float64Array; // per lane, share of capacity not denied
  readonly network: Int32Array; // per region, its supply network (lowest region id), -1 if none
  readonly supplied: Float64Array; // per region x owner, share of that force's food and fuel met today
  readonly exportAccess: Float64Array; // per owner
  readonly marketsLost: Float64Array; // per owner, share of its exports bought by nations it no longer trades with
  readonly imports: Float64Array; // per owner x good, bought abroad today
  readonly exports: Float64Array; // per owner x good, sold abroad today
  readonly captures: { region: number; from: number; to: number; order: number }[];
  readonly battles: { region: number; sides: number[]; losses: number }[];
  /** Each strike today; `site` is the site aimed at or -1, and `hit` is false when nothing it could damage was left. */
  readonly strikes: { from: number; to: number; site: number; owner: number; damage: number; hit: boolean }[];
  /** Intents that stopped being live today: arrived, or ended with a reason. */
  readonly ended: EndedOrder[];
  readonly politics: PoliticalEvent[];
  /** Per region: workers building there today, who are not at their usual work. */
  readonly builders: Float64Array;
  /** Construction finished today, or stopped because the region changed hands. */
  readonly builds: BuildEvent[];
}

/** A building that finished, or stopped when its region passed to another holder. */
export interface BuildEvent {
  readonly region: number;
  readonly kind: BuildKind;
  readonly owner: number;
  readonly done: boolean;
}

/**
 * A turn in a nation's politics: an election held, lost or put off while enemies hold its land,
 * its capital taken by an enemy,
 * or a government brought down by a public that has turned against it.
 */
export interface PoliticalEvent {
  readonly owner: number;
  readonly kind: 'held' | 'lost' | 'postponed' | 'toppled' | 'capital';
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
  for (let i = 0; i < report.price.length; i++) report.price[i] = g.goods.price0[i % GOODS];
  report.worldPrice.set(g.goods.price0);
  const gd = g.goods;
  for (const r of g.regions) {
    const o = g.homeOwner[r.id];
    if (r.kind !== 'land' || o < 0) continue;
    for (let k = 0; k < GOODS; k++) {
      const i = r.id * GOODS + k;
      report.need[i] = k === GOOD.food ? r.people0 : k === GOOD.crude ? gd.refine[r.id]
        : gd.perDollar[o * GOODS + k] * r.output0 + gd.perPerson[o * GOODS + k] * r.people0 + gd.burn[i];
    }
  }
  return report;
}

export function emptyReport(g: Geography): DayReport {
  const R = g.regions.length, O = g.owners.length;
  return {
    output: new Float64Array(R),
    outputLimit: new Float64Array(R),
    foodMet: new Float64Array(R).fill(1),
    energyMet: new Float64Array(R).fill(1),
    met: new Float32Array(R * GOODS).fill(1),
    burnMet: new Float32Array(R * GOODS).fill(1),
    need: new Float32Array(R * GOODS),
    gridWhy: new Float64Array(R),
    price: new Float32Array(R * GOODS),
    worldPrice: new Float64Array(GOODS),
    laneOpen: new Float64Array(g.lanes.length).fill(1),
    network: new Int32Array(R).fill(-1),
    supplied: new Float64Array(R * O).fill(1),
    exportAccess: new Float64Array(O).fill(1),
    marketsLost: new Float64Array(O),
    imports: new Float64Array(O * GOODS),
    exports: new Float64Array(O * GOODS),
    captures: [],
    battles: [],
    strikes: [],
    ended: [],
    politics: [],
    builders: new Float64Array(R),
    builds: [],
  };
}
