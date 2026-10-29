// The world's data: regions holding amounts, joined by links, owned by owners.
//
// Every amount lives in one Float64Array of cells. A holder is a region or an owner's seat
// (a region with no area that holds what belongs to the nation as a whole: its treasury and
// its trained reservists not yet called up).
//
// Goods (food, crude oil, fuel, gas, coal, chips) are kinds like any other, held by every region and by
// the world market, which is the seat of the outside world ('WLD').
//
// A region's people are its civilians, in three age groups. Soldiers, sailors and airmen are people
// too: they are counted in their formations' cells, taken out of the working-age group when they join,
// so a nation's population is its civilians plus its forces.
//
// Infrastructure sites (ports, power plants, refineries, LNG terminals, air bases, naval bases) come next, one cell
// each: site cell = siteBase + site id. A site's cell is its condition, 1 whole and 0 wrecked.
//
// Construction follows: one cell per region and kind of thing a nation can build, holding how far
// the work there has got, 0 to 1: build cell = buildBase + region * BUILDS + build kind.
//
// Formations come last, FORM_KINDS cells per slot: what each holds of people, kit, lift, rounds and
// stores (formations.ts): formation cell = formBase + slot * FORM_KINDS + kind.

import type { Picture } from './knowledge';
import type { FormationDef, Formations } from './formations';
import type { Battle } from './battles';
import type { Chronicle } from './chronicle';

export const KIND = {
  young: 0, working: 1, old: 2, backing: 3,
  food: 4, crude: 5, fuel: 6, gas: 7, coal: 8, chips: 9,
  capacity: 10, money: 11, reservists: 12, arms: 13,
  war: 14, loyalty: 15, wrecked: 16,
} as const;
export const KINDS = 17;
export type Kind = (typeof KIND)[keyof typeof KIND];
export const KIND_NAMES = ['children', 'working-age people', 'elderly', 'people backing the government', 'food', 'crude oil', 'fuel', 'gas', 'coal', 'chips',
  'capacity', 'money', 'reservists', 'arms industry', 'people backing the war', 'people loyal to their nation', 'wrecked capacity'] as const;
/**
 * Units of each kind. A belief (backing, war, loyalty) is stored as the number of people who hold it, so
 * moving people moves their beliefs with them; its share is that number over the region's civilians.
 * Goods (food to chips) are held in every region and in the world market's seat. Reservists sit at a nation's seat. Wrecked capacity is output capacity strikes destroyed that the region has not yet
 * rebuilt (laws/build).
 */
export const KIND_UNITS = ['persons aged 0-14', 'persons aged 15-64', 'persons aged 65+', 'persons', 'person-days of food',
  'barrels of crude oil', 'barrels of refined fuel', 'tonnes of LNG equivalent', 'tonnes of coal (6,000 kcal)', 'US$ of chips at 2024 prices',
  'US$ per day of output', 'US$', 'persons', 'US$ per day of military equipment', 'persons', 'persons', 'US$ per day of output'] as const;
/** The goods, in kind order: index g holds kind KIND.food + g. */
export const GOOD = { food: 0, crude: 1, fuel: 2, gas: 3, coal: 4, chips: 5 } as const;
export const GOODS = 6;
export const goodKind = (g: number) => (KIND.food + g) as Kind;
/**
 * What people believe, each a share of the people who hold it: that their government should stay,
 * that their nation's war (or a war to defend it) is worth fighting, and that they belong to the
 * nation whose land they live on. Each is about their home nation, whoever holds the region.
 */
export const BELIEFS = [KIND.backing, KIND.war, KIND.loyalty] as const;
export type Belief = (typeof BELIEFS)[number];
/** A belief's column in per-owner belief tables. */
export const beliefIndex = (b: Belief) => (b === KIND.backing ? 0 : b === KIND.war ? 1 : 2);
/** The age groups, youngest first; people grow from one into the next. */
export const COHORTS = [KIND.young, KIND.working, KIND.old] as const;
/**
 * Years spent in each age group before growing into the next (0-14, then 15-64). Ages are taken as
 * evenly spread within a group, so a fifteenth of children reach working age each year.
 */
export const COHORT_YEARS = [15, 50] as const;

/** A formation's arm, and the people it is made of: soldiers, sailors, or aircrew and ground crew. */
export const FORCE = { troops: 0, ships: 1, planes: 2 } as const;
export const FORCE_KINDS = 3;
export const FORCE_NAMES = ['troops', 'ships', 'planes'] as const;
export type ForceKind = (typeof FORCE)[keyof typeof FORCE];

/** Heavy equipment that ground forces field, counted in systems. */
export const EQUIP = { armour: 0, artillery: 1, airDefence: 2 } as const;
export const EQUIP_KINDS = 3;
export const EQUIP_NAMES = ['armour', 'artillery', 'air defence'] as const;
export type EquipKind = (typeof EQUIP)[keyof typeof EQUIP];

/**
 * What a formation holds, one cell each: its people; its kit in systems (kit.ts), airframes and hulls;
 * the troops its hulls lift in one trip; its interceptor and strike rounds; its food in person-days and
 * fuel in barrels.
 */
export const FORM = {
  people: 0, armour: 1, artillery: 2, airDefence: 3, aircraft: 4, warships: 5, lift: 6,
  interceptors: 7, missiles: 8, food: 9, fuel: 10,
} as const;
export const FORM_KINDS = 11;
export type FormKind = (typeof FORM)[keyof typeof FORM];
export const FORM_NAMES = ['people', 'armour', 'artillery', 'air defence', 'aircraft', 'warships', 'troop berths', 'interceptors', 'missiles', 'food', 'fuel'] as const;
/**
 * Kinds from here on are used up: rounds and stores. Eating, firing, losses and transfers take them
 * from what today's earlier draws left (reactions.ts unasked), so that a formation short of them is
 * never rationed in what moves or dies.
 */
export const USED_UP = FORM.interceptors;
/** The formation kinds that hold rounds, interceptors then missiles; per-owner round tables are indexed owner * ROUNDS.length + n. */
export const ROUNDS = [FORM.interceptors, FORM.missiles] as const;
/** The formation cell kind holding one kind of kit. */
export const kitForm = (e: EquipKind) => (FORM.armour + e) as FormKind;
/** Most formations alive at once. The snapshot fields about 800; splits and garrisons take the rest. */
export const MAX_FORMATIONS = 4096;

export type Label = 'measured' | 'sourced' | 'guess';
export interface Fact {
  readonly value: number;
  readonly unit: string;
  readonly label: Label;
  readonly source: string;
}

/**
 * Land is the map's districts; sea its zones; outside a neighbour's land in the box, one region a nation;
 * a home is a nation's land off the map, with no outline, holding its people and its forces at home and
 * joined to the map by the routes they take (data-build/scripts/homes.py).
 */
export type RegionKind = 'land' | 'sea' | 'outside' | 'home';

export interface Region {
  readonly id: number;
  readonly name: string;
  readonly province: string;
  readonly kind: RegionKind;
  readonly areaKm2: number;
  readonly lon: number;
  readonly lat: number;
  readonly ports: number;
  /** Snapshot values, the baseline that labour and losses are measured against. */
  readonly people0: number;
  /** Working-age civilians at the snapshot, the measure of a full workforce. */
  readonly working0: number;
  readonly output0: number;
  /** 0 for flat plain to 1 for high mountains. */
  readonly rugged: number;
}

/** The infrastructure the engine models one by one. Cities stay as the regions' people. */
export type SiteKind = 'port' | 'power' | 'refinery' | 'terminal' | 'airbase' | 'navalbase';

/**
 * What a nation can build in a region it holds. The first SITE_BUILDS are sites: each land region has
 * one buildable site of each such kind (Geography.slots), which counts once its construction is done.
 * Factories and arms works add to the region's capacity and arms industry when they are finished.
 */
export const BUILD = { power: 0, refinery: 1, terminal: 2, port: 3, airbase: 4, factory: 5, arms: 6 } as const;
export const BUILDS = 7;
export const SITE_BUILDS = 5;
export type BuildKind = keyof typeof BUILD;
export const BUILD_KINDS = Object.keys(BUILD) as readonly BuildKind[];
export type SiteBuildKind = Extract<BuildKind, SiteKind>;

export interface Site {
  readonly id: number;
  readonly kind: SiteKind;
  readonly name: string;
  readonly region: number;
  readonly lon: number;
  readonly lat: number;
  /** Its weight among sites of its kind: MW, barrels a day, or a class weight (see sites.ts). */
  readonly size: number;
  /**
   * Its position in sites.json's list, with LNG terminals after it (snapshot allSites), so the map can
   * find it; -1 for a site a nation can build (Geography.slots), whose size counts only once it is built.
   */
  readonly index: number;
  /** The nation that runs it where that is not the nation whose land it stands on (US bases in Japan and Korea), or -1. */
  readonly operator: number;
  /** For a power plant, the good it burns (GOOD index), or -1 for hydro, nuclear, wind and the rest. */
  readonly good: number;
}

/**
 * What the snapshot says about goods: who makes, uses and trades what, and where it lands. Built
 * once by goods.ts from data-build/out/goods.json; every amount is per day in the good's unit.
 */
export interface GoodsGeo {
  /** Per good: US$ per unit of its cell at 2024 prices. */
  readonly price0: Float64Array;
  /** Per owner x good: days of normal use the nation keeps in store. */
  readonly stockDays: Float64Array;
  /** Per owner x good: units its economy uses per US$ of output, and each person uses at home. */
  readonly perDollar: Float64Array;
  readonly perPerson: Float64Array;
  /** Per owner x good: what the nation used at the snapshot (made plus imported less exported). */
  readonly use0: Float64Array;
  /** Per owner x good: net imports at the snapshot, negative for net exports. */
  readonly net0: Float64Array;
  /** Per owner x good: what all its lanes carry when trade is normal, the measure of their capacity. */
  readonly lane0: Float64Array;
  /** Per owner: US$ its other exports earn to pay for its net imports of goods at the snapshot (negative: it spends a surplus). */
  readonly bill0: Float64Array;
  /** Per region x good: made at the snapshot at full labour (food farmed; crude, gas and coal extracted; chips). */
  readonly made: Float64Array;
  /** Per region: barrels of crude its refineries run when whole. */
  readonly refine: Float64Array;
  /** Per region x good: what its power plants burn when whole. */
  readonly burn: Float64Array;
  /** Per region x good: what a plant there burns per MW, as its region's plants of that fuel do, or else its nation's. */
  readonly burnPerMW: Float64Array;
  /** Per owner: barrels of crude its refineries run per barrel a day of their capacity. */
  readonly perBpd: Float64Array;
  /** Per lane x good: share of its destination nation's trade in the good that crosses it. */
  readonly laneShare: Float64Array;
  /** The owner whose seat is the world market (the rest of the world), or -1. */
  readonly world: number;
  /** Per good: the world market's normal stock. */
  readonly worldStock: Float64Array;
  /** Per good: what the rest of the world can add to or hold back from its sales a day at once, and grow them by each year. */
  readonly worldSpare: Float64Array;
  /** Per owner: US$ of munitions made per day in peacetime, counting only what serves in the region. */
  readonly munitionsMade: Float64Array;
  /** Per owner x ROUNDS: rounds held at the snapshot, the yardstick of its magazines and of the reserve the AI keeps. */
  readonly rounds0: Float64Array;
  /** Per owner x ROUNDS: rounds of each kind its works make per US$ of munitions, at its peacetime mix. */
  readonly roundsPerUsd: Float64Array;
  /** Per owner: 1 where open sources give its munitions, so that running short of them matters. */
  readonly armed: Uint8Array;
  /** Per owner: its arms works at home at the snapshot, the yardstick of its munition production. */
  readonly arms0: Float64Array;
  /** The regions with arms works at the snapshot; works are only ever lost, so no others ever have any. */
  readonly armsAt: Int32Array;
}

/** Over a land border, between sea zones or a sea zone and a coast, or a route only aircraft fly (from an off-map home). */
export type LinkKind = 'land' | 'sea' | 'coast' | 'air';

export interface Link {
  readonly a: number;
  readonly b: number;
  readonly kind: LinkKind;
  readonly borderKm: number;
  readonly roads: number;
  readonly rails: number;
  /** Distance between the two region centres, or for a route from an off-map home the km along it. */
  readonly km: number;
}

/**
 * A sea lane or an overland trade route: a link between a source holder and a port region that
 * crosses a list of sea zones. A hostile navy in any of those zones denies part of its capacity.
 */
export interface Lane {
  readonly id: number;
  /** Source holder: a seat of an overseas power, or an outside region. */
  readonly from: number;
  readonly to: number;
  readonly via: readonly number[];
  readonly purpose: 'import' | 'coastal';
}

export interface Owner {
  readonly id: number;
  readonly iso: string;
  /** As a label or a heading: United States. */
  readonly name: string;
  /** Inside a sentence: the United States. A line that opens with it capitalises it (`cap`). */
  readonly the: string;
  /** Its possessive inside a sentence: the United States', China's. */
  readonly whose: string;
  readonly facts: Readonly<Record<string, Fact>>;
}

/** A sentence's first letter in capitals, for lines that open with a nation's `the`. */
export const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const STANCE = { peace: 0, war: 1, ally: 2 } as const;
export type Stance = (typeof STANCE)[keyof typeof STANCE];

/**
 * How far a nation at war has committed to it. A nation attacked, or attacking, fights in full. One
 * that enters another's war may hold back: limited is air strikes at the enemy's forces and bases from
 * where it is allowed to fly, with no fleet sent and nothing sent from home.
 */
export const COMMIT = { none: 0, limited: 1, full: 2 } as const;
export type Commit = (typeof COMMIT)[keyof typeof COMMIT];

/**
 * How a nation at peace stands toward another, by what it has seen of it (will/will.ts): calm;
 * watchful once it sees forces gather near its land or land it protects, or foreign forces in its
 * waters; ready once a gathering is plain. Each rung brings its acts: a warning, a raised budget,
 * reinforcements, a surge. Above them, pressure: grey-zone patrols in the other's waters, a rung a
 * nation climbs by its own will and that only its will leaves (designs/ladder.md); and quarantine: its
 * ships inspect the other's energy shipping and turn it back, short of war (orders.ts blockade). On
 * top, at peace or war, threat: a nuclear power's public threat of nuclear use against the other, which
 * bites through people's will and never through a bomb (laws/change dread).
 */
export const FOOTING = { calm: 0, watchful: 1, ready: 2, pressure: 3, quarantine: 4, threat: 5 } as const;
export type Footing = (typeof FOOTING)[keyof typeof FOOTING];
/** Each footing's name, by its value. */
export const FOOTING_NAMES = Object.keys(FOOTING) as readonly (keyof typeof FOOTING)[];

/** What a nation's forces did in another's waters, per owner pair (State.pressed): this week's running sums, then last week's. */
export const PRESSED = { aircraft: 0, ships: 1, met: 2, usd: 3 } as const;
export const PRESSED_KINDS = 4;

/** Owner-level settings: laws and policies. Changed with the `change` verb. */
/**
 * A nation's standing policies. Relief is the share of output a year paid to households to cover dear
 * living and lost work; crackdown is 1 while police and troops break up protests and strikes.
 */
export const SETTING = { taxRate: 0, militaryBudget: 1, relief: 2, crackdown: 3 } as const;
export const SETTINGS = 4;

/** Things that never change after load. */
export interface Geography {
  readonly date: string;
  readonly regions: readonly Region[];
  readonly links: readonly Link[];
  readonly lanes: readonly Lane[];
  /**
   * Infrastructure: the real sites, ordered by region so that region r's are ids siteStart[r] to
   * siteStart[r + 1], then the sites nations can build, which have size 0 until built.
   */
  readonly sites: readonly Site[];
  readonly siteStart: Int32Array;
  /** Per region x REST (sites.ts): the size of its sites too small to name, which no strike reaches. */
  readonly rest: Float64Array;
  /** Per region x site build kind (BUILD below SITE_BUILDS): the site that can be built there, or -1. */
  readonly slots: Int32Array;
  readonly owners: readonly Owner[];
  /**
   * Per owner: 1 where the nation keeps books on the map: its land districts hold its people and its
   * output, so its economy, trade, treasury and building run in the engine. The rest are a single
   * outside region or an off-map home, whose economy the engine does not model.
   */
  readonly books: Uint8Array;
  /** Per region: the nation whose people live there, by the snapshot; -1 for sea. */
  readonly homeOwner: Int32Array;
  /** Owner pairs (O x O, both ways) that arm each other without an alliance to fight for each other. */
  readonly partners: Uint8Array;
  /** owners x owners: the share of the row nation's goods exports bought by the column nation (sourced). */
  readonly tradeShare: Float64Array;
  /** Aircraft per owner at the snapshot, wings and carriers: the measure a nation's gifts are held against. */
  readonly planes0: Float64Array;
  /** Forces per owner at the snapshot, all services: the peacetime strength a nation trains and works around. */
  readonly personnel0: Float64Array;
  /** Land neighbours per region (CSR over link ids), for movement and flow. */
  readonly adjStart: Int32Array;
  readonly adjLink: Int32Array;
  /** Per region, the regions whose sky reaches its own (CSR over region ids): linked ones, and for an island the land across a short crossing. */
  readonly skyStart: Int32Array;
  readonly skyNear: Int32Array;
  /** Goods: who makes, uses and trades what, and where it lands (goods.ts). */
  readonly goods: GoodsGeo;
  /** Per owner: the tax share and baseline daily spending. */
  readonly revenueShare: Float64Array;
  readonly spend0: Float64Array;
  /**
   * Per owner: the sourced growth of output per worker per day. Capacity grows only by investment
   * (laws/build); this sets how fast capacity wears out, so that an untouched year grows at the real rate.
   */
  readonly outputTrend: Float64Array;
  /** Per owner: the share of its output its people and firms save and invest. */
  readonly savings: Float64Array;
  /** Per owner: births per civilian per day; per owner x age group: deaths per person per day. */
  readonly birthRate: Float64Array;
  readonly deathRate: Float64Array;
  /** Per owner: share of output that depends on export lanes: the value its own economy adds to its exports, against its output. */
  readonly exportShare: Float64Array;
  readonly quality: Float64Array;
  /** Per owner: the region that is its seat of government, or -1. */
  readonly capital: Int32Array;
  /** Per owner: days between the elections that decide who governs; 0 where none are held. */
  readonly electionTerm: Float64Array;
  /** Per owner x BELIEFS: the share of its people holding each belief at the snapshot, from its polls (beliefs.ts); -1 for a nation nobody polls. */
  readonly beliefSeed: Float64Array;
  /** Per owner: how freely news reaches its people, 0 to 1 (RSF index score / 100); beliefs shift more slowly where it is low. */
  readonly pressFreedom: Float64Array;
  /** owners x owners: the share of the row nation's people favourable to the column nation at the snapshot, from polls where there are any (statecraft.ts). */
  readonly favourSeed: Float64Array;
  /** The named formations of the snapshot: army units from open sources, fleets and air wings by base (formations.ts). */
  readonly formations: readonly FormationDef[];
  /** owners x owners: the footing the row nation already held toward the column nation on the first day (snapshot.ts LADDER_SEED): the floor its will steps down to. */
  readonly floor: Int8Array;
  /** Per owner: its nuclear warheads at the start of 2025 (snapshot.ts WARHEADS); only a nation holding some can threaten. */
  readonly warheads: Float64Array;
}

/** Everything that changes. Plain typed arrays so a save, a fork or a fingerprint is a copy. */
export interface State {
  day: number;
  /** The run's seed: every noise in the engine is a hash of it (noise.ts), so runs differ only by it and the orders given. */
  readonly seed: number;
  readonly amount: Float64Array;
  /** Owner of each region; -1 for sea zones. */
  readonly holder: Int32Array;
  /** owners x owners. */
  readonly stance: Int8Array;
  /** owners x owners: 1 where the row owner has offered the column owner peace on current lines. */
  readonly offers: Uint8Array;
  /** owners x owners: 1 where the row owner started the war it is fighting with the column owner. */
  readonly started: Uint8Array;
  /** owners x owners: 1 where the row owner has stopped trading with the column owner. */
  readonly embargo: Uint8Array;
  /** owners x owners: how far the row owner has committed to its war with the column owner (COMMIT); none at peace. */
  readonly commit: Int8Array;
  /** owners x owners: the day the pair's war began or land last changed hands between them; how long a war has gone nowhere. */
  readonly front: Int32Array;
  /** Per region x owner: km the owner has pushed into a land district held by an enemy, 0 to depthKm (laws/contest controlLaws). */
  readonly push: Float64Array;
  /** owners x SETTINGS. */
  readonly setting: Float64Array;
  /** Per owner: the day of its next election, or -1 where none are held. */
  readonly nextElection: Int32Array;
  /** Per owner: days in a row its people (or, where no elections are held, its generals) have been turned against the government. */
  readonly unrest: Int32Array;
  /** Per owner: the day its current spell of war began, or -1 at peace. */
  readonly warStart: Int32Array;
  /** Per owner: the last day an enemy's troops stood on its home land, or -1 if never (step.ts). */
  readonly invaded: Int32Array;
  /** Per owner: its people and forces killed or wounded by the enemy since its current war began (battles and strikes). */
  readonly casualties: Float64Array;
  /** Watchers x regions: people from that home district (formations.ts homeOf) the watcher knows were lost to the enemy; a nation knows its own and its allies' losses and those of the nations it fights. */
  readonly mourned: Float64Array;
  /** Per owner: 1 while protests and strikes are spreading because few back the government. */
  readonly protesting: Uint8Array;
  /** Per good: the box's net purchase from the rest of the world per day, as the rest of the world has come to expect it. */
  readonly worldTrade: Float64Array;
  /** What each nation has seen of the others, and when (knowledge.ts). */
  readonly picture: Picture;
  /** Per region x BUILDS: the owner building there, paying from its treasury, or -1. */
  readonly building: Int32Array;
  /** Per region: share of its spare farmland turned over to staple crops since food grew dear, 0 to 1. */
  readonly sown: Float64Array;
  /** Per region: the owner whose order evacuates its people, -1 for none; it holds while that owner holds the region (laws/people). An order, so it is not mixed into the fingerprint: what it does is, through the people it moves. */
  readonly evacuating: Int16Array;
  /** Per owner: the day its government last fell, while the crisis that brought it down lasts; -1 otherwise. */
  readonly fellDay: Int32Array;
  /** Per owner: the day it requisitioned its civilian ships for war (FormationDef atWar), -1 if never. */
  readonly requisitioned: Int32Array;
  /** owners x owners: the share of the row nation's people favourable to the column nation (statecraft.ts). */
  readonly favour: Float64Array;
  /** owners x owners x BANS: 1 where the row nation bans its exports of a good to the column nation; the last is a boycott of all it buys from it. */
  readonly ban: Uint8Array;
  /** Per region x BUILDS: how many of each kind have been finished there since the start. */
  readonly works: Float64Array;
  /** Per owner x LEDGER: treasury and daily output at the last two monthly marks and at the start (statecraft.ts). */
  readonly ledger: Float64Array;
  /** The formations every force belongs to (formations.ts). */
  readonly forms: Formations;
  /** Every battle fought, oldest first (battles.ts). */
  readonly battles: Battle[];
  /** What the player's nation has been told, a line a moment (chronicle.ts). */
  readonly chronicle: Chronicle;
  /** Per owner: what its will aims at (aims.ts AIM, 0 for none), and the region it aims at, -1 for none. */
  readonly aim: Int8Array;
  readonly aimAt: Int32Array;
  /** Per owner: the day its aim last changed, set or dropped; -1 if it has never held one. A dropped aim starts the cooldown before a claim is pressed again. */
  readonly aimDay: Int32Array;
  /** Per owner: the kind of heavy equipment its arms works make (EquipKind), or -1 for whichever its army is furthest short of. */
  readonly makes: Int8Array;
  /** owners x owners: the row nation's footing toward the column nation (FOOTING), the day it last changed, and why (will/will.ts WHY). */
  readonly footing: Int8Array;
  readonly footingDay: Int32Array;
  readonly why: Int8Array;
  /**
   * owners x owners x 2 x PRESSED_KINDS: what the row nation's forces did in the column nation's
   * waters (laws/contest presenceLaws), summed over the days of this week, then the week before: its
   * aircraft and ships there a day, how many of them the column nation met, and what meeting them cost it.
   */
  readonly pressed: Float64Array;
  /** sea zones x owners: the last day the owner's forces stood in the zone as another nation's waters, -1 if never. */
  readonly pressedDay: Int32Array;
}

export interface World {
  readonly geo: Geography;
  readonly state: State;
}

export const regionCount = (g: Geography) => g.regions.length;
export const ownerCount = (g: Geography) => g.owners.length;
export const holderCount = (g: Geography) => g.regions.length + g.owners.length;
export const seatHolder = (g: Geography, owner: number) => g.regions.length + owner;
export const cell = (holder: number, kind: Kind) => holder * KINDS + kind;

/** A nation's yearly output in the snapshot, the yardstick for its debt. */
export const gdp0 = (g: Geography, o: number) => (g.revenueShare[o] > 0 ? (g.spend0[o] * 365) / g.revenueShare[o] : 0);

/**
 * What a nation owes, in years of its snapshot output; 0 while its treasury is in credit. Only
 * nations that keep books on the map have a treasury that balances, so the others never owe.
 */
export function debtYears(g: Geography, s: State, o: number): number {
  const y = gdp0(g, o), money = s.amount[cell(seatHolder(g, o), KIND.money)];
  return g.books[o] && y > 0 && money < 0 ? -money / y : 0;
}
export const siteBase = (g: Geography) => holderCount(g) * KINDS;
export const siteCell = (g: Geography, site: number) => siteBase(g) + site;
export const buildBase = (g: Geography) => siteBase(g) + g.sites.length;
export const buildCell = (g: Geography, region: number, b: number) => buildBase(g) + region * BUILDS + b;
export const formBase = (g: Geography) => buildBase(g) + g.regions.length * BUILDS;
export const formCell = (g: Geography, slot: number, k: FormKind) => formBase(g) + slot * FORM_KINDS + k;
export const cellCount = (g: Geography) => formBase(g) + MAX_FORMATIONS * FORM_KINDS;

/** How deep a district is, in km: the square root of its area. Its front is as wide; an attacker must push this far across it to take it. */
export const depthKm = (g: Geography, r: number) => Math.sqrt(g.regions[r].areaKm2);

/** Civilians in a region, all ages. */
export function peopleIn(s: State, region: number): number {
  const c = region * KINDS;
  return s.amount[c + KIND.young] + s.amount[c + KIND.working] + s.amount[c + KIND.old];
}

/** The share of a region's civilians holding a belief (KIND.backing, KIND.war or KIND.loyalty). */
export function shareOf(s: State, region: number, belief: Belief): number {
  const p = peopleIn(s, region);
  return p > 0 ? s.amount[cell(region, belief)] / p : 0;
}

export function stanceOf(s: State, owners: number, a: number, b: number): Stance {
  return s.stance[a * owners + b] as Stance;
}

/** The furthest a nation has committed to any war it is fighting. */
export function commitment(s: State, owners: number, o: number): Commit {
  let most: Commit = COMMIT.none;
  for (let b = 0; b < owners; b++) if (s.stance[o * owners + b] === STANCE.war && s.commit[o * owners + b] > most) most = s.commit[o * owners + b] as Commit;
  return most;
}

export function cloneState(s: State): State {
  return {
    day: s.day,
    seed: s.seed,
    amount: s.amount.slice(),
    holder: s.holder.slice(),
    stance: s.stance.slice(),
    offers: s.offers.slice(),
    started: s.started.slice(),
    embargo: s.embargo.slice(),
    aim: s.aim.slice(),
    aimAt: s.aimAt.slice(),
    aimDay: s.aimDay.slice(),
    makes: s.makes.slice(),
    footing: s.footing.slice(),
    footingDay: s.footingDay.slice(),
    why: s.why.slice(),
    pressed: s.pressed.slice(),
    pressedDay: s.pressedDay.slice(),
    commit: s.commit.slice(),
    front: s.front.slice(),
    push: s.push.slice(),
    setting: s.setting.slice(),
    nextElection: s.nextElection.slice(),
    unrest: s.unrest.slice(),
    warStart: s.warStart.slice(),
    invaded: s.invaded.slice(),
    casualties: s.casualties.slice(),
    mourned: s.mourned.slice(),
    protesting: s.protesting.slice(),
    worldTrade: s.worldTrade.slice(),
    picture: { day: s.picture.day.slice(), how: s.picture.how.slice(), who: s.picture.who.slice(), amount: s.picture.amount.slice(), site: s.picture.site.slice(), work: s.picture.work.slice(), stock: s.picture.stock.slice(), stockDay: s.picture.stockDay.slice(), watching: s.picture.watching.slice(), raidDay: s.picture.raidDay.slice(), raidBy: s.picture.raidBy.slice(), raidOnto: s.picture.raidOnto.slice(), raidSite: s.picture.raidSite.slice(), base: s.picture.base.slice() },
    building: s.building.slice(),
    sown: s.sown.slice(),
    evacuating: s.evacuating.slice(),
    fellDay: s.fellDay.slice(),
    requisitioned: s.requisitioned.slice(),
    favour: s.favour.slice(),
    ban: s.ban.slice(),
    works: s.works.slice(),
    ledger: s.ledger.slice(),
    forms: Object.fromEntries(Object.entries(s.forms).map(([k, v]) => [k, v.slice()])) as unknown as Formations,
    battles: s.battles.map((b) => ({ ...b, forms: b.forms.slice(), log: b.log.slice(), beats: b.beats.slice(), outnumbered: [...b.outnumbered] as [number, number], lost: [...b.lost] as [number, number] })),
    chronicle: { lines: s.chronicle.lines.slice(), made: s.chronicle.made.slice(), sky: s.chronicle.sky.slice(), skyNext: s.chronicle.skyNext.slice() },
  };
}

/** A cheap deterministic hash of the whole state, for determinism checks across runs and hosts. */
export function fingerprint(s: State): string {
  let h1 = 0x811c9dc5 ^ s.day;
  let h2 = 0x01000193 ^ s.seed;
  const mix = (arr: ArrayLike<number> & { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }) => {
    const u = new Uint32Array(arr.buffer, arr.byteOffset, arr.byteLength >>> 2);
    for (let i = 0; i < u.length; i++) {
      h1 = Math.imul(h1 ^ u[i], 0x01000193);
      h2 = Math.imul(h2 + u[i], 0x5bd1e995) ^ (h2 >>> 15);
    }
  };
  mix(s.amount);
  mix(s.stance);
  mix(s.offers);
  mix(s.started);
  mix(s.embargo);
  mix(s.aim);
  mix(s.aimAt);
  mix(s.aimDay);
  mix(s.makes);
  mix(s.footing);
  mix(s.footingDay);
  mix(s.why);
  mix(s.pressed);
  mix(s.pressedDay);
  mix(s.commit);
  mix(s.front);
  mix(s.push);
  mix(s.holder);
  mix(s.setting);
  mix(s.nextElection);
  mix(s.unrest);
  mix(s.warStart);
  mix(s.casualties);
  mix(s.mourned);
  mix(s.protesting);
  mix(s.worldTrade);
  mix(s.picture.day);
  mix(s.picture.who);
  mix(s.picture.amount);
  mix(s.building);
  mix(s.sown);
  mix(s.fellDay);
  mix(s.favour);
  mix(s.ban);
  mix(s.works);
  for (const v of Object.values(s.forms)) mix(v);
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}
