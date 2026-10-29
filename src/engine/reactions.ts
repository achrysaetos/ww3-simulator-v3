import { KIND, KINDS, type Geography, type State } from './world';
import type { StepScratch } from './step';

/** Why a reaction ran at the rate it did: its single binding constraint. */
export const LIMIT = {
  none: 0,
  capacity: 1, // index: region whose capacity bound
  input: 2, // index: cell that ran short (rationed)
  labour: 3, // index: region that lost people
  exports: 4, // index: owner whose export lanes are cut
  protest: 5, // index: region whose people protest and strike against their government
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
  budget: 16, // index: owner whose military budget is above its peacetime level
  training: 17, // index: owner that cannot raise forces any faster
  tax: 18, // index: owner taxing above its snapshot rate
  debt: 19, // index: owner in debt
  reserves: 20, // index: owner calling up its reservists as fast as it can
  army: 21, // index: owner whose forces draw their food and fuel here
  arms: 22, // index: owner whose arms works are making all they can
  site: 23, // index: site whose damage binds
  crews: 24, // index: owner repairing a site as fast as its crews can
  world: 25, // index: good the rest of the world cannot supply any faster
  price: 26, // index: region * GOODS + good whose price rose most
  polls: 27, // index: a belief cell drifting back toward where polls put it at the start
  rally: 28, // index: owner whose people rallied when it went to war
  casualties: 29, // index: owner counting its casualties since its war began
  lost: 30, // index: owner with some of its people under enemy rule
  won: 31, // index: owner holding enemy land
  struck: 32, // index: region whose capacity is wrecked
  opinion: 33, // index: the cell of another belief that moved this one
  draft: 34, // index: owner whose people do not answer the call-up because few back the war
  idle: 35, // index: region producing less than its people could
  weather: 36, // index: order id whose landing or sea lift the season's seas cut
  invest: 37, // index: owner whose savings build new capacity
  build: 38, // index: region * BUILDS + build kind under construction
  ban: 39, // index: owner * GOODS + good that bans by other nations keep it from buying
  relief: 40, // index: owner paying households relief
  crackdown: 41, // index: owner breaking up protests by force
  presence: 42, // index: owner whose forces in another nation's waters were met there
  quarantine: 43, // index: lane id whose energy cargo a quarantine turns back
  threat: 44, // index: owner threatening nuclear use against this nation or one it backs
  evacuated: 45, // index: region whose holder ordered its people out
} as const;
export type LimitKind = (typeof LIMIT)[keyof typeof LIMIT];
export const packLimit = (kind: LimitKind, index: number) => {
  if (index < 0 || index >= 0x1000000) throw new RangeError(`limit index ${index} out of range`);
  return kind * 0x1000000 + index;
};
export const unpackLimit = (l: number) => ({ kind: Math.floor(l / 0x1000000) as LimitKind, index: l % 0x1000000 });

export const LAW = {
  produce: 0, farm: 1, mine: 2, eat: 3, spend: 4,
  market: 5, use: 6, import: 7,
  people: 8, invest: 9, opinion: 10,
  move: 11, battle: 12, strike: 13,
  resistance: 14, flight: 15, rebuild: 16, build: 17, interest: 18, callUp: 19, supply: 20, equip: 21, repair: 22,
  refine: 23, burn: 24, fab: 25, export: 26, world: 27, otherTrade: 28, arms: 29, fire: 30, desertion: 31, construct: 32, regroup: 33, air: 34, presence: 35, requisition: 36, raise: 37,
} as const;
export type Law = (typeof LAW)[keyof typeof LAW];
export const LAW_NAMES = ['production', 'farming', 'oil, gas and coal extraction', 'eating', 'government spending',
  'supply network', 'use by industry and homes', 'imports', 'births, deaths and growing older', 'investment', 'public opinion',
  'movement', 'battle', 'air strikes', 'resistance', 'people fleeing', 'rebuilding',
  'raising forces', 'interest on debt', 'calling up reservists', 'army supply', 'making equipment', 'repairs',
  'refining', 'power plants', 'chip making', 'exports', 'the rest of the world', 'other trade', 'making munitions', 'firing munitions', 'desertion', 'construction', 'regrouping', 'air fighting', 'meeting foreign forces in its waters', 'requisitioning civilian ships', 'raising a battalion'] as const;

/** Cells that may go negative are the money cells below this: a treasury below zero is debt. */
const seatCells = (g: Geography) => g.regions.length * KINDS + g.owners.length * KINDS;

/** Daily reaction buffer, reused across days. */
export class Reactions {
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
  /** Per cell from `askedFrom` on: what today's reactions so far ask of it at the rates their laws set, before rationing. */
  readonly asked: Float64Array;
  private readonly askedCells: number[] = [];

  constructor(cells: number, readonly askedFrom: number) {
    this.asked = new Float64Array(cells);
  }

  reset() {
    this.n = 0;
    this.nTerms = 0;
    for (const c of this.askedCells) this.asked[c] = 0;
    this.askedCells.length = 0;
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
    const d = cellId >= this.askedFrom ? this.rate[this.n - 1] * coef : 0;
    if (d < 0) {
      if (this.asked[cellId] === 0) this.askedCells.push(cellId);
      this.asked[cellId] -= d;
    }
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

/** What is left of a cell (from `askedFrom` on) once today's reactions so far have taken what they ask. */
export const unasked = (amount: Float64Array, rx: Reactions, c: number) => Math.max(0, amount[c] - rx.asked[c]);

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

/** Shared inputs are split in proportion: each reaction runs at the smallest share it gets of any input. */
export function ration(g: Geography, s: State, sc: StepScratch) {
  const { rx, demand, ratio } = sc;
  const n = rx.n, rates = rx.rate, start = rx.termStart, cells = rx.termCell, coefs = rx.termCoef, amount = s.amount, seats = seatCells(g);
  for (let i = 0; i < n; i++) {
    const rate = rates[i];
    for (let t = start[i], end = start[i + 1]; t < end; t++) {
      const d = rate * coefs[t];
      if (d < 0) demand[cells[t]] -= d;
    }
  }
  for (let i = 0; i < n; i++) {
    let scale = 1, bind = -1;
    const rate = rates[i];
    for (let t = start[i], end = start[i + 1]; t < end; t++) {
      const c = cells[t];
      if (rate * coefs[t] >= 0 || (c < seats && c % KINDS === KIND.money)) continue;
      const dm = demand[c];
      const avail = Math.max(0, amount[c]);
      const r = dm > avail ? avail / dm : 1;
      ratio[c] = r;
      if (r < scale) { scale = r; bind = c; }
    }
    if (scale < 1) {
      rates[i] = rate * scale;
      if (bind >= 0 && scale < 0.999) rx.limit[i] = packLimit(LIMIT.input, bind);
    }
  }
}

/** The one write path: every change to an amount goes through here and leaves its cause. */
export function apply(g: Geography, s: State, sc: StepScratch, causes: Causes) {
  const { rx, demand, ratio, causeMag } = sc;
  const day = s.day;
  const n = rx.n, rates = rx.rate, start = rx.termStart, cells = rx.termCell, coefs = rx.termCoef, amount = s.amount, seats = seatCells(g);
  for (let i = 0; i < n; i++) {
    const rate = rates[i];
    if (rate === 0) continue;
    for (let t = start[i], end = start[i + 1]; t < end; t++) {
      const c = cells[t];
      const d = rate * coefs[t];
      amount[c] += d;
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
  for (let t = start[0], end = n > 0 ? start[n] : 0; t < end; t++) {
    const c = cells[t];
    demand[c] = 0;
    ratio[c] = 1;
    causeMag[c] = 0;
    if (amount[c] < 0 && !(c < seats && c % KINDS === KIND.money)) amount[c] = 0;
  }
}
