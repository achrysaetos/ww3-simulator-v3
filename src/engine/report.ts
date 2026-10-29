import { EQUIP_KINDS, GOOD, GOODS, type BuildKind, type Commit, type Footing, type Geography } from './world';
import type { Intent, IntentStatus } from './orders';
import type { RivalSeen } from './knowledge';
import type { Reason } from './will/stakes';

/** What the day produced, per region and per owner, for the map and the harness. */
export interface DayReport {
  readonly output: Float64Array; // per region, US$ today
  readonly outputLimit: Float64Array; // per region, the packed limit that bound its production today
  readonly opinionLimit: Float64Array; // per region x 2 (backing, war), the packed limit behind today's biggest pull on that belief
  readonly opinionDrift: Float64Array; // per region x 2 (backing, war), today's change in the belief's share from what people live through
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
  readonly laneInspected: Float64Array; // per lane, share of its energy cargo a quarantine turns back
  readonly network: Int32Array; // per region, its supply network (lowest region id), -1 if none
  readonly supplied: Float64Array; // per region x owner, share of that force's food and fuel met today
  readonly exportAccess: Float64Array; // per owner
  readonly marketsLost: Float64Array; // per owner, share of its exports bought by nations it no longer trades with
  readonly imports: Float64Array; // per owner x good, bought abroad today
  readonly exports: Float64Array; // per owner x good, sold abroad today
  readonly casualties: Float64Array; // per owner, its people and forces killed or wounded by the enemy today (battles and strikes)
  readonly made: Float64Array; // per owner x EQUIP_KINDS, heavy equipment its arms works made today
  readonly shares: Float64Array; // per owner x 3 (backing, war, loyalty), the share of the people on the home land it holds as the day begins; -1 where it holds none
  readonly captures: { region: number; from: number; to: number; order: number }[];
  /** Each region fought over today: the owners fighting, each one's strength as the day began and people lost today (prisoners among them), and those that fell back or went aboard. */
  readonly battles: { region: number; sides: number[]; str: number[]; fell: number[]; lost: number[] }[];
  /** People who fled their district today (laws/people.ts peopleLaws): from where, to which neighbour, how many. */
  readonly fled: { from: number; to: number; people: number }[];
  /** A beaten side's formations that went aboard its fleet off the district (slots, as of tonight), to be taken home. */
  readonly evacuations: { region: number; zone: number; owner: number; fleet: number; forms: number[]; people: number }[];
  /** A beaten side with no way off the field: its people taken prisoner by `by`, its kit abandoned, its formations ended. */
  readonly surrenders: { region: number; owner: number; by: number; prisoners: number; names: string[] }[];
  /**
   * Each strike today, by its order: `site` is the site aimed at or -1, `hit` is false when nothing it
   * could damage was left, `planes` the aircraft it flew and what it lost to fighters and to launchers,
   * `dry` whether launchers over the target had no interceptors left to fire, and `caught` the aircraft
   * it destroyed on the ground at an air base.
   */
  readonly strikes: { from: number; to: number; site: number; owner: number; order: number; damage: number; hit: boolean; planes: number; byFighters: number; byLaunchers: number; dry: boolean; caught: number }[];
  /**
   * Per region whose sky was reckoned today (laws/contest airLaws): the owner with the most aircraft and
   * launchers over it after the air fight (-1 elsewhere) and its side's share of the sky; it holds the
   * sky at `skyHold` or more. Per region x owner, the aircraft weight it had over the region, and the
   * launcher weight its interceptors held up.
   */
  readonly skyLead: Float32Array;
  readonly skyShare: Float32Array;
  readonly skyAir: Float32Array;
  readonly skySam: Float32Array;
  /** Intents that stopped being live today: arrived, or ended with a reason. */
  readonly ended: EndedOrder[];
  readonly politics: PoliticalEvent[];
  /** Per region: workers building there today, who are not at their usual work. */
  readonly builders: Float64Array;
  /** Construction finished today, or stopped because the region changed hands. */
  readonly builds: BuildEvent[];
  /**
   * Per sea zone and intruder: forces of a nation at peace in another's waters today (laws/contest
   * presenceLaws), their weight, aircraft and ships, and whether the nation whose waters they are met them.
   */
  readonly presence: Presence[];
  /** What nations said in public today: each change of footing, each claim stood down from with its reason, and each war entered or widened with its reasons. */
  readonly words: Word[];
}

/**
 * A nation's public words toward another: on its footing, a warning that names the gathering it saw
 * (will/will.ts WHY says why) or, at calm, a stand-down; on entering a war against it, or fighting it
 * further, the reasons the enter order named (will/stakes.ts), beside the nation they were for or -1.
 */
export type Word = FootingWord | EnterWord | StepWord | PressureWord | QuarantineWord | RequisitionWord;
/** A nation at full war takes its civilian ships into its forces: the formation they make (Geography.formations), where, and its troop berths. `toward` is the owner itself. */
export interface RequisitionWord { readonly kind: 'requisition'; readonly owner: number; readonly toward: number; readonly def: number; readonly at: number; readonly berths: number }
/**
 * A week of one nation's quarantine of another's energy shipping, as the inspections announce it: the
 * share of the tankers bound for it turned back yesterday, the days its LNG and oil last at
 * yesterday's use, the share of its people's power need its grid met, and the nations whose ships
 * escort its tankers.
 */
export interface QuarantineWord { readonly kind: 'quarantine'; readonly owner: number; readonly toward: number; readonly week: number; readonly inspected: number; readonly gasDays: number; readonly oilDays: number; readonly power: number; readonly escorts: readonly number[] }
export interface Presence { readonly zone: number; readonly by: number; readonly on: number; readonly weight: number; readonly aircraft: number; readonly ships: number; readonly met: boolean; readonly usd: number }
/** A week of one nation's forces in another's waters, as the nation whose waters they are counted them: aircraft and ships a day summed over the week, how many it met, and what meeting them cost it. */
export interface PressureWord { readonly kind: 'pressure'; readonly owner: number; readonly toward: number; readonly aircraft: number; readonly ships: number; readonly met: number; readonly usd: number }
export interface FootingWord { readonly kind: 'footing'; readonly owner: number; readonly toward: number; readonly footing: Footing; readonly why: number; readonly seen: RivalSeen | null }
/**
 * A claimant's step on the ladder below war toward `toward`, whose land at `at` it presses, from the
 * rung it leaves (`rung`: its press, or the quarantine a deterred press became) to `to`: a quarantine
 * of the rival's energy, or its floor, the aim dropped. `from` is where it had gathered, or -1; `days`
 * how long it held the aim. Why: `unbacked`, the opening for a landing closed but `backers`, the nations
 * it read as fighting for the rival, would not fight a quarantine; `deterred`, they would fight (at
 * their level) the press or the quarantine; `escorted`, their ships and the rival's escort its tankers
 * through the cordon (`backers` are the escorts); `window`, it held the aim past its time without the
 * moment to strike; `home`, its people stopped backing a war.
 */
export interface Step {
  readonly rung: 'press' | 'quarantine';
  readonly to: 'quarantine' | 'floor';
  readonly why: 'unbacked' | 'deterred' | 'escorted' | 'window' | 'home';
  readonly toward: number;
  readonly at: number;
  readonly from: number;
  readonly days: number;
  readonly backers: readonly { readonly b: number; readonly level: Commit }[];
}
export interface StepWord extends Step { readonly kind: 'step'; readonly owner: number }
export interface EnterWord { readonly kind: 'enter'; readonly owner: number; readonly toward: number; readonly level: Exclude<Commit, 0>; readonly beside: number; readonly joined: boolean; readonly reasons: readonly Reason[] }

/** A building that finished, or stopped when its region passed to another holder. */
export interface BuildEvent {
  readonly region: number;
  readonly kind: BuildKind;
  readonly owner: number;
  readonly done: boolean;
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

/** A fresh report. Its arrays share one buffer: a report is made every day, and one allocation costs far less than twenty. */
export function emptyReport(g: Geography): DayReport {
  const R = g.regions.length, O = g.owners.length, L = g.lanes.length;
  const f64 = R * 9 + GOODS + 2 * L + R * O + O * (6 + EQUIP_KINDS) + O * GOODS * 2, f32 = R * GOODS * 4 + R * 2 + R * O * 2;
  const buf = new ArrayBuffer(f64 * 8 + f32 * 4 + R * 4);
  let at = 0;
  const d = (n: number, fill = 0) => { const a = new Float64Array(buf, at, n); at += n * 8; if (fill) a.fill(fill); return a; };
  const f = (n: number, fill = 0) => { const a = new Float32Array(buf, at, n); at += n * 4; if (fill) a.fill(fill); return a; };
  return {
    output: d(R),
    outputLimit: d(R),
    opinionLimit: d(R * 2),
    opinionDrift: d(R * 2),
    foodMet: d(R, 1),
    energyMet: d(R, 1),
    gridWhy: d(R),
    worldPrice: d(GOODS),
    laneOpen: d(L, 1),
    laneInspected: d(L),
    supplied: d(R * O, 1),
    exportAccess: d(O, 1),
    marketsLost: d(O),
    imports: d(O * GOODS),
    exports: d(O * GOODS),
    casualties: d(O),
    made: d(O * EQUIP_KINDS),
    shares: d(O * 3, -1),
    met: f(R * GOODS, 1),
    burnMet: f(R * GOODS, 1),
    need: f(R * GOODS),
    price: f(R * GOODS),
    skyLead: f(R, -1),
    skyShare: f(R),
    skyAir: f(R * O),
    skySam: f(R * O),
    network: new Int32Array(buf, at, R).fill(-1),
    captures: [],
    battles: [],
    fled: [],
    evacuations: [],
    surrenders: [],
    strikes: [],
    ended: [],
    politics: [],
    builders: new Float64Array(R),
    builds: [],
    presence: [],
    words: [],
  };
}
