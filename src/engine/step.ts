// One day of the world: every process is a reaction with a rate and a list of (cell, coefficient)
// terms. Each day the laws below write today's reactions into a buffer, shared inputs are rationed
// proportionally, and then every term is applied through one write path that also records the
// largest cause of each cell's change.
//
//   convert   produce, farm, mine, eat, spend        (Leontief: the scarcest input binds)
//   flow      land links, coastal lanes, imports     (pressure: gap in days of supply)
//   contest   battles on land and at sea, captures   (Lanchester, linear)
//   change    people, capacity trend, mood           (growth and relaxation)
//
// Determinism: loops run in index order, no randomness, and the same inputs give the same bits.

import { type Params } from './rules';
import {
  FORCE,
  FORCE_KINDS,
  KIND,
  KINDS,
  SETTING,
  SETTINGS,
  STANCE,
  cell,
  forceCell,
  seatHolder,
  type Geography,
  type Kind,
  type State,
  type World,
} from './world';
import type { Intent } from './orders';

/** Why a reaction ran at the rate it did: its single binding constraint. */
export const LIMIT = {
  none: 0,
  capacity: 1, // index: region whose capacity bound
  input: 2, // index: cell that ran short (rationed)
  labour: 3, // index: region that lost people
  exports: 4, // index: owner whose export lanes are cut
  mood: 5, // index: region whose mood fell
  lane: 6, // index: lane id
  denied: 7, // index: sea zone where a hostile navy denies the lane
  order: 8, // index: order id
  enemy: 9, // index: owner fought against
  hunger: 10, // index: region short of food
  occupied: 11, // index: region held by a foreign power
  war: 12, // index: owner at war
  trend: 13, // index: owner whose sourced trend drives it
  stock: 14, // index: owner refilling its stocks
  network: 15, // index: supply network (its lowest region id)
} as const;
export type LimitKind = (typeof LIMIT)[keyof typeof LIMIT];
export const packLimit = (kind: LimitKind, index: number) => kind * 0x1000000 + index;
export const unpackLimit = (l: number) => ({ kind: Math.floor(l / 0x1000000) as LimitKind, index: l % 0x1000000 });

export const LAW = {
  produce: 0, farm: 1, mine: 2, eat: 3, spend: 4,
  market: 5, homes: 6, import: 7,
  people: 8, trend: 9, mood: 10,
  move: 11, battle: 12, strike: 13,
} as const;
export type Law = (typeof LAW)[keyof typeof LAW];
export const LAW_NAMES = ['production', 'farming', 'energy production', 'eating', 'government spending',
  'supply network', 'household use', 'imports', 'births and deaths', 'growth trend', 'public mood',
  'movement', 'battle', 'air strikes'] as const;

/** Cells that may go negative: a treasury below zero is debt. */
const mayGoNegative = (g: Geography, c: number) => c < g.regions.length * KINDS + g.owners.length * KINDS && c % KINDS === KIND.money;

/** Daily reaction buffer, reused across days. */
class Reactions {
  n = 0;
  nTerms = 0;
  law = new Uint8Array(1 << 15);
  site = new Int32Array(1 << 15);
  rate = new Float64Array(1 << 15);
  /** The rate the law asked for before rationing. */
  want = new Float64Array(1 << 15);
  limit = new Float64Array(1 << 15);
  termStart = new Int32Array((1 << 15) + 1);
  termCell = new Int32Array(1 << 17);
  termCoef = new Float64Array(1 << 17);

  reset() {
    this.n = 0;
    this.nTerms = 0;
  }

  begin(law: Law, site: number, rate: number, limit: number) {
    if (this.n + 1 >= this.law.length) this.growReactions();
    const i = this.n++;
    this.law[i] = law;
    this.site[i] = site;
    this.rate[i] = rate;
    this.want[i] = rate;
    this.limit[i] = limit;
    this.termStart[i] = this.nTerms;
    this.termStart[i + 1] = this.nTerms;
    return i;
  }

  term(cellId: number, coef: number) {
    if (this.nTerms + 1 >= this.termCell.length) this.growTerms();
    this.termCell[this.nTerms] = cellId;
    this.termCoef[this.nTerms] = coef;
    this.nTerms++;
    this.termStart[this.n] = this.nTerms;
  }

  private growReactions() {
    const grow = <T extends Uint8Array | Int32Array | Float64Array>(a: T, n: number): T => {
      const b = new (a.constructor as new (n: number) => T)(n);
      b.set(a);
      return b;
    };
    const n = this.law.length * 2;
    this.law = grow(this.law, n);
    this.site = grow(this.site, n);
    this.rate = grow(this.rate, n);
    this.want = grow(this.want, n);
    this.limit = grow(this.limit, n);
    this.termStart = grow(this.termStart, n + 1);
  }

  private growTerms() {
    const n = this.termCell.length * 2;
    const c = new Int32Array(n); c.set(this.termCell); this.termCell = c;
    const k = new Float64Array(n); k.set(this.termCoef); this.termCoef = k;
  }
}

/**
 * The largest contributor to each cell's change on the last day it changed: the law, its site and its
 * binding constraint. A why-chain follows these pointers.
 */
export interface Causes {
  readonly law: Int8Array;
  readonly site: Int32Array;
  readonly limit: Float64Array;
  readonly delta: Float64Array;
  readonly day: Int32Array;
}

export function createCauses(cells: number): Causes {
  return {
    law: new Int8Array(cells).fill(-1),
    site: new Int32Array(cells),
    limit: new Float64Array(cells),
    delta: new Float64Array(cells),
    day: new Int32Array(cells).fill(-1),
  };
}

/** What the day produced, per region and per owner, for the map and the harness. */
export interface DayReport {
  readonly output: Float64Array; // per region, US$ today
  readonly foodMet: Float64Array; // per region, share of food need met today
  readonly energyMet: Float64Array; // per region, share of production's energy met today
  readonly laneOpen: Float64Array; // per lane, share of capacity not denied
  readonly network: Int32Array; // per region, its supply network (lowest region id), -1 if none
  readonly exportAccess: Float64Array; // per owner
  readonly imports: Float64Array; // per owner x 2 (food, energy) today
  readonly captures: { region: number; from: number; to: number; order: number }[];
  readonly battles: { region: number; sides: number[]; losses: number }[];
  readonly strikes: { from: number; to: number; owner: number; damage: number }[];
}

export interface StepScratch {
  readonly rx: Reactions;
  readonly demand: Float64Array;
  readonly ratio: Float64Array;
  readonly causeMag: Float64Array;
  readonly touched: Int32Array;
  report: DayReport;
}

export function createScratch(g: Geography, cells: number): StepScratch {
  return {
    rx: new Reactions(),
    demand: new Float64Array(cells),
    ratio: new Float64Array(cells).fill(1),
    causeMag: new Float64Array(cells),
    touched: new Int32Array(cells),
    report: snapshotReport(g),
  };
}

/** The report for day zero: the snapshot is a normal day, so output is at its sourced level. */
function snapshotReport(g: Geography): DayReport {
  const report = emptyReport(g);
  for (const r of g.regions) report.output[r.id] = r.output0;
  return report;
}

function emptyReport(g: Geography): DayReport {
  const R = g.regions.length, O = g.owners.length;
  return {
    output: new Float64Array(R),
    foodMet: new Float64Array(R).fill(1),
    energyMet: new Float64Array(R).fill(1),
    laneOpen: new Float64Array(g.lanes.length).fill(1),
    network: new Int32Array(R).fill(-1),
    exportAccess: new Float64Array(O).fill(1),
    imports: new Float64Array(O * 2),
    captures: [],
    battles: [],
    strikes: [],
  };
}

/** Advance the world one day. Mutates state, causes, the intents' progress and scratch.report. */
export function step(w: World, intents: Intent[], P: Params, causes: Causes, sc: StepScratch): DayReport {
  const { geo: g, state: s } = w;
  const prev = sc.report;
  const report = emptyReport(g);
  sc.report = report;
  const rx = sc.rx;
  rx.reset();

  const seaControl = navalDenial(g, s, P);
  lanesOpen(g, s, seaControl, report);
  convertLaws(g, s, P, prev, report, rx);
  changeLaws(g, s, P, prev, rx);
  flowLaws(g, s, P, report, rx);
  moveLaws(g, s, P, intents, rx);
  battleLaws(g, s, P, report, rx);
  strikeLaws(g, s, P, intents, report, rx);

  ration(g, s, sc);
  apply(g, s, sc, causes);
  readCompletion(sc, report);
  captures(g, s, P, intents, report);
  readinessDrift(g, s, P);
  s.day++;
  return report;
}

// ---------------------------------------------------------------- shared reads

const people = (s: State, r: number) => s.amount[cell(r, KIND.people)];
const moodPer = (s: State, r: number) => {
  const pp = people(s, r);
  return pp > 0 ? s.amount[cell(r, KIND.mood)] / pp : 0;
};
const setting = (s: State, o: number, k: number) => s.setting[o * SETTINGS + k];
const atWar = (s: State, O: number, a: number, b: number) => s.stance[a * O + b] === STANCE.war;
const friendly = (s: State, O: number, a: number, b: number) => a === b || s.stance[a * O + b] === STANCE.ally;

function inNationAtWar(s: State, O: number, o: number): boolean {
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) return true;
  return false;
}

// ---------------------------------------------------------------- sea control

/**
 * Per (sea zone, owner): the share of shipping to that owner a hostile navy denies there.
 * denial = hostile / (hostile + escorts + floor). Only sea zones are computed.
 */
export function navalDenial(g: Geography, s: State, P: Params): Float64Array {
  const R = g.regions.length, O = g.owners.length;
  const out = new Float64Array(R * O);
  const strength = new Float64Array(O);
  for (let z = 0; z < R; z++) {
    if (g.regions[z].kind !== 'sea') continue;
    let any = false;
    for (let o = 0; o < O; o++) {
      const ships = s.amount[forceCell(g, z, o, FORCE.ships)] + 0.5 * s.amount[forceCell(g, z, o, FORCE.planes)];
      strength[o] = ships * g.quality[o] * s.readiness[z * O + o];
      if (strength[o] > 0) any = true;
    }
    if (!any) continue;
    for (let o = 0; o < O; o++) {
      let hostile = 0, escort = 0;
      for (let b = 0; b < O; b++) {
        if (strength[b] === 0) continue;
        if (atWar(s, O, b, o)) hostile += strength[b];
        else if (friendly(s, O, b, o)) escort += strength[b];
      }
      if (hostile > 0) out[z * O + o] = hostile / (hostile + escort + P.navalFloor);
    }
  }
  return out;
}

/** Destination owner of a lane's cargo is the holder of the port it ends at. */
function lanesOpen(g: Geography, s: State, denial: Float64Array, report: DayReport) {
  const O = g.owners.length;
  const sum = new Float64Array(O), cnt = new Float64Array(O);
  for (const lane of g.lanes) {
    const o = s.holder[lane.to];
    let open = 1;
    if (o >= 0) for (const z of lane.via) open *= 1 - denial[z * O + o];
    report.laneOpen[lane.id] = open;
    if (lane.purpose === 'import' && o >= 0) { sum[o] += open; cnt[o]++; }
  }
  for (let o = 0; o < O; o++) report.exportAccess[o] = cnt[o] > 0 ? sum[o] / cnt[o] : 1;
}

/** The zone on a lane that denies the most, for the why-chain. */
export function worstZone(g: Geography, s: State, laneId: number, denial: Float64Array): number {
  const lane = g.lanes[laneId];
  const o = s.holder[lane.to];
  let best = -1, bd = 0;
  for (const z of lane.via) if (denial[z * g.owners.length + o] > bd) { bd = denial[z * g.owners.length + o]; best = z; }
  return best;
}

// ---------------------------------------------------------------- convert

function convertLaws(g: Geography, s: State, P: Params, prev: DayReport, report: DayReport, rx: Reactions) {
  const R = g.regions.length;
  for (let r = 0; r < R; r++) {
    const reg = g.regions[r];
    const o = s.holder[r];
    if (reg.kind !== 'land' || o < 0 || g.owners[o].depth !== 'deep' && reg.people0 === 0) continue;
    const pp = people(s, r);
    const labour = reg.people0 > 0 ? Math.min(1.2, pp / reg.people0) : 0;
    const mood = moodPer(s, r);
    const moodFactor = Math.max(0.2, Math.min(1.1, 1 - P.moodWork * (P.moodBase - mood) / P.moodBase));
    const exportFactor = 1 - g.exportShare[o] * (1 - report.exportAccess[o]);
    const occupied = reg.people0 > 0 && g.owners[o].depth === 'deep' ? 1 : 0.5; // a foreign holder runs it at half
    const cap = s.amount[cell(r, KIND.capacity)];

    let limit = packLimit(LIMIT.capacity, r), worst = 1;
    if (labour < worst) { worst = labour; limit = packLimit(LIMIT.labour, r); }
    if (exportFactor < worst) { worst = exportFactor; limit = packLimit(LIMIT.exports, o); }
    if (moodFactor < worst) { worst = moodFactor; limit = packLimit(LIMIT.mood, r); }
    const rate = cap * labour * moodFactor * exportFactor * occupied;
    rx.begin(LAW.produce, r, rate, limit);
    rx.term(cell(r, KIND.energy), -g.energyPerDollar[o]);
    rx.term(cell(seatHolder(g, o), KIND.money), setting(s, o, SETTING.taxRate));

    const farmRate = g.farm[r] * Math.min(1, labour) * Math.min(1, moodFactor);
    if (farmRate > 0) {
      rx.begin(LAW.farm, r, farmRate, labour < 1 ? packLimit(LIMIT.labour, r) : packLimit(LIMIT.capacity, r));
      rx.term(cell(r, KIND.food), 1);
    }
    const mineRate = g.mine[r] * Math.min(1, labour);
    if (mineRate > 0) {
      rx.begin(LAW.mine, r, mineRate, labour < 1 ? packLimit(LIMIT.labour, r) : packLimit(LIMIT.capacity, r));
      rx.term(cell(r, KIND.energy), 1);
    }
    if (pp > 0) {
      rx.begin(LAW.eat, r, pp, packLimit(LIMIT.capacity, r));
      rx.term(cell(r, KIND.food), -1);
      rx.begin(LAW.homes, r, pp, packLimit(LIMIT.capacity, r));
      rx.term(cell(r, KIND.energy), -g.energyPerPerson[o]);
    }
  }
  void prev;
  for (let o = 0; o < g.owners.length; o++) {
    const spend = g.spend0[o] + (setting(s, o, SETTING.militaryBudget) - (g.owners[o].facts.militaryUsd?.value ?? 0) / 365);
    if (spend <= 0) continue;
    rx.begin(LAW.spend, seatHolder(g, o), spend, packLimit(LIMIT.trend, o));
    rx.term(cell(seatHolder(g, o), KIND.money), -1);
  }
}

// ---------------------------------------------------------------- change over time

function changeLaws(g: Geography, s: State, P: Params, prev: DayReport, rx: Reactions) {
  const O = g.owners.length;
  for (let r = 0; r < g.regions.length; r++) {
    const reg = g.regions[r];
    const o = s.holder[r];
    if (reg.kind !== 'land' || o < 0) continue;
    const pp = people(s, r);
    if (pp <= 0) continue;
    const nation = g.owners[o].depth === 'deep' ? o : -1;
    const m = moodPer(s, r);
    const hunger = 1 - prev.foodMet[r];
    const trend = nation >= 0 ? g.popTrend[nation] : 0;
    const dPeople = pp * trend - pp * hunger * P.famine;
    rx.begin(LAW.people, r, dPeople, hunger > 0.01 ? packLimit(LIMIT.hunger, r) : packLimit(LIMIT.trend, o));
    rx.term(cell(r, KIND.people), 1);
    rx.term(cell(r, KIND.mood), m);

    const cap = s.amount[cell(r, KIND.capacity)];
    if (nation >= 0 && cap > 0) {
      rx.begin(LAW.trend, r, cap * g.outputTrend[nation], packLimit(LIMIT.trend, nation));
      rx.term(cell(r, KIND.capacity), 1);
    }

    const out0 = s.amount[cell(r, KIND.capacity)];
    const util = out0 > 0 ? Math.min(1, prev.output[r] / out0) : 1;
    const foreign = reg.people0 > 0 && g.owners[o].depth !== 'deep' || isOccupied(g, s, r);
    const war = inNationAtWar(s, O, o) ? 1 : 0;
    let target = P.moodBase - P.moodFood * hunger - P.moodEnergy * (1 - prev.energyMet[r]) -
      P.moodWork_ * (1 - util) - (foreign ? P.moodOccupied : 0) - P.moodWar * war;
    target = Math.max(0, Math.min(1, target));
    let limit = packLimit(LIMIT.trend, o), biggest = 0;
    const consider = (v: number, l: number) => { if (v > biggest) { biggest = v; limit = l; } };
    consider(P.moodFood * hunger, packLimit(LIMIT.hunger, r));
    consider(P.moodEnergy * (1 - prev.energyMet[r]), packLimit(LIMIT.input, cell(r, KIND.energy)));
    consider(P.moodWork_ * (1 - util), packLimit(LIMIT.capacity, r));
    if (foreign) consider(P.moodOccupied, packLimit(LIMIT.occupied, r));
    if (war) consider(P.moodWar, packLimit(LIMIT.war, o));
    rx.begin(LAW.mood, r, (pp * (target - m)) / P.moodTauDays, limit);
    rx.term(cell(r, KIND.mood), 1);
  }
}

/** Held by someone other than the nation whose people live there. */
function isOccupied(g: Geography, s: State, r: number): boolean {
  return g.homeOwner[r] >= 0 && s.holder[r] !== g.homeOwner[r];
}

// ---------------------------------------------------------------- flow

function foodScale(g: Geography, s: State, r: number, o: number) {
  return Math.max(1, people(s, r)) * g.foodTargetDays[o];
}
function energyScale(g: Geography, s: State, r: number, o: number) {
  return Math.max(1e-6, s.amount[cell(r, KIND.capacity)] * g.energyPerDollar[o] + people(s, r) * g.energyPerPerson[o]) * g.energyTargetDays[o];
}

function flowLaws(g: Geography, s: State, P: Params, report: DayReport, rx: Reactions) {
  const O = g.owners.length;
  // Within each connected supply network of a nation, food and energy flow toward the regions with
  // the fewest days of supply. A region cut off from the rest lives on what it holds.
  const net = report.network;
  supplyNetworks(g, s, report, net);
  const R = g.regions.length;
  const totStock = new Float64Array(R * 2), totScale = new Float64Array(R * 2);
  for (let r = 0; r < R; r++) {
    const c = net[r];
    if (c < 0) continue;
    const o = s.holder[r];
    totStock[c * 2] += s.amount[cell(r, KIND.food)];
    totScale[c * 2] += foodScale(g, s, r, o);
    totStock[c * 2 + 1] += s.amount[cell(r, KIND.energy)];
    totScale[c * 2 + 1] += energyScale(g, s, r, o);
  }
  for (let r = 0; r < R; r++) {
    const c = net[r];
    if (c < 0) continue;
    const o = s.holder[r];
    const limit = packLimit(LIMIT.network, c);
    for (const [k, scale, j] of [[KIND.food, foodScale(g, s, r, o), 0], [KIND.energy, energyScale(g, s, r, o), 1]] as const) {
      const fair = (totStock[c * 2 + j] / totScale[c * 2 + j]) * scale;
      const rate = P.marketShare * (fair - s.amount[cell(r, k)]);
      if (Math.abs(rate) < 1e-9) continue;
      rx.begin(LAW.market, r, rate, limit);
      rx.term(cell(r, k), 1);
    }
  }
  // Imports: each nation buys what it does not make, plus enough to rebuild its stocks, and the
  // cargo lands at its ports along whichever sea lanes are open.
  const stockFood = new Float64Array(O), stockEnergy = new Float64Array(O), laneOpenSum = new Float64Array(O), laneCount = new Float64Array(O);
  for (let r = 0; r < g.regions.length; r++) {
    const o = s.holder[r];
    if (o < 0 || g.regions[r].kind !== 'land') continue;
    stockFood[o] += s.amount[cell(r, KIND.food)];
    stockEnergy[o] += s.amount[cell(r, KIND.energy)];
  }
  for (const lane of g.lanes) {
    if (lane.purpose !== 'import') continue;
    const o = s.holder[lane.to];
    if (o < 0) continue;
    laneOpenSum[o] += report.laneOpen[lane.id];
    laneCount[o]++;
  }
  for (const lane of g.lanes) {
    if (lane.purpose !== 'import') continue;
    const o = s.holder[lane.to];
    if (o < 0 || g.owners[o].depth !== 'deep' || laneCount[o] === 0) continue;
    if (setting(s, o, SETTING.tradeOpen) <= 0) continue;
    const open = report.laneOpen[lane.id];
    const wanted = (k: Kind) => {
      const need = k === KIND.food ? g.needFood[o] : g.needEnergy[o];
      const home = k === KIND.food ? g.homeFood[o] : g.homeEnergy[o];
      const stock = k === KIND.food ? stockFood[o] : stockEnergy[o];
      const target = need * (k === KIND.food ? g.foodTargetDays[o] : g.energyTargetDays[o]);
      return Math.max(0, need - home + (target - stock) / P.restockDays);
    };
    const normal = (k: Kind) => Math.max(0, (k === KIND.food ? g.needFood[o] - g.homeFood[o] : g.needEnergy[o] - g.homeEnergy[o])) / laneCount[o];
    for (const k of [KIND.food, KIND.energy] as const) {
      const perLane = laneOpenSum[o] > 0 ? wanted(k) / laneOpenSum[o] : 0;
      const rate = open * Math.min(perLane, normal(k) * P.laneHeadroom);
      if (rate <= 0) continue;
      const limit = open < 0.999 ? packLimit(LIMIT.lane, lane.id) : packLimit(LIMIT.stock, o);
      rx.begin(LAW.import, lane.to, rate, limit);
      rx.term(cell(lane.to, k), 1);
      report.imports[o * 2 + (k === KIND.food ? 0 : 1)] += rate;
    }
  }
}

/**
 * Label each land region with its supply network: the regions of the same nation it can reach over
 * its own land and over coastal lanes that are mostly open. The label is the network's lowest region id.
 */
function supplyNetworks(g: Geography, s: State, report: DayReport, net: Int32Array) {
  const R = g.regions.length;
  const parent = new Int32Array(R);
  for (let r = 0; r < R; r++) parent[r] = r;
  const find = (x: number): number => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const join = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra < rb) parent[rb] = ra; else if (rb < ra) parent[ra] = rb;
  };
  const supplied = (r: number) => g.regions[r].kind === 'land' && s.holder[r] >= 0 && s.amount[cell(r, KIND.people)] > 0;
  for (const l of g.links) {
    if (l.kind === 'land' && supplied(l.a) && supplied(l.b) && s.holder[l.a] === s.holder[l.b]) join(l.a, l.b);
  }
  for (const lane of g.lanes) {
    if (lane.purpose === 'coastal' && report.laneOpen[lane.id] >= 0.5 && supplied(lane.from) && supplied(lane.to) &&
      s.holder[lane.from] === s.holder[lane.to]) join(lane.from, lane.to);
  }
  for (let r = 0; r < R; r++) net[r] = supplied(r) ? find(r) : -1;
}

// ---------------------------------------------------------------- movement

/**
 * A move intent carries committed forces along its path one region at a time. It advances at
 * march speed through friendly land, sail speed at sea, and slowly while the next region is held
 * by an enemy whose forces are still there.
 */
function moveLaws(g: Geography, s: State, P: Params, intents: Intent[], rx: Reactions) {
  const O = g.owners.length;
  for (const it of intents) {
    if (it.status !== 'moving' || it.at >= it.path.length - 1) continue;
    const here = it.path[it.at], next = it.path[it.at + 1];
    const atSea = g.regions[next].kind === 'sea' || g.regions[here].kind === 'sea';
    let left = 0;
    for (let f = 0; f < FORCE_KINDS; f++) left += Math.min(it.carry[f], s.amount[forceCell(g, here, it.owner, f as 0 | 1 | 2)]);
    if (left <= 0) {
      it.status = 'impossible';
      it.reason = 'its forces were beaten back or lost';
      continue;
    }
    const enemyThere = enemyStrength(g, s, P, next, it.owner) > 0;
    const enemyHere = enemyStrength(g, s, P, here, it.owner) > 0;
    if (enemyHere) continue; // pinned: fight where it stands first
    const flying = it.carry[FORCE.troops] <= 0 && it.carry[FORCE.ships] <= 0;
    const speed = flying ? P.flyKmPerDay : atSea ? P.sailKmPerDay : enemyThere ? P.contestedKmPerDay : P.marchKmPerDay;
    it.progressKm += speed;
    const link = linkBetween(g, here, next);
    const km = link >= 0 ? g.links[link].km : 100;
    if (it.progressKm < km) continue;
    it.progressKm = 0;
    // The group moves what it carries, less any losses where it stands. Troops cross water only
    // as far as the ships moving with them can lift.
    const present = (f: number) => Math.min(it.carry[f], s.amount[forceCell(g, here, it.owner, f as 0 | 1 | 2)]);
    let liftShare = 1;
    if (g.regions[next].kind === 'sea' && present(FORCE.troops) > 0) {
      liftShare = Math.min(1, (present(FORCE.ships) * P.liftPerShip) / present(FORCE.troops));
    }
    // Ships stay at sea: on a landing they stop in the last sea zone and the group goes on without them.
    const ashore = g.regions[next].kind !== 'sea';
    rx.begin(LAW.move, next, 1, packLimit(LIMIT.order, it.id));
    let moved = 0;
    for (let f = 0; f < FORCE_KINDS; f++) {
      const amount = f === FORCE.ships && ashore ? 0 : present(f) * (f === FORCE.troops ? liftShare : 1);
      it.carry[f] = amount;
      if (amount <= 0) continue;
      moved += amount;
      rx.term(forceCell(g, here, it.owner, f as 0 | 1 | 2), -amount);
      rx.term(forceCell(g, next, it.owner, f as 0 | 1 | 2), amount);
    }
    // Readiness travels with the force: merge by weight at arrival.
    const rFrom = here * O + it.owner, rTo = next * O + it.owner;
    const wTo = forceTotal(g, s, next, it.owner);
    if (moved + wTo > 0) s.readiness[rTo] = (s.readiness[rFrom] * moved + s.readiness[rTo] * wTo) / (moved + wTo);
    it.at++;
    if (moved <= 0) {
      it.status = 'impossible';
      it.reason = 'nothing left to move';
      continue;
    }
    if (it.at >= it.path.length - 1) it.status = 'arrived';
  }
}

export function linkBetween(g: Geography, a: number, b: number): number {
  for (let k = g.adjStart[a]; k < g.adjStart[a + 1]; k++) {
    const id = g.adjLink[k];
    const l = g.links[id];
    if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) return id;
  }
  return -1;
}

function forceTotal(g: Geography, s: State, r: number, o: number) {
  const c = forceCell(g, r, o, 0);
  return s.amount[c] + s.amount[c + 1] + s.amount[c + 2];
}

function strengthOf(g: Geography, s: State, P: Params, r: number, o: number): number {
  const c = forceCell(g, r, o, 0);
  const raw = s.amount[c] + P.shipWeight * s.amount[c + 1] + P.planeWeight * s.amount[c + 2];
  return raw * g.quality[o] * s.readiness[r * g.owners.length + o];
}

function enemyStrength(g: Geography, s: State, P: Params, r: number, o: number): number {
  const O = g.owners.length;
  let e = 0;
  for (let b = 0; b < O; b++) if (b !== o && atWar(s, O, o, b)) e += strengthOf(g, s, P, r, b);
  return e;
}

// ---------------------------------------------------------------- contest

/**
 * Where forces of owners at war stand in the same region, each side loses a share of the other
 * side's strength per day, spread over its forces in proportion. Defenders of their own land fight
 * at a bonus. Sides are grouped by alliance with the region's holder.
 */
function battleLaws(g: Geography, s: State, P: Params, report: DayReport, rx: Reactions) {
  const O = g.owners.length;
  const str = new Float64Array(O);
  for (let r = 0; r < g.regions.length; r++) {
    let present = 0;
    for (let o = 0; o < O; o++) {
      str[o] = strengthOf(g, s, P, r, o);
      if (str[o] > 0) present++;
    }
    if (present < 2) continue;
    let fighting = false;
    for (let a = 0; a < O && !fighting; a++) for (let b = a + 1; b < O; b++) if (str[a] > 0 && str[b] > 0 && atWar(s, O, a, b)) { fighting = true; break; }
    if (!fighting) continue;
    const holder = s.holder[r];
    if (holder >= 0) for (let o = 0; o < O; o++) if (str[o] > 0 && friendly(s, O, o, holder)) str[o] *= P.defenderBonus;
    const sides: number[] = [];
    let losses = 0;
    for (let o = 0; o < O; o++) {
      if (str[o] <= 0) continue;
      let hostile = 0, worstEnemy = -1, worstStr = 0;
      for (let b = 0; b < O; b++) if (b !== o && str[b] > 0 && atWar(s, O, o, b)) {
        hostile += str[b];
        if (str[b] > worstStr) { worstStr = str[b]; worstEnemy = b; }
      }
      if (hostile <= 0) continue;
      sides.push(o);
      const total = forceTotal(g, s, r, o);
      // A side that is badly outmatched does not fight to the last man: it falls back, and with
      // nowhere to go it surrenders.
      if (str[o] < P.breakRatio * hostile) {
        const to = fallBack(g, s, r, o);
        rx.begin(LAW.battle, r, 1, packLimit(LIMIT.enemy, worstEnemy));
        for (let f = 0; f < FORCE_KINDS; f++) {
          const c = forceCell(g, r, o, f as 0 | 1 | 2);
          if (s.amount[c] <= 0) continue;
          rx.term(c, -s.amount[c]);
          if (to >= 0) rx.term(forceCell(g, to, o, f as 0 | 1 | 2), s.amount[c]);
        }
        if (to < 0) losses += total;
        continue;
      }
      const loss = Math.min(total, P.attrition * hostile);
      losses += loss;
      rx.begin(LAW.battle, r, loss, packLimit(LIMIT.enemy, worstEnemy));
      for (let f = 0; f < FORCE_KINDS; f++) {
        const c = forceCell(g, r, o, f as 0 | 1 | 2);
        if (s.amount[c] > 0) rx.term(c, -s.amount[c] / total);
      }
    }
    report.battles.push({ region: r, sides, losses });
  }
}

/**
 * Air wings strike a target from their base each day. Damage falls on enemy forces there, or on
 * the region's output capacity and energy stocks where none stand. Enemy planes in and next to
 * the target defend, and each side loses a share of the smaller air force.
 */
function strikeLaws(g: Geography, s: State, P: Params, intents: Intent[], report: DayReport, rx: Reactions) {
  const O = g.owners.length;
  for (const it of intents) {
    if (it.verb !== 'strike' || it.status !== 'striking') continue;
    const base = it.path[0], target = it.path[1], o = it.owner;
    const planes = Math.min(it.carry[FORCE.planes], s.amount[forceCell(g, base, o, FORCE.planes)]);
    if (planes <= 0) { it.status = 'impossible'; it.reason = 'no planes left at the base'; continue; }
    if (distanceKm(g, base, target) > P.airRangeKm) { it.status = 'impossible'; it.reason = 'the target is out of range'; continue; }
    const holder = s.holder[target];
    const enemyLand = holder >= 0 && atWar(s, O, o, holder);
    const enemies = enemyForcesAt(g, s, target, o);
    if (!enemyLand && enemies <= 0) { it.status = 'impossible'; it.reason = 'nothing hostile left there'; continue; }
    const sortie = planes * g.quality[o] * s.readiness[base * O + o];
    let defence = 0;
    const defendFrom = (r: number, w: number) => {
      for (let b = 0; b < O; b++) if (atWar(s, O, o, b)) defence += w * s.amount[forceCell(g, r, b, FORCE.planes)] * g.quality[b];
    };
    defendFrom(target, 1);
    for (let k = g.adjStart[target]; k < g.adjStart[target + 1]; k++) {
      const l = g.links[g.adjLink[k]];
      defendFrom(l.a === target ? l.b : l.a, 0.5);
    }
    const why = packLimit(LIMIT.order, it.id);
    const damage = P.strikePower * sortie * (sortie / (sortie + defence));
    if (enemies > 0) {
      rx.begin(LAW.strike, target, damage, why);
      for (let b = 0; b < O; b++) {
        if (!atWar(s, O, o, b)) continue;
        for (let f = 0; f < FORCE_KINDS; f++) {
          const c = forceCell(g, target, b, f as 0 | 1 | 2);
          if (s.amount[c] > 0) rx.term(c, -s.amount[c] / enemies);
        }
      }
    } else {
      const exposed = s.amount[cell(target, KIND.capacity)] - P.strikeFloor * g.regions[target].output0;
      const lost = exposed > 0 ? Math.min(1, (damage * P.strikeCapacityUsd) / exposed) : 0;
      if (lost > 0) {
        rx.begin(LAW.strike, target, lost, why);
        rx.term(cell(target, KIND.capacity), -exposed);
        rx.term(cell(target, KIND.energy), -s.amount[cell(target, KIND.energy)]);
      }
    }
    if (defence > 0) {
      const loss = P.airDefence * Math.min(sortie, defence);
      rx.begin(LAW.strike, base, loss, packLimit(LIMIT.enemy, holder));
      rx.term(forceCell(g, base, o, FORCE.planes), -1);
    }
    report.strikes.push({ from: base, to: target, owner: o, damage });
  }
}

function enemyForcesAt(g: Geography, s: State, r: number, o: number): number {
  const O = g.owners.length;
  let e = 0;
  for (let b = 0; b < O; b++) if (atWar(s, O, o, b)) e += forceTotal(g, s, r, b);
  return e;
}

function distanceKm(g: Geography, a: number, b: number): number {
  const ra = g.regions[a], rb = g.regions[b];
  return Math.hypot((ra.lon - rb.lon) * Math.cos((((ra.lat + rb.lat) / 2) * Math.PI) / 180), ra.lat - rb.lat) * 111;
}

/** Where a beaten side retreats: the neighbouring region held by it or an ally with most of its own forces. */
function fallBack(g: Geography, s: State, r: number, o: number): number {
  const O = g.owners.length;
  let best = -1, bestForces = -1;
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.links[g.adjLink[k]];
    const v = l.a === r ? l.b : l.a;
    const h = s.holder[v];
    const safe = g.regions[v].kind === 'sea'
      ? s.amount[forceCell(g, v, o, FORCE.ships)] > 0 && enemyHeld(g, s, v, o) === 0
      : h >= 0 && friendly(s, O, o, h) && enemyHeld(g, s, v, o) === 0;
    if (!safe) continue;
    const mine = forceTotal(g, s, v, o);
    if (mine > bestForces) { bestForces = mine; best = v; }
  }
  return best;
}

/** Raw enemy forces standing in a region, without weights: any at all makes it unsafe to retreat into. */
function enemyHeld(g: Geography, s: State, r: number, o: number): number {
  const O = g.owners.length;
  let e = 0;
  for (let b = 0; b < O; b++) if (b !== o && atWar(s, O, o, b)) e += forceTotal(g, s, r, b);
  return e;
}

/**
 * A land region changes hands when the holder's side has almost nothing left there and an enemy
 * does. The new holder is the strongest enemy present; the cause is that enemy's move order.
 */
function captures(g: Geography, s: State, P: Params, intents: Intent[], report: DayReport) {
  const O = g.owners.length;
  for (const b of report.battles) {
    const r = b.region;
    if (g.regions[r].kind !== 'land') continue;
    const holder = s.holder[r];
    let defend = 0, bestEnemy = -1, bestStr = 0;
    for (let o = 0; o < O; o++) {
      const st = strengthOf(g, s, P, r, o);
      if (st <= 0) continue;
      if (holder >= 0 && friendly(s, O, o, holder)) defend += st;
      else if (holder < 0 || atWar(s, O, o, holder)) if (st > bestStr) { bestStr = st; bestEnemy = o; }
    }
    if (bestEnemy >= 0 && defend < P.captureRatio * bestStr) {
      const order = intents.find((it) => it.owner === bestEnemy && it.path.includes(r))?.id ?? -1;
      s.holder[r] = bestEnemy;
      report.captures.push({ region: r, from: holder, to: bestEnemy, order });
    }
  }
  // An empty enemy region is taken by walking in.
  for (const it of intents) {
    if (it.at < 0 || it.at >= it.path.length) continue;
    const r = it.path[it.at];
    const holder = s.holder[r];
    if (g.regions[r].kind !== 'land' || holder < 0 || holder === it.owner || !atWar(s, O, it.owner, holder)) continue;
    if (forceTotal(g, s, r, it.owner) <= 0) continue;
    let defenders = 0;
    for (let o = 0; o < O; o++) if (friendly(s, O, o, holder)) defenders += forceTotal(g, s, r, o);
    if (defenders <= 0) {
      s.holder[r] = it.owner;
      report.captures.push({ region: r, from: holder, to: it.owner, order: it.id });
    }
  }
}

function readinessDrift(g: Geography, s: State, P: Params) {
  const O = g.owners.length;
  for (let r = 0; r < g.regions.length; r++) {
    const supplied = g.regions[r].kind === 'land' ? Math.min(1, s.amount[cell(r, KIND.energy)] > 0 ? 1 : 0.5) : 0.9;
    for (let o = 0; o < O; o++) {
      const i = r * O + o;
      s.readiness[i] += (Math.min(0.9, 0.9 * supplied) - s.readiness[i]) / P.readinessTauDays;
    }
  }
}

// ---------------------------------------------------------------- ration and apply

/** Shared inputs are split in proportion: each reaction runs at the smallest share it gets of any input. */
function ration(g: Geography, s: State, sc: StepScratch) {
  const { rx, demand, ratio } = sc;
  for (let i = 0; i < rx.n; i++) {
    const rate = rx.rate[i];
    for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
      const d = rate * rx.termCoef[t];
      if (d < 0) demand[rx.termCell[t]] -= d;
    }
  }
  for (let i = 0; i < rx.n; i++) {
    let scale = 1, bind = -1;
    const rate = rx.rate[i];
    for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
      const c = rx.termCell[t];
      if (rate * rx.termCoef[t] >= 0 || mayGoNegative(g, c)) continue;
      const dm = demand[c];
      const avail = Math.max(0, s.amount[c]);
      const r = dm > avail ? avail / dm : 1;
      ratio[c] = r;
      if (r < scale) { scale = r; bind = c; }
    }
    if (scale < 1) {
      rx.rate[i] = rate * scale;
      if (bind >= 0 && scale < 0.999) rx.limit[i] = packLimit(LIMIT.input, bind);
    }
  }
}

/** The one write path: every change to an amount goes through here and leaves its cause. */
function apply(g: Geography, s: State, sc: StepScratch, causes: Causes) {
  const { rx, demand, ratio, causeMag } = sc;
  const day = s.day;
  for (let i = 0; i < rx.n; i++) {
    const rate = rx.rate[i];
    if (rate === 0) continue;
    for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
      const c = rx.termCell[t];
      const d = rate * rx.termCoef[t];
      s.amount[c] += d;
      const mag = d < 0 ? -d : d;
      if (mag > causeMag[c]) {
        causeMag[c] = mag;
        causes.law[c] = rx.law[i];
        causes.site[c] = rx.site[i];
        causes.limit[c] = rx.limit[i];
        causes.delta[c] = d;
        causes.day[c] = day;
      }
    }
  }
  for (let i = 0; i < rx.n; i++) {
    for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
      const c = rx.termCell[t];
      demand[c] = 0;
      ratio[c] = 1;
      causeMag[c] = 0;
      if (s.amount[c] < 0 && !mayGoNegative(g, c)) s.amount[c] = 0;
    }
  }
}

/** Read back what each region achieved today, for tomorrow's mood, deaths and the report. */
function readCompletion(sc: StepScratch, report: DayReport) {
  const rx = sc.rx;
  for (let i = 0; i < rx.n; i++) {
    const law = rx.law[i], r = rx.site[i];
    const met = rx.want[i] > 0 ? rx.rate[i] / rx.want[i] : 1;
    if (law === LAW.produce) {
      report.output[r] = rx.rate[i];
      report.energyMet[r] = Math.min(report.energyMet[r], met);
    } else if (law === LAW.homes) {
      report.energyMet[r] = Math.min(report.energyMet[r], met);
    } else if (law === LAW.eat) {
      report.foodMet[r] = met;
    }
  }
}
