// The design's eight acceptance criteria, each as scenarios played through the player's orders on
// the real world data. Every band states a plain claim and the value measured. A criterion the
// engine cannot express yet says NOT BUILT and what is missing, rather than passing on a proxy.
//
//   npx tsx tools/accept.ts [scenario name | criterion number]
//
// The harness steps the world itself (the same decide, issue and step calls as sim.advance) so it
// can read each day's reactions: a ledger of what every law moved. The 'harness-fidelity' band
// checks that this gives the same world, bit for bit, as sim.advance.

import { createSim, type Sim } from '../src/engine/sim';
import type { DayReport } from '../src/engine/report';
import type { Act } from '../src/engine/orders';
import { declareWar, issue } from '../src/engine/orders';
import { decide } from '../src/engine/habits';
import { createScratch, step, type StepScratch } from '../src/engine/step';
import { LAW, LAW_NAMES, LIMIT, unpackLimit } from '../src/engine/reactions';
import { why, whyOutput } from '../src/engine/why';
import type { Params } from '../src/engine/rules';
import { SITE_KINDS, kmToPoint, slotOf } from '../src/engine/sites';
import { throughput } from '../src/engine/laws/contest';
import { BUILD_DEFS } from '../src/engine/build';
import { distanceKm } from '../src/engine/laws/shared';
import {
  COHORTS, COMMIT, EQUIP, FORCE, FORCE_KINDS, GOOD, GOODS, KIND, KINDS, KIND_NAMES, MUNITION, MUNITIONS, SETTING, SETTINGS, STANCE, cell, cellCount, cloneState, equipBase, equipCell, fingerprint, forceBase, forceCell, gdp0, goodKind, munitionKind, peopleIn,
  seatHolder, seedOf, siteCell, type Belief, type EquipKind, type Geography, type World,
} from '../src/engine/world';
import { EQUIP_LIST, KIT } from '../src/engine/kit';
import { POLLS, national } from '../src/engine/beliefs';
import { STRIKE_SEEN_DAYS, believed, believedForces, lastLook, sight } from '../src/engine/knowledge';
import { raw, sites } from './data';
import { SCENARIOS as SHOCKS } from './scenario';
import { BOYCOTT, bans } from '../src/engine/statecraft';

const LAWS = LAW_NAMES.length;
const ENERGY = [GOOD.crude, GOOD.fuel, GOOD.gas, GOOD.coal];
const isCohort = (k: number) => (COHORTS as readonly number[]).includes(k);

// ---------------------------------------------------------------------------------------------
// Reading the world. Every check reads state through these, so when people get age groups, forces
// get equipment and land gets ruggedness, the switch happens here and nowhere else.

const read = {
  /** People living in the nation's home land, wherever its borders now run. */
  civilians(w: World, o: number): number {
    let p = 0;
    for (const r of w.geo.regions) if (r.kind === 'land' && w.geo.homeOwner[r.id] === o) p += peopleIn(w.state, r.id);
    return p;
  },
  /** Everyone in the nation's uniform, all services, anywhere on the map. */
  forces(w: World, o: number): number {
    let t = 0;
    for (const r of w.geo.regions) for (let f = 0; f < FORCE_KINDS; f++) t += w.state.amount[forceCell(w.geo, r.id, o, f as 0 | 1 | 2)];
    return t;
  },
  force(w: World, r: number, o: number, f: number): number {
    return w.state.amount[forceCell(w.geo, r, o, f as 0 | 1 | 2)];
  },
  /** Workers the economy can use: working-age civilians in the nation's home land. */
  labour(w: World, o: number): number {
    let p = 0;
    for (const r of w.geo.regions) if (r.kind === 'land' && w.geo.homeOwner[r.id] === o) p += w.state.amount[cell(r.id, KIND.working)];
    return p;
  },
  /**
   * The demographic account each cell belongs to: a nation's civilians (people in its home regions)
   * and its forces. Returns the owner, or -1 for cells outside every account.
   */
  personAccount(g: Geography): (c: number) => number {
    const fb = forceBase(g), eb = equipBase(g), O = g.owners.length, R = g.regions.length;
    return (c) => {
      if (c >= eb) return -1;
      if (c >= fb) return Math.floor((c - fb) / FORCE_KINDS) % O;
      const h = Math.floor(c / KINDS);
      return h < R && isCohort(c % KINDS) && g.regions[h].kind === 'land' ? g.homeOwner[h] : -1;
    };
  },
  /** An account over force cells: 0 for owner a's forces, 1 for owner b's, -1 otherwise; only in `region` when given. */
  sides(g: Geography, a: number, b: number, region = -1): (c: number) => number {
    const fb = forceBase(g), eb = equipBase(g), O = g.owners.length;
    return (c) => {
      if (c < fb || c >= eb) return -1;
      const ro = Math.floor((c - fb) / FORCE_KINDS), o = ro % O;
      if (region >= 0 && Math.floor(ro / O) !== region) return -1;
      return o === a ? 0 : o === b ? 1 : -1;
    };
  },
  output(w: World, rep: DayReport, o: number): number {
    let x = 0;
    for (const r of w.geo.regions) if (w.geo.homeOwner[r.id] === o) x += rep.output[r.id];
    return x;
  },
  /** Share of the people in the nation's home regions it still holds who back its government. */
  backing(w: World, o: number): number {
    let p = 0, m = 0;
    for (const r of w.geo.regions) {
      if (r.kind !== 'land' || w.geo.homeOwner[r.id] !== o || w.state.holder[r.id] !== o) continue;
      p += peopleIn(w.state, r.id);
      m += w.state.amount[cell(r.id, KIND.backing)];
    }
    return p ? m / p : 0;
  },
  /** Share of a nation's people, over the home land it holds, holding a belief. */
  share(w: World, o: number, b: Belief): number { return national(w.geo, w.state, o, b); },
  money(w: World, o: number): number { return w.state.amount[cell(seatHolder(w.geo, o), KIND.money)]; },
  capacity(w: World, r: number): number { return w.state.amount[cell(r, KIND.capacity)]; },
  people(w: World, r: number): number { return peopleIn(w.state, r); },
  /** Equipment of one kind in a formation. */
  equipment(w: World, r: number, o: number, kind: EquipKind): number { return w.state.amount[equipCell(w.geo, r, o, kind)]; },
  /** Value of all of a nation's equipment, at its cost new. */
  kitValue(w: World, o: number): number {
    let v = 0;
    for (const r of w.geo.regions) for (const e of EQUIP_LIST) v += w.state.amount[equipCell(w.geo, r.id, o, e)] * KIT[e].cost.value;
    return v;
  },
  /** How rugged a region's ground is, 0 flat to 1 high mountains. */
  ruggedness(g: Geography, r: number): number { return g.regions[r].rugged; },
};

// ---------------------------------------------------------------------------------------------
// A game under way, stepped day by day with a ledger of every law's flows.

interface Audit {
  days: number;
  nonFinite: number;
  negative: number;
  /** Largest daily change not explained by any reaction (the clamp at zero), as a share of the stock, per kind; index KINDS is forces. */
  readonly leak: Float64Array;
  /** Largest daily net of the supply network's flows of any good, as a share of what it moved. */
  marketNet: number;
  /** Largest daily net of trade with the world market in any good or in money, as a share of what it moved. */
  tradeNet: number;
  /** Largest daily net of movement on forces, in persons. */
  moveNet: number;
  /** Largest daily net gain of forces through battle, in persons. */
  battleGain: number;
}

class Run {
  readonly sim: Sim;
  readonly sc: StepScratch;
  readonly reports: DayReport[] = [];
  readonly notes: string[] = [];
  readonly audit: Audit = { days: 0, nonFinite: 0, negative: 0, leak: new Float64Array(KINDS + 1), marketNet: 0, tradeNet: 0, moveNet: 0, battleGain: 0 };
  private readonly before: Float64Array;
  private readonly predicted: Float64Array;
  private nextId = 1_000_000;

  constructor(player: string | null, private readonly habits = true, params: Partial<Params> = {}) {
    this.sim = createSim(raw, sites, { habits: false, params });
    this.sim.player = player ? this.o(player) : -1;
    this.sc = createScratch(this.g, cellCount(this.g));
    this.before = new Float64Array(cellCount(this.g));
    this.predicted = new Float64Array(cellCount(this.g));
  }
  get w() { return this.sim.world; }
  get g() { return this.sim.world.geo; }
  get s() { return this.sim.world.state; }
  get P() { return this.sim.params; }
  get day() { return this.s.day; }
  get me() { return this.sim.player; }
  get rep() { return this.sc.report; }
  o(iso: string) {
    const o = this.g.owners.findIndex((x) => x.iso === iso);
    if (o < 0) throw new Error(`no nation ${iso}`);
    return o;
  }
  r(name: string) {
    const r = this.g.regions.find((x) => x.name === name);
    if (!r) throw new Error(`no region ${name}`);
    return r.id;
  }
  name(r: number) { return this.g.regions[r].name; }
  order(act: Act, owner = this.me) {
    const res = this.sim.order({ owner, origin: 'will', act });
    if (!res.ok) this.notes.push(`day ${this.day}: ${this.g.owners[owner].iso} ${JSON.stringify(act)} refused: ${res.reason}`);
    return res;
  }
  /** Regions the owner holds with a force of this kind within reach of a place, nearest first. */
  bases(owner: number, f: number, near: number, maxKm = Infinity) {
    return this.g.regions
      .filter((r) => this.s.holder[r.id] === owner && read.force(this.w, r.id, owner, f) > 0 && distanceKm(this.g, r.id, near) <= maxKm)
      .map((r) => r.id).sort((a, b) => distanceKm(this.g, a, near) - distanceKm(this.g, b, near));
  }
  /** One day, as sim.advance runs it, then the audit of what the day's reactions did. */
  dayOnce(): DayReport {
    const w = this.w, intents = this.sim.intents;
    this.before.set(this.s.amount);
    if (this.habits) for (const order of decide(w, intents, this.sc.report, this.P, this.me)) issue(w, this.P, intents, order, () => this.nextId++);
    const rep = step(w, intents, this.P, this.sim.causes, this.sc, this.me);
    for (let i = intents.length - 1; i >= 0; i--) {
      const it = intents[i];
      if (it.status !== 'moving' && it.status !== 'striking' && this.s.day - it.issuedDay > 30) intents.splice(i, 1);
    }
    this.reports.push(rep);
    this.check();
    return rep;
  }
  step(days: number, each?: (run: Run) => void) {
    for (let d = 0; d < days; d++) {
      this.dayOnce();
      each?.(this);
    }
  }
  /** Today's flows into each account, by law: out[account * LAWS + law]. */
  flows(account: (c: number) => number, n: number): Float64Array {
    const rx = this.sc.rx, out = new Float64Array(n * LAWS);
    for (let i = 0; i < rx.n; i++) {
      const rate = rx.rate[i];
      if (rate === 0) continue;
      for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
        const a = account(rx.termCell[t]);
        if (a >= 0) out[a * LAWS + rx.law[i]] += rate * rx.termCoef[t];
      }
    }
    return out;
  }
  /** Today's actual change in each account. */
  change(account: (c: number) => number, n: number): Float64Array {
    const out = new Float64Array(n), a = this.s.amount;
    for (let c = 0; c < a.length; c++) {
      const k = account(c);
      if (k >= 0) out[k] += a[c] - this.before[c];
    }
    return out;
  }
  /** The amount of a cell at the start of today. */
  was(c: number) { return this.before[c]; }

  private check() {
    const a = this.s.amount, g = this.g, rx = this.sc.rx, A = this.audit, fb = forceBase(g);
    const moneyCells = new Set(g.owners.map((_, o) => cell(seatHolder(g, o), KIND.money)));
    this.predicted.fill(0);
    const market = new Float64Array(KINDS), marketAbs = new Float64Array(KINDS), trade = new Float64Array(KINDS), tradeAbs = new Float64Array(KINDS);
    let move = 0, battle = 0;
    for (let i = 0; i < rx.n; i++) {
      const rate = rx.rate[i], law = rx.law[i];
      for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
        const c = rx.termCell[t], d = rate * rx.termCoef[t];
        this.predicted[c] += d;
        if (law === LAW.market) { market[c % KINDS] += d; marketAbs[c % KINDS] += Math.abs(d); }
        if (law === LAW.import || law === LAW.export || law === LAW.otherTrade) { trade[c % KINDS] += d; tradeAbs[c % KINDS] += Math.abs(d); }
        if (law === LAW.move && c >= fb) move += d;
        if (law === LAW.battle && c >= fb) battle += d;
      }
    }
    const leak = new Float64Array(KINDS + 1), stock = new Float64Array(KINDS + 1);
    for (let c = 0; c < a.length; c++) {
      const x = a[c];
      if (!Number.isFinite(x)) A.nonFinite++;
      else if (x < -1e-6 && !moneyCells.has(c)) A.negative++;
      const k = c >= fb ? KINDS : c % KINDS;
      leak[k] += Math.abs(x - this.before[c] - this.predicted[c]);
      stock[k] += Math.abs(x);
    }
    for (let k = 0; k <= KINDS; k++) A.leak[k] = Math.max(A.leak[k], stock[k] > 0 ? leak[k] / stock[k] : 0);
    for (let k = 0; k < KINDS; k++) {
      A.marketNet = Math.max(A.marketNet, marketAbs[k] > 0 ? Math.abs(market[k]) / marketAbs[k] : 0);
      A.tradeNet = Math.max(A.tradeNet, tradeAbs[k] > 0 ? Math.abs(trade[k]) / tradeAbs[k] : 0);
    }
    A.moveNet = Math.max(A.moveNet, Math.abs(move));
    A.battleGain = Math.max(A.battleGain, battle);
    A.days++;
  }
}

// ---------------------------------------------------------------------------------------------
// The untouched world, the yardstick for what an action changed. Snapshots every 30 days.

interface Frame { readonly w: World; readonly rep: DayReport }
const untouchedFrames = new Map<number, Frame>();
let untouchedRun: Run | null = null;
function untouched(day: number): Frame {
  if (day % 30 !== 0) throw new Error('untouched frames are kept every 30 days');
  const have = untouchedFrames.get(day);
  if (have) return have;
  if (!untouchedRun || untouchedRun.day > day) untouchedRun = new Run(null);
  const run = untouchedRun;
  while (run.day < day) {
    run.dayOnce();
    if (run.day % 30 === 0) untouchedFrames.set(run.day, { w: { geo: run.g, state: cloneState(run.s) }, rep: run.rep });
  }
  return untouchedFrames.get(day)!;
}

// ---------------------------------------------------------------------------------------------
// Bands and scenarios.

export type Verdict = 'ok' | 'FAIL' | 'NOT BUILT';
export interface Band { readonly claim: string; readonly verdict: Verdict; readonly got: string }
export interface Outcome { readonly bands: Band[]; readonly facts: string[] }
export interface Scenario { readonly criterion: number; readonly plan: string; play(): Outcome }

const band = (claim: string, pass: boolean, got: string | number): Band => ({ claim, verdict: pass ? 'ok' : 'FAIL', got: String(got) });
const notBuilt = (claim: string, missing: string): Band => ({ claim, verdict: 'NOT BUILT', got: missing });
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const k = (x: number) => (Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(2)}M` : Math.abs(x) >= 1e3 ? `${(x / 1e3).toFixed(1)}k` : x.toFixed(1));
const once = <T>(f: () => T): (() => T) => { let v: T | undefined; return () => (v ??= f()); };
const deep = (g: Geography) => g.owners.filter((o) => o.depth === 'deep').map((o) => o.id);

const CRITERIA: Record<number, string> = {
  1: 'Population continuity',
  2: 'Physical-economic linkage',
  3: 'Meaningful military equipment',
  4: 'Genuine decisions',
  5: 'Persistent damage',
  6: 'Counterfactual behaviour',
  7: 'Autonomous continuation',
  8: 'Explainability and validation',
};

/** Laws that may change a nation's civilians plus forces: births and deaths, and people crossing its borders. */
const DEMOGRAPHIC = new Set<number>([LAW.people, LAW.battle, LAW.strike, LAW.flight, LAW.move, LAW.uprising]);
/** Persons a day an account may be off by through rounding alone. */
const TOLERANCE = 1;

/**
 * Follows each watched nation's civilians plus forces day by day and records every change no birth,
 * death or border crossing explains, with the law that made it.
 */
function populationLedger(run: Run, owners: readonly number[]) {
  const O = run.g.owners.length, account = read.personAccount(run.g);
  const total = new Float64Array(O * LAWS);
  let worst = 0, worstWhat = 'nothing', worstDay = -1, unexplainedSum = 0;
  const watch = () => {
    const f = run.flows(account, O), d = run.change(account, O);
    for (let i = 0; i < f.length; i++) total[i] += f[i];
    for (const o of owners) {
      let explained = 0, blame = 'rounding', most = 0;
      for (let l = 0; l < LAWS; l++) {
        const x = f[o * LAWS + l];
        if (DEMOGRAPHIC.has(l)) explained += x;
        else if (Math.abs(x) > most) { most = Math.abs(x); blame = LAW_NAMES[l]; }
      }
      const off = d[o] - explained;
      if (Math.abs(off) > TOLERANCE) unexplainedSum += off;
      if (Math.abs(off) > Math.abs(worst)) { worst = off; worstWhat = `${run.g.owners[o].iso}, ${blame}`; worstDay = run.day; }
    }
  };
  const summary = (o: number) => {
    const by = (l: number) => total[o * LAWS + l];
    const extra = [...Array(LAWS).keys()].filter((l) => !DEMOGRAPHIC.has(l) && Math.abs(by(l)) >= 1).map((l) => `${LAW_NAMES[l]} ${k(by(l))}`);
    return `${run.g.owners[o].iso}: births-deaths ${k(by(LAW.people))}, battle ${k(by(LAW.battle))}, strikes ${k(by(LAW.strike))}, fled ${k(by(LAW.flight))}, moved/given ${k(by(LAW.move))}${extra.length ? `; outside the ledger: ${extra.join(', ')}` : ''}`;
  };
  const verdict = (claim: string) =>
    band(claim, Math.abs(worst) <= TOLERANCE, Math.abs(worst) <= TOLERANCE ? 'every day explained' : `worst day ${worstDay}: ${k(worst)} persons from ${worstWhat}; ${k(unexplainedSum)} over the run`);
  return { watch, summary, verdict };
}

// Memoised runs shared by several criteria.

/** Taiwan sets its military budget to 20x for 180 days, then to zero for 180 more. */
const callUpRun = once(() => {
  const run = new Run('TWN'), me = run.me;
  const ledger = populationLedger(run, [me]);
  const budget = run.s.setting[me * SETTINGS + SETTING.militaryBudget];
  const at0 = { forces: read.forces(run.w, me), civ: read.civilians(run.w, me) };
  run.order({ verb: 'change', setting: SETTING.militaryBudget, value: 20 * budget });
  let labourLimited = 0;
  run.step(180, () => {
    ledger.watch();
    if (run.day === 180) for (let i = 0; i < run.sc.rx.n; i++) {
      const rx = run.sc.rx;
      if (rx.law[i] === LAW.produce && run.s.holder[rx.site[i]] === me && unpackLimit(rx.limit[i]).kind === LIMIT.labour) labourLimited++;
    }
  });
  const at180 = { forces: read.forces(run.w, me), civ: read.civilians(run.w, me), labour: read.labour(run.w, me), output: read.output(run.w, run.rep, me) };
  run.order({ verb: 'change', setting: SETTING.militaryBudget, value: 0 });
  run.step(180, () => ledger.watch());
  const at360 = { forces: read.forces(run.w, me), civ: read.civilians(run.w, me) };
  return { run, ledger, at0, at180, at360, labourLimited };
});

/**
 * North Korea takes Suwon with 60k troops from Kaesong and strikes Seoul from every air base in
 * range; on day 60 both sides make peace, and the world runs on to day 240.
 */
const koreanWar = once(() => {
  const run = new Run('PRK'), prk = run.me, kor = run.o('KOR');
  const kaesong = run.r('Kaesong'), suwon = run.r('Suwon'), seoul = run.r('Seoul');
  const ledger = populationLedger(run, deep(run.g));
  const fb = forceBase(run.g);
  const prkForces = read.sides(run.g, prk, -1);
  const korCivilians = (c: number) => (c < fb && isCohort(c % KINDS) && run.g.homeOwner[Math.floor(c / KINDS)] === kor ? 0 : -1);
  const prkAfter = new Float64Array(LAWS);
  let fledFromSuwon = 0, korDeaths = 0, prkLost = 0;
  run.order({ verb: 'take', from: kaesong, to: suwon, share: 60_000 / read.force(run.w, kaesong, prk, FORCE.troops), arm: 'army' });
  for (const b of run.bases(prk, FORCE.planes, seoul, 400)) run.order({ verb: 'strike', from: b, to: seoul });
  run.step(60, () => {
    ledger.watch();
    const civ = run.flows(korCivilians, 1), mil = run.flows(prkForces, 1);
    korDeaths -= civ[LAW.strike] + civ[LAW.battle];
    prkLost -= mil[LAW.strike] + mil[LAW.battle];
    fledFromSuwon -= run.flows((c) => (Math.floor(c / KINDS) === suwon && isCohort(c % KINDS) ? 0 : -1), 1)[LAW.flight];
  });
  const at60 = { suwonPeople: read.people(run.w, suwon) };
  run.order({ verb: 'peace', with: kor }, prk);
  const peace = run.order({ verb: 'peace', with: prk }, kor);
  run.step(180, () => {
    ledger.watch();
    const f = run.flows(prkForces, 1);
    for (let l = 0; l < LAWS; l++) prkAfter[l] += f[l];
  });
  return { run, ledger, prk, kor, suwon, seoul, at60, peace, prkAfter, prkLost, fledFromSuwon, korDeaths };
});

/** China strikes Taichung from every air base in range for 60 days; both sides make peace, and the world runs on to day 240. */
const bombing = once(() => {
  const run = new Run('CHN'), chn = run.me, twn = run.o('TWN'), target = run.r('Taichung');
  const capSet = new Set(run.g.regions.filter((r) => run.g.homeOwner[r.id] === twn && r.kind === 'land').map((r) => cell(r.id, KIND.capacity)));
  const treasury = cell(seatHolder(run.g, twn), KIND.money);
  const capAfter = new Float64Array(LAWS), moneyAfter = new Float64Array(LAWS);
  const coal = cell(target, goodKind(GOOD.coal));
  let rebuildCoal = 0, rebuildHands = 0;
  for (const b of run.bases(chn, FORCE.planes, target, run.P.airRangeKm)) run.order({ verb: 'strike', from: b, to: target });
  run.step(60);
  const cap60 = read.capacity(run.w, target);
  run.order({ verb: 'peace', with: twn }, chn);
  const peace = run.order({ verb: 'peace', with: chn }, twn);
  let cap150 = 0;
  run.step(180, () => {
    const fc = run.flows((c) => (capSet.has(c) ? 0 : -1), 1), fm = run.flows((c) => (c === treasury ? 0 : -1), 1);
    for (let l = 0; l < LAWS; l++) { capAfter[l] += fc[l]; moneyAfter[l] += fm[l]; }
    rebuildCoal -= run.flows((c) => (c === coal ? 0 : -1), 1)[LAW.rebuild];
    rebuildHands = Math.max(rebuildHands, run.rep.builders[target]);
    if (run.day === 150) cap150 = read.capacity(run.w, target);
  });
  return { run, twn, target, cap60, cap150, peace, capAfter, moneyAfter, rebuildCoal, rebuildHands };
});

/**
 * Taiwan, on no habits, orders a factory at Taipei and a port in a coastal region that has none; a
 * twin world builds nothing. The factory is read against the twin, the port against itself.
 */
const buildRun = once(() => {
  const run = new Run('TWN', false), twin = new Run('TWN', false), g = run.g, s = run.s;
  const factory = run.r('Taipei');
  const port = g.regions.find((r) => r.kind === 'land' && r.ports === 0 && s.holder[r.id] === run.me && slotOf(g, r.id, 'port') >= 0)!.id;
  const coast = g.links.findIndex((l) => l.kind === 'coast' && (l.a === port || l.b === port));
  const lands = () => throughput(g, s, run.P, coast);
  const lands0 = lands();
  const refused = [run.order({ verb: 'build', at: factory, what: 'factory' }), run.order({ verb: 'build', at: port, what: 'port' })].flatMap((x) => (x.ok ? [] : [x.reason])).join('; ');
  const coal = cell(factory, goodKind(GOOD.coal)), cap = cell(factory, KIND.capacity), days = BUILD_DEFS.factory.days.value;
  let coalUsed = 0, hands = 0, gapBefore = 0, factoryDone = -1, portDone = -1, landsBefore = 0;
  const finished = (r: number) => run.rep.builds.some((b) => b.region === r && b.done);
  for (let d = 0; d < days + 10; d++) {
    run.dayOnce();
    twin.dayOnce();
    coalUsed -= run.flows((c) => (c === coal ? 0 : -1), 1)[LAW.construct];
    hands = Math.max(hands, run.rep.builders[factory]);
    if (factoryDone < 0 && finished(factory)) factoryDone = run.day;
    if (run.day === Math.round(days) - 10) gapBefore = s.amount[cap] - twin.s.amount[cap];
  }
  const gapAfter = s.amount[cap] - twin.s.amount[cap];
  run.step(BUILD_DEFS.port.days.value + 10 - run.day, () => {
    if (run.day === Math.round(BUILD_DEFS.port.days.value) - 7) landsBefore = lands();
    if (portDone < 0 && finished(port)) portDone = run.day;
  });
  return { run, twin, factory, port, coalUsed, hands, gapBefore, gapAfter, factoryDone, portDone, lands0, landsBefore, landsAfter: lands(), refused };
});

/**
 * China strikes Taiwan's largest power plant, Taizhong Taichung, from every air base in range for 30
 * days; both sides make peace and the world runs to day 240. No nation acts on its habits. A twin game
 * plays the same orders in a world where output needs no electricity, the counterfactual for the grid.
 */
const plantRun = once(() => {
  const play = (params: Partial<Params>) => {
    const run = new Run('CHN', false, params), twn = run.o('TWN');
    const plant = run.g.sites.find((x) => x.name === 'Taizhong Taichung')!;
    for (const b of run.bases(run.me, FORCE.planes, plant.region)) {
      if (kmToPoint(run.g, b, plant.lon, plant.lat) <= run.P.airRangeKm) run.order({ verb: 'strike', from: b, to: plant.region, site: plant.id });
    }
    return { run, twn, plant };
  };
  const game = play({}), twin = play({ powerDependence: 0 });
  const { run, twn, plant } = game, c = siteCell(run.g, plant.id), treasury = cell(seatHolder(run.g, twn), KIND.money);
  const taipei = run.r('Taipei');
  run.step(30);
  twin.run.step(30);
  const at30 = {
    condition: run.s.amount[c],
    output: read.output(run.w, run.rep, twn) / read.output(twin.run.w, twin.run.rep, twn),
    taipei: run.rep.output[taipei] / twin.run.rep.output[taipei],
    why: whyOutput(run.w, run.P, run.sim.causes, run.rep, run.sim.intents, taipei).map((x) => x.text).join(' '),
  };
  run.order({ verb: 'peace', with: twn }, run.me);
  const peace = run.order({ verb: 'peace', with: run.me }, twn);
  const siteAfter = new Float64Array(LAWS);
  let repairPaid = 0, at90 = 0, whole = -1;
  run.step(210, () => {
    const f = run.flows((x) => (x === c ? 0 : -1), 1);
    for (let l = 0; l < LAWS; l++) siteAfter[l] += f[l];
    repairPaid -= run.flows((x) => (x === treasury ? 0 : -1), 1)[LAW.repair];
    if (run.day === 90) at90 = run.s.amount[c];
    if (whole < 0 && run.s.amount[c] >= 1) whole = run.day;
  });
  return { run, plant, at30, at90, whole, peace, siteAfter, repairPaid };
});

/** A sea zone on exactly one of the nation's import lanes and none of its coastal ones, nearest its ports. */
function laneZone(run: Run, o: number) {
  const g = run.g, mine = g.lanes.filter((l) => run.s.holder[l.to] === o);
  const count = new Map<number, number>(), coastal = new Set<number>();
  for (const l of mine) for (const z of l.via) l.purpose === 'import' ? count.set(z, (count.get(z) ?? 0) + 1) : coastal.add(z);
  const port = mine.find((l) => l.purpose === 'import')!.to;
  const zones = [...count].filter(([z, n]) => n === 1 && !coastal.has(z)).map(([z]) => z).sort((a, b) => distanceKm(g, a, port) - distanceKm(g, b, port));
  const onAny = new Set(mine.flatMap((l) => l.via));
  return { zone: zones[0], onAny };
}

/** One day of 20k Chinese troops attacking 20k Taiwanese at full readiness in a region, with the kit given to each. */
function duel(region: string, attackKit: [EquipKind, number][], defendKit: [EquipKind, number][]) {
  const run = new Run(null, false), g = run.g, s = run.s, O = g.owners.length, chn = run.o('CHN'), twn = run.o('TWN'), r = run.r(region);
  declareWar(s, O, chn, twn);
  for (let o = 0; o < O; o++) {
    for (let f = 0; f < FORCE_KINDS; f++) s.amount[forceCell(g, r, o, f as 0 | 1 | 2)] = 0;
    for (const e of EQUIP_LIST) s.amount[equipCell(g, r, o, e)] = 0;
  }
  s.holder[r] = twn;
  s.amount[forceCell(g, r, chn, FORCE.troops)] = s.amount[forceCell(g, r, twn, FORCE.troops)] = 20_000;
  s.readiness[r * O + chn] = s.readiness[r * O + twn] = 1;
  for (const [e, n] of attackKit) s.amount[equipCell(g, r, chn, e)] = n;
  for (const [e, n] of defendKit) s.amount[equipCell(g, r, twn, e)] = n;
  const kit0 = attackKit.reduce((a, [, n]) => a + n, 0);
  run.step(1);
  const kitLeft = attackKit.reduce((a, [e]) => a + read.equipment(run.w, r, chn, e), 0);
  return {
    attackerLost: 20_000 - read.force(run.w, r, chn, FORCE.troops), defenderLost: 20_000 - read.force(run.w, r, twn, FORCE.troops),
    kitLost: kit0 > 0 ? 1 - kitLeft / kit0 : 0,
  };
}

/** War with no fighting: the war is declared as setup, with no order sent that could fight it. */
function declareWarFromAfar(run: Run, attacker: number, target: number) {
  declareWar(run.s, run.g.owners.length, attacker, run.s.holder[target]);
}

export const SCENARIOS: Record<string, Scenario> = {
  // 1. Population continuity ------------------------------------------------------------------
  'ledger-peace': {
    criterion: 1,
    plan: 'Nobody gives an order for a year; every deep nation\'s civilians plus forces are reconciled day by day',
    play() {
      const run = new Run(null), owners = deep(run.g);
      const ledger = populationLedger(run, owners);
      run.step(365, () => ledger.watch());
      return {
        facts: owners.map(ledger.summary),
        bands: [ledger.verdict('In peace, each nation\'s civilians plus forces change only by births, deaths and people crossing its borders')],
      };
    },
  },
  'ledger-war': {
    criterion: 1,
    plan: 'North Korea attacks Suwon and strikes Seoul for 60 days, makes peace, and the world runs to day 240; every deep nation is reconciled day by day',
    play() {
      const { run, ledger } = koreanWar();
      return {
        facts: deep(run.g).map(ledger.summary),
        bands: [
          ledger.verdict('In a war, each nation\'s civilians plus forces change only by births, deaths and people crossing its borders'),
          notBuilt('Casualties divide into dead and wounded, and the wounded return to the civilian account', 'every battle loss is a death; there is no wounded or injured account'),
        ],
      };
    },
  },
  'call-up': {
    criterion: 1,
    plan: 'Taiwan sets its military budget to 20 times normal for 180 days, then to zero for 180 days',
    play() {
      const { run, ledger, at0, at180, at360 } = callUpRun(), me = run.me;
      const base = untouched(180).w;
      const raised = at180.forces - read.forces(base, me);
      const civDrop = read.civilians(base, me) - at180.civ;
      const labourDrop = read.labour(base, me) - at180.labour;
      const stoodDown = at180.forces - at360.forces, civBack = at360.civ - at180.civ;
      const bands = [
        ledger.verdict('Raising forces moves people from civilians into uniform: the nation\'s civilians plus forces stay reconciled'),
        band('A call-up takes its recruits out of the civilians: civilians fall by at least 90% of the forces raised (against an untouched world)', civDrop >= 0.9 * raised, `forces +${k(raised)}, civilians -${k(civDrop)}`),
        band('A call-up reduces the labour available to the economy by at least 90% of the forces raised', labourDrop >= 0.9 * raised, `labour -${k(labourDrop)} for +${k(raised)} forces`),
      ];
      bands.push(stoodDown < 0.01 * at180.forces
        ? notBuilt('Standing forces down returns them to civilian life', `cutting the budget to zero for 180 days changed forces by ${k(-stoodDown)}: there is no demobilisation`)
        : band('Standing forces down returns them to civilian life: civilians gain at least 90% of those released', civBack >= 0.9 * stoodDown, `forces -${k(stoodDown)}, civilians +${k(civBack)}`));
      return {
        facts: [`forces ${k(at0.forces)} -> ${k(at180.forces)} (day 180) -> ${k(at360.forces)} (day 360); civilians ${k(at0.civ)} -> ${k(at180.civ)} -> ${k(at360.civ)}`, ledger.summary(me)],
        bands,
      };
    },
  },

  // 2. Physical-economic linkage --------------------------------------------------------------
  'energy-blockade': {
    criterion: 2,
    plan: 'China blockades Taiwan from Quanzhou, Shanghai and Guangzhou and waits 180 days; no nation acts on its habits, so the blockade holds',
    play() {
      const run = new Run('CHN', false), twn = run.o('TWN'), G = GOODS;
      for (const p of ['Quanzhou', 'Shanghai', 'Guangzhou']) run.order({ verb: 'blockade', from: run.r(p), coast: run.r('Kaohsiung') });
      const land = run.g.regions.filter((r) => r.kind === 'land' && run.s.holder[r.id] === twn).map((r) => r.id);
      const stock = (k: number) => land.reduce((a, r) => a + run.s.amount[cell(r, goodKind(k))], 0);
      const days = (k: number) => stock(k) / land.reduce((a, r) => a + run.rep.need[r * G + k], 0);
      const oil = () => (stock(GOOD.crude) + stock(GOOD.fuel)) / (stock0.crude + stock0.fuel);
      const stock0 = { crude: stock(GOOD.crude), fuel: stock(GOOD.fuel) }, capacity0 = land.reduce((a, r) => a + read.capacity(run.w, r), 0);
      const limitNames = Object.fromEntries(Object.entries(LIMIT).map(([name, v]) => [v, name]));
      let gasOut = -1, firstShort = -1, mostShort = 0, worstEnergy = 1, worstFood = 1, oil60 = 1, limits = '', out10 = 0, out30 = 0, chain30 = '';
      run.step(180, () => {
        const rx = run.sc.rx, tally = new Map<string, number>();
        let short = 0;
        for (let i = 0; i < rx.n; i++) {
          if (rx.law[i] !== LAW.produce || run.s.holder[rx.site[i]] !== twn) continue;
          const lim = unpackLimit(rx.limit[i]);
          const k = lim.index % KINDS - KIND.food;
          const goodShort = lim.kind === LIMIT.input && k >= 0 && k < G;
          if (goodShort) short++;
          const name = goodShort ? KIND_NAMES[goodKind(k)] : limitNames[lim.kind];
          tally.set(name, (tally.get(name) ?? 0) + 1);
        }
        if (short && firstShort < 0) firstShort = run.day;
        mostShort = Math.max(mostShort, short);
        if (gasOut < 0 && days(GOOD.gas) < 1) gasOut = run.day;
        if (run.day === 60) oil60 = oil();
        if (run.day === 10) out10 = read.output(run.w, run.rep, twn);
        if (run.day === 30) {
          out30 = read.output(run.w, run.rep, twn);
          chain30 = whyOutput(run.w, run.sim.params, run.sim.causes, run.rep, run.sim.intents, run.r('Taipei')).map((x) => x.text).join(' ');
        }
        limits = [...tally].map(([n, c]) => `${n} ${c}`).join(', ');
        for (const r of land) { worstEnergy = Math.min(worstEnergy, run.rep.energyMet[r]); worstFood = Math.min(worstFood, run.rep.foodMet[r]); }
      });
      const out = read.output(run.w, run.rep, twn) / read.output(untouched(180).w, untouched(180).rep, twn);
      const capacity = (w: World) => land.reduce((a, r) => a + read.capacity(w, r), 0), grown = (capacity(run.w) - capacity0) / (capacity(untouched(180).w) - capacity0);
      return {
        facts: [
          `over the 180 days Taiwan's capacity changed by ${pct(grown)} of what it grew in an untouched world${grown < 0 ? ': it shrank, wear outrunning what idle plants invest' : ''}`,
          `Taiwan's gas below a day of use from day ${gasOut}; oil (crude and fuel) at ${pct(oil60)} of day 0 on day 60 (sourced reserves: LNG about 11 days, oil about 120); worst energy need met ${pct(worstEnergy)}, worst food need met ${pct(worstFood)}`,
          `output ${pct(out)} of untouched on day 180; what limits each region's production on day 180: ${limits}`,
          `Taipei's output on day 30: ${chain30}`,
        ],
        bands: [
          band('Gas runs out in about two weeks: below a day of use first between day 10 and day 21', gasOut >= 10 && gasOut <= 21, gasOut < 0 ? 'never' : `day ${gasOut}`),
          band('Oil lasts far longer than gas: crude and fuel still above a third of day 0 on day 60', oil60 > 1 / 3, pct(oil60)),
          band('Without gas the grid fails: some region gets below 95% of the energy it needs', worstEnergy < 0.95, pct(worstEnergy)),
          band('Output falls as the gas goes: lower on day 30 than on day 10', out30 < out10, `${pct(out10 / read.output(untouched(30).w, untouched(30).rep, twn))} -> ${pct(out30 / read.output(untouched(30).w, untouched(30).rep, twn))} of untouched`),
          band('The shortage itself holds production back, and the output why-chain says so: on day 30 Taipei\'s chain names its unfuelled gas plants and the blockaded lane', /gas-fired plants/.test(chain30) && /denied/.test(chain30), firstShort < 0 ? 'no region bound by a good; see the chain above' : `bound by a good from day ${firstShort}, at most ${mostShort} of ${land.length} regions`),
          band('Output falls with the blockade: below 95% of an untouched world', out < 0.95, pct(out)),
          band('Investment follows output: capacity grows less under blockade than in an untouched world', grown < 1, pct(grown)),
        ],
      };
    },
  },
  'blockade-year': {
    criterion: 2,
    plan: 'Twin worlds with every nation on its habits: China blockades Taiwan for a year (the blockade-taiwan shock), against a twin where nobody acts; first-year output summed day by day',
    play() {
      const shock = new Run('CHN'), twin = new Run('CHN'), g = shock.g, twn = shock.o('TWN'), chn = shock.o('CHN'), G = GOODS;
      SHOCKS['blockade-taiwan'].setup(shock.sim);
      const land = g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === twn).map((r) => r.id);
      const home = g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === chn);
      const days = (k: number) => land.reduce((a, r) => a + shock.s.amount[cell(r, goodKind(k))], 0) / land.reduce((a, r) => a + shock.rep.need[r * G + k], 0);
      const jpn = shock.o('JPN'), kor = shock.o('KOR');
      const sum = { twn: [0, 0], chn: [0, 0], jpn: [0, 0], kor: [0, 0] };
      let stock = { gas: 0, coal: 0, oil: 0 }, chipsMet = 1, chipPrice = 1;
      for (let d = 1; d <= 365; d++) {
        shock.dayOnce();
        twin.dayOnce();
        if (d === 1) stock = { gas: days(GOOD.gas), coal: days(GOOD.coal), oil: days(GOOD.crude) + days(GOOD.fuel) };
        sum.twn[0] += read.output(shock.w, shock.rep, twn); sum.twn[1] += read.output(twin.w, twin.rep, twn);
        sum.chn[0] += read.output(shock.w, shock.rep, chn); sum.chn[1] += read.output(twin.w, twin.rep, chn);
        sum.jpn[0] += read.output(shock.w, shock.rep, jpn); sum.jpn[1] += read.output(twin.w, twin.rep, jpn);
        sum.kor[0] += read.output(shock.w, shock.rep, kor); sum.kor[1] += read.output(twin.w, twin.rep, kor);
        if (d % 30 === 0) chipsMet = Math.min(chipsMet, home.reduce((a, r) => a + shock.rep.met[r.id * G + GOOD.chips] * r.output0, 0) / home.reduce((a, r) => a + r.output0, 0));
        chipPrice = Math.max(chipPrice, shock.rep.worldPrice[GOOD.chips] / g.goods.price0[GOOD.chips]);
      }
      const twnLoss = 1 - sum.twn[0] / sum.twn[1], chnLoss = 1 - sum.chn[0] / sum.chn[1];
      const BLOOMBERG = 'Bloomberg Economics, Jan 2024 (as reported by Stars and Stripes, 2024-01-11): first year of a yearlong blockade';
      return {
        facts: [
          `Taiwan's stocks on day 1 in days of use: gas ${stock.gas.toFixed(1)}, coal ${stock.coal.toFixed(1)}, crude and fuel ${stock.oil.toFixed(1)} (sourced, Taiwan MOEA: LNG about 11, coal about 40, oil about 146)`,
          `first-year output against the twin: Taiwan ${pct(-twnLoss)}, China ${pct(-chnLoss)} (${BLOOMBERG}: Taiwan -12.2%, China -8.9%)`,
          `China's chip need met at worst ${pct(chipsMet)}; world chip price at most x${chipPrice.toFixed(2)}`,
          `first-year output against the twin, unanchored: Japan ${pct(sum.jpn[0] / sum.jpn[1] - 1)}, South Korea ${pct(sum.kor[0] / sum.kor[1] - 1)} (${BLOOMBERG}: US -3.3%, world -5%)`,
        ],
        bands: [
          band('Taiwan\'s energy stocks match its reserves at the start: gas 8 to 16 days, coal 30 to 50, oil 90 to 160 (Taiwan MOEA: 11, 40, 146)', stock.gas > 8 && stock.gas < 16 && stock.coal > 30 && stock.coal < 50 && stock.oil > 90 && stock.oil < 160, `${stock.gas.toFixed(1)}, ${stock.coal.toFixed(1)}, ${stock.oil.toFixed(1)}`),
          twnLoss > 0.06 && twnLoss < 0.25
            ? band(`A year of blockade costs Taiwan 6 to 25% of its first-year output (${BLOOMBERG}: 12.2%)`, true, pct(twnLoss))
            : notBuilt(`A year of blockade costs Taiwan 6 to 25% of its first-year output (${BLOOMBERG}: 12.2%)`, `${pct(twnLoss)}: lost exports cost a third of output from day 3; once gas (day 17) and coal (day 50) run out and, near day 200, crude, imports land 1 to 3% of each good, so the grid and each good cost near their whole dependence (goods.ts shortageLoss); Bloomberg's figure does not model energy cut off`),
          chnLoss > 0.06 && chnLoss < 0.12
            ? band(`A year of blockading Taiwan costs China 6 to 12% of its first-year output (${BLOOMBERG}: 8.9%, mostly from losing Taiwan's chips)`, true, pct(chnLoss))
            : notBuilt(`A year of blockading Taiwan costs China 6 to 12% of its first-year output (${BLOOMBERG}: 8.9%, mostly from losing Taiwan's chips)`, `${pct(chnLoss)}: chips are one good on one world market, Taiwan's net sales are about a seventh of China's use, and the world market's and China's own two months of stock cover that gap past the year, so China never runs short of chips (need met at worst ${pct(chipsMet)}); it pays up to x${chipPrice.toFixed(2)} for them, and a chip's price does not reach output`),
          band('Blockading Taiwan makes chips dear for its buyers: the world chip price at least x1.5 within the year', chipPrice >= 1.5, `x${chipPrice.toFixed(2)}`),
        ],
      };
    },
  },
  munitions: {
    criterion: 2,
    plan: 'China strikes Taipei, New Taipei, Taichung and Kaohsiung every day from every southern air base for 60 days; Taiwan does nothing',
    play() {
      const run = new Run('CHN', false), chn = run.me, twn = run.o('TWN'), M = MUNITIONS, g = run.g, s = run.s;
      const bases = g.regions.filter((r) => s.holder[r.id] === chn && s.amount[forceCell(g, r.id, chn, FORCE.planes)] > 0 && r.lon > 110 && r.lat < 32);
      const targets = ['Taipei', 'New Taipei', 'Taichung', 'Kaohsiung'].map((n) => run.r(n));
      bases.forEach((b, i) => run.order({ verb: 'strike', from: b.id, to: targets[i % targets.length] }));
      const stock = (o: number, m: number) => s.amount[cell(seatHolder(g, o), munitionKind(m))];
      const missiles0 = stock(chn, MUNITION.missiles), interceptors0 = stock(twn, MUNITION.interceptors);
      // Both keep the reserve every nation starts with: a share of the snapshot stock they do not fire.
      const floor = (o: number, m: number) => s.setting[o * SETTINGS + SETTING.reserve] * g.goods.munitionStock0[o * M + m];
      let low = -1, dry = -1, early = 0, late = 0, least = Infinity;
      run.step(60, () => {
        least = Math.min(least, stock(chn, MUNITION.missiles) - floor(chn, MUNITION.missiles));
        if (low < 0 && stock(chn, MUNITION.missiles) < floor(chn, MUNITION.missiles) + 0.05 * missiles0) low = run.day;
        if (dry < 0 && stock(twn, MUNITION.interceptors) < floor(twn, MUNITION.interceptors) + 0.05 * interceptors0) dry = run.day;
        if (low < 0) early = Math.max(early, s.ammo[chn * M + MUNITION.missiles]);
        if (run.day > low + 3 && low > 0) late = s.ammo[chn * M + MUNITION.missiles];
      });
      return {
        facts: [
          `${bases.length} bases; China's missiles ${k(missiles0)} -> ${k(stock(chn, MUNITION.missiles))}, at its reserve of ${k(floor(chn, MUNITION.missiles))} from day ${low}; Taiwan's interceptors ${k(interceptors0)} -> ${k(stock(twn, MUNITION.interceptors))}, at its reserve from day ${dry}`,
          `China fired ${pct(late)} of the missiles it wanted once at its reserve (${pct(early)} before)`,
        ],
        bands: [
          band('Heavy strikes draw China\'s missiles down to the reserve it keeps in weeks, not days or years: within 5% of it between day 10 and day 60', low >= 10 && low <= 60, low < 0 ? 'never' : `day ${low}`),
          band('The reserve holds: China never fires the missiles it keeps back', least > -1, `${k(least)} above the reserve at the least`),
          band('At its reserve, China fires only what its works make: under a fifth of what its strikes want', low > 0 && late < 0.2, pct(late)),
          band('Taiwan\'s interceptors reach its reserve before China\'s missiles reach China\'s', dry > 0 && (low < 0 || dry < low), `day ${dry} vs day ${low}`),
        ],
      };
    },
  },
  'labour-shortage': {
    criterion: 2,
    plan: 'Taiwan sets its military budget to 20 times normal for 180 days (the call-up run)',
    play() {
      const { run, at180, labourLimited } = callUpRun();
      const out = at180.output / read.output(untouched(180).w, untouched(180).rep, run.me);
      return {
        facts: [`${labourLimited} regions' production limited by labour on day 180`],
        bands: [
          band('Taking workers into uniform costs output: 1 to 10% below an untouched world', out < 0.99 && out > 0.9, pct(out)),
          band('The binding limit on production is labour in at least one region', labourLimited > 0, labourLimited),
        ],
      };
    },
  },
  construction: {
    criterion: 2,
    plan: 'Taiwan orders a factory at Taipei and a port on a coast with none, and a twin world builds nothing; no nation acts on its habits. Rebuilding is read from the bombing run',
    play() {
      const { run, twin, factory, port, coalUsed, hands, gapBefore, gapAfter, factoryDone, portDone, lands0, landsBefore, landsAfter, refused } = buildRun();
      const { run: bombed, twn, moneyAfter, rebuildCoal, rebuildHands } = bombing();
      const unit = BUILD_DEFS.factory.costUsd.value / (365 * run.P.rebuildCostYears), paid = -moneyAfter[LAW.rebuild];
      const due = { factory: Math.round(BUILD_DEFS.factory.days.value), port: Math.round(BUILD_DEFS.port.days.value) };
      return {
        facts: [
          `factory at ${run.name(factory)} done on day ${factoryDone} (due ${due.factory}); ${k(coalUsed)} t of coal for its steel and cement, up to ${k(hands)} builders; capacity against the twin ${k(gapBefore)} before and ${k(gapAfter)} US$/day after, one factory being ${k(unit)}`,
          `port at ${run.name(port)} done on day ${portDone} (due ${due.port}); troops its coast lands a day ${k(lands0)} at the start, ${k(landsBefore)} the week before, ${k(landsAfter)} after`,
          `Taiwan spent ${k(paid)} US$ rebuilding over the 180 days after the bombing, with ${k(rebuildCoal)} t of coal and up to ${k(rebuildHands)} builders at ${bombed.name(bombed.r('Taichung'))}`,
          `twin capacity at ${run.name(factory)} ${k(read.capacity(twin.w, factory))}${refused ? `; refused: ${refused}` : ''}`,
        ],
        bands: [
          band('Building a factory takes steel and cement (as coal), and workers away from their jobs', coalUsed > 0 && hands > 0, `${k(coalUsed)} t, ${k(hands)} builders`),
          band('A factory adds no capacity while it is being built, then about one factory\'s worth when finished, on time within a month', gapBefore <= 0 && Math.abs(gapAfter - gapBefore - unit) < 0.1 * unit && Math.abs(factoryDone - due.factory) <= 30, `${k(gapAfter - gapBefore)} vs ${k(unit)} on day ${factoryDone}`),
          band('Building a port raises how many troops its coast lands a day, and only once it is finished', landsBefore === lands0 && landsAfter >= lands0 + 0.99 * run.P.portPerDay, `${k(lands0)} -> ${k(landsBefore)} -> ${k(landsAfter)}`),
          notBuilt('Building a road or railway raises how many troops and goods a land link carries', 'roads and railways cannot be built; land links keep the ones in the snapshot'),
          band('Rebuilding wrecked capacity draws on materials and workers, not only money', rebuildCoal > 0 && rebuildHands > 0, `${k(rebuildCoal)} t of coal, ${k(rebuildHands)} builders`),
          band(`Rebuilding wrecked capacity draws on the treasury (${bombed.g.owners[twn].iso})`, paid > 0, `${k(paid)} US$`),
        ],
      };
    },
  },

  'power-plant': {
    criterion: 2,
    plan: 'China strikes Taiwan\'s largest power plant (Taizhong Taichung, 5.5 GW) from every air base in range for 30 days; a twin game plays the same war where output needs no electricity',
    play() {
      const { plant, at30 } = plantRun();
      return {
        facts: [`plant condition on day 30 ${pct(at30.condition)}; Taiwan output ${pct(at30.output)} of the twin, Taipei ${pct(at30.taipei)}`, `Taipei output why: ${at30.why}`],
        bands: [
          band(`Bombing ${plant.name} cuts output across its supply network: Taiwan 5 to 20% below the same war with no grid`, at30.output < 0.95 && at30.output > 0.8, pct(at30.output)),
          band('Output falls where the plant serves, not only where it stands: Taipei, 130 km away, below 95% of the twin', at30.taipei < 0.95, pct(at30.taipei)),
          band('The why-chain for Taipei\'s output names the plant', at30.why.includes(plant.name), at30.why.includes(plant.name) ? 'named' : 'not named'),
        ],
      };
    },
  },

  // 3. Meaningful military equipment ----------------------------------------------------------
  equipment: {
    criterion: 3,
    plan: 'In Douliou (flat farmland), 20k Chinese troops attack 20k Taiwanese, once as an armoured division (300 tanks) and once on foot; South Korea at three times its budget for 60 days, with and without its arms works; China strikes Taichung for 10 days into Taiwan\'s real air defence and with it removed',
    play() {
      const tanks = duel('Douliou', [[EQUIP.armour, 300]], []), foot = duel('Douliou', [], []);
      const make = (wrecked: boolean) => {
        const run = new Run(null, false), kor = run.o('KOR');
        if (wrecked) for (const r of run.g.regions) if (run.s.holder[r.id] === kor) run.s.amount[cell(r.id, KIND.arms)] = 0;
        run.s.amount[cell(seatHolder(run.g, kor), KIND.reservists)] = 0;
        run.s.setting[kor * SETTINGS + SETTING.militaryBudget] *= 3;
        const v0 = read.kitValue(run.w, kor);
        run.step(60);
        return read.kitValue(run.w, kor) - v0;
      };
      const works = make(false), noWorks = make(true);
      const raid = (defended: boolean) => {
        const run = new Run(null, false), chn = run.o('CHN'), twn = run.o('TWN'), target = run.r('Taichung'), base = run.bases(chn, FORCE.planes, target, run.P.airRangeKm).sort((a, b) => read.force(run.w, b, chn, FORCE.planes) - read.force(run.w, a, chn, FORCE.planes))[0];
        if (!defended) for (const r of run.g.regions) run.s.amount[equipCell(run.g, r.id, twn, EQUIP.airDefence)] = 0;
        const cap0 = read.capacity(run.w, target), planes0 = read.force(run.w, base, chn, FORCE.planes);
        run.order({ verb: 'strike', from: base, to: target }, chn);
        run.step(10);
        return { capLost: 1 - read.capacity(run.w, target) / cap0, planesLost: planes0 - read.force(run.w, base, chn, FORCE.planes), sams: read.equipment(run.w, target, twn, EQUIP.airDefence) };
      };
      const open = raid(false), defended = raid(true);
      const killRatio = (x: typeof tanks) => x.defenderLost / Math.max(x.attackerLost, 1);
      return {
        facts: [
          `with 300 tanks: attacker lost ${k(tanks.attackerLost)}, defender ${k(tanks.defenderLost)}, ${pct(tanks.kitLost)} of the tanks lost; on foot: attacker lost ${k(foot.attackerLost)}, defender ${k(foot.defenderLost)}`,
          `South Korea at three times its budget for 60 days makes $${k(works)} of equipment with its arms works and $${k(noWorks)} with them wrecked`,
          `10 days of strikes on Taichung (${k(defended.sams)} air defence systems there): ${pct(defended.capLost)} of capacity and ${k(defended.planesLost)} planes lost; with no air defence ${pct(open.capLost)} and ${k(open.planesLost)}`,
        ],
        bands: [
          band('Two differently equipped formations of the same size fight differently, for reasons the equipment explains: tanks kill at least 30% more per loss, and are lost more slowly than the men around them',
            killRatio(tanks) > 1.3 * killRatio(foot) && tanks.kitLost < tanks.attackerLost / 20_000, `${killRatio(tanks).toFixed(2)} vs ${killRatio(foot).toFixed(2)} killed per loss`),
          band('Equipment is made in factories, and lost equipment can only be replaced from them: a war budget makes equipment, and nothing once the works are wrecked', works > 0 && noWorks === 0, `$${k(works)} vs $${k(noWorks)}`),
          band('Air defence changes how much an air strike costs the attacker: less damage done, and more planes lost for each point of capacity destroyed',
            defended.capLost < open.capLost && defended.planesLost / Math.max(defended.capLost, 1e-9) > 1.5 * open.planesLost / Math.max(open.capLost, 1e-9),
            `${k(defended.planesLost)} vs ${k(open.planesLost)} planes for ${pct(defended.capLost)} vs ${pct(open.capLost)} capacity`),
        ],
      };
    },
  },

  // 4. Genuine decisions ------------------------------------------------------------------------
  place: {
    criterion: 4,
    plan: 'The same 20k-on-20k Chinese attack, no kit on either side, in Chiayi (a dense city, rugged 0.10) and in Douliou (farmland, rugged 0.17)',
    play() {
      const g = new Run(null, false).g;
      const density = (name: string) => { const r = g.regions.find((x) => x.name === name)!; return Math.round(r.people0 / Math.max(r.areaKm2, 1)); };
      const city = duel('Chiayi', [], []), open = duel('Douliou', [], []);
      const edge = (x: typeof city) => x.attackerLost / Math.max(x.defenderLost, 1);
      return {
        facts: [`Chiayi (${density('Chiayi')} a km2): attacker lost ${edge(city).toFixed(2)} per defender; Douliou (${density('Douliou')} a km2): ${edge(open).toFixed(2)}`],
        bands: [band('Choosing where to fight matters: the same attack costs at least 20% more per defender in a dense city than in open farmland of no gentler ground', edge(city) > 1.2 * edge(open), `${edge(city).toFixed(2)} vs ${edge(open).toFixed(2)}`)],
      };
    },
  },
  timing: {
    criterion: 4,
    plan: 'North Korea sends everything at Kaesong (about 250k) at Suwon on day 0 in one game, and in another waits while South Korea spends 20 times its budget for 90 days',
    play() {
      const attack = (wait: number) => {
        const run = new Run('PRK'), prk = run.me, kor = run.o('KOR'), from = run.r('Kaesong'), to = run.r('Suwon');
        if (wait) {
          run.order({ verb: 'change', setting: SETTING.militaryBudget, value: 20 * run.s.setting[kor * SETTINGS + SETTING.militaryBudget] }, kor);
          run.step(wait);
        }
        const korTroops = read.forces(run.w, kor);
        run.order({ verb: 'take', from, to, share: 1, arm: 'army' });
        const byOwner = read.sides(run.g, prk, kor);
        let lostA = 0, lostD = 0, fell = -1;
        run.step(60, () => {
          const f = run.flows(byOwner, 2);
          lostA -= f[LAW.battle];
          lostD -= f[LAWS + LAW.battle];
          if (fell < 0 && run.s.holder[to] === prk) fell = run.day - wait;
        });
        return { exchange: lostA / Math.max(lostD, 1), lostA, fell, korTroops };
      };
      const early = attack(0), late = attack(90);
      const txt = (x: typeof early) => `${x.fell < 0 ? 'Suwon held' : `Suwon fell day ${x.fell}`}, attacker lost ${k(x.lostA)} in 60 days, ${x.exchange.toFixed(2)} per defender (KOR forces ${k(x.korTroops)})`;
      // Raw recruits die cheaply, so losses per defender can flatter the late attack; what the attacker pays in all is the measure.
      const better = (early.fell >= 0 && (late.fell < 0 || early.fell < late.fell)) || early.lostA < 0.9 * late.lostA;
      return {
        facts: [`day 0: ${txt(early)}`, `after 90 days of South Korean call-up: ${txt(late)}`],
        bands: [band('Choosing when to strike matters: attacking before the defender mobilises goes measurably better than after', better, `${txt(early)} vs ${txt(late)}`)],
      };
    },
  },
  statecraft: {
    criterion: 4,
    plan: 'South Korea, at peace, stops selling China chips on day 0; against a twin that does not, after 120 days',
    play() {
      const run = (banned: boolean) => {
        const r = new Run('KOR'), kor = r.me, chn = r.o('CHN'), O = r.g.owners.length;
        if (banned) r.order({ verb: 'ban', with: chn, good: GOOD.chips, on: true });
        const out = new Float64Array(O);
        r.step(120, () => { if (r.day > 90) for (let x = 0; x < r.g.regions.length; x++) if (r.s.holder[x] >= 0) out[r.s.holder[x]] += r.rep.output[x]; });
        return { kor, chn, out, price: r.rep.price[r.g.capital[chn] * GOODS + GOOD.chips], favour: r.s.favour[chn * O + kor], answer: bans(r.g, r.s, chn, kor) };
      };
      const base = run(false), lever = run(true);
      const price = lever.price / base.price, korea = lever.out[lever.kor] / base.out[base.kor], china = lever.out[lever.chn] / base.out[base.chn];
      return {
        facts: [`China's chip price x${price.toFixed(3)}, Korea's output x${korea.toFixed(4)}, China's x${china.toFixed(4)}; Chinese favourable to Korea ${pct(base.favour)} -> ${pct(lever.favour)}; China's answer: ${lever.answer.map((x) => (x === BOYCOTT ? 'boycott' : x)).join(', ') || 'none'}`],
        bands: [
          band('Peacetime trade terms matter: withholding chips raises the buyer\'s chip price at least 3% and costs the seller 0.5% to 3% of output (Japan\'s 2019 controls cost Japan more sales than Korea output)', price > 1.03 && korea < 0.995 && korea > 0.97, `price x${price.toFixed(3)}, Korea x${korea.toFixed(4)}`),
          band('The buyer remembers and answers: its people\'s favour falls by at least a third and it answers with a ban or boycott of its own (Korea 2019, China 2017)', lever.favour < (2 / 3) * base.favour && lever.answer.length > 0, `${pct(base.favour)} -> ${pct(lever.favour)}, answer ${lever.answer.length}`),
        ],
      };
    },
  },
  route: {
    criterion: 4,
    plan: 'North Korea sends 30k at Suwon from Changdo (a roadless border, 108 km) in one game and from Kaesong (one road, 144 km) in another',
    play() {
      const attack = (fromName: string) => {
        const run = new Run('PRK'), prk = run.me, from = run.r(fromName), to = run.r('Suwon');
        run.order({ verb: 'take', from, to, share: 30_000 / read.force(run.w, from, prk, FORCE.troops), arm: 'army' });
        let arrived = -1, peak = 0;
        run.step(30, () => {
          const here = read.force(run.w, to, prk, FORCE.troops);
          if (arrived < 0 && here > 0) arrived = run.day;
          peak = Math.max(peak, here);
        });
        return { arrived, peak };
      };
      const road = attack('Kaesong'), roadless = attack('Changdo');
      const txt = (x: typeof road) => `${x.arrived < 0 ? 'not there in 30 days' : `first there day ${x.arrived}`}, at most ${k(x.peak)} there at once`;
      return {
        facts: [`by road from Kaesong: ${txt(road)}`, `across country from Changdo: ${txt(roadless)}`],
        bands: [band('Choosing the approach matters: the longer road route puts the attack into Suwon sooner or stronger than the shorter roadless one', (road.arrived >= 0 && (roadless.arrived < 0 || road.arrived < roadless.arrived)) || road.peak > 1.5 * roadless.peak, `${txt(road)} vs ${txt(roadless)}`)],
      };
    },
  },
  terrain: {
    criterion: 4,
    plan: 'The same 20k-on-20k Chinese attack, with the same kit, in Hualien (high mountains) and in Douliou (flat farmland)',
    play() {
      const g = new Run(null, false).g;
      const kit: [EquipKind, number][] = [[EQUIP.armour, 100], [EQUIP.artillery, 60]];
      const hills = duel('Hualien', kit, kit), plain = duel('Douliou', kit, kit);
      const edge = (x: typeof hills) => x.attackerLost / Math.max(x.defenderLost, 1);
      const rugged = (name: string) => read.ruggedness(g, g.regions.find((r) => r.name === name)!.id).toFixed(2);
      return {
        facts: [`Hualien (rugged ${rugged('Hualien')}): attacker lost ${edge(hills).toFixed(2)} per defender; Douliou (rugged ${rugged('Douliou')}): ${edge(plain).toFixed(2)}`],
        bands: [band('Rugged ground favours the defender: the same attack costs at least 30% more per defender in mountains', edge(hills) > 1.3 * edge(plain), `${edge(hills).toFixed(2)} vs ${edge(plain).toFixed(2)}`)],
      };
    },
  },
  information: {
    criterion: 4,
    plan: 'Three twins where only knowledge differs: Taiwan strikes a Chinese fleet that has or has not sailed on since the last look; the United States watches a Chinese landing on Taiwan with satellites that pass daily or not at all; Taiwan reads China with and without the United States sharing its imagery',
    play() {
      // A Chinese fleet of 5k at sea beyond Taiwan's own patrols but in reach of one of its air bases.
      const strike = (moved: boolean) => {
        const run = new Run(null, false), g = run.g, s = run.s, chn = run.o('CHN'), twn = run.o('TWN');
        const live = sight(run.w, twn);
        const bases = run.bases(twn, FORCE.planes, run.r('Taipei')).filter((b) => read.force(run.w, b, twn, FORCE.planes) > 50);
        let zone = -1, next = -1, base = -1;
        for (const z of g.regions) {
          if (z.kind !== 'sea' || live[z.id] || zone >= 0) continue;
          const b = bases.find((x) => distanceKm(g, x, z.id) < 0.8 * run.P.airRangeKm);
          const n = g.links.map((l) => (l.a === z.id ? l.b : l.b === z.id ? l.a : -1)).find((v) => v >= 0 && g.regions[v].kind === 'sea' && !live[v]);
          if (b !== undefined && n !== undefined) { zone = z.id; next = n; base = b; }
        }
        declareWar(s, g.owners.length, chn, twn);
        s.amount[forceCell(g, zone, chn, FORCE.ships)] = 5_000;
        run.sim.player = twn;
        const seen = believed(run.w, twn, zone, chn, FORCE.ships);
        // The fleet sails one zone on during the night after the look.
        if (moved) { s.amount[forceCell(g, next, chn, FORCE.ships)] = 5_000; s.amount[forceCell(g, zone, chn, FORCE.ships)] = 0; }
        const missiles = cell(seatHolder(g, twn), munitionKind(MUNITION.missiles)), missiles0 = s.amount[missiles];
        run.order({ verb: 'strike', from: base, to: zone });
        run.step(1);
        const sunk = 5_000 - read.force(run.w, zone, chn, FORCE.ships) - (moved ? read.force(run.w, next, chn, FORCE.ships) : 0);
        return { seen, sunk, fired: missiles0 - s.amount[missiles], zone: run.name(zone) };
      };
      // China, the player, keeps a 20k lodgement on the Taiwanese district the US does not patrol and Taiwan holds most strongly.
      const entry = (revisit: number) => {
        const run = new Run('CHN'), g = run.g, s = run.s, O = g.owners.length, chn = run.me, twn = run.o('TWN'), usa = run.o('USA');
        for (const iso of ['USA', 'JPN', 'KOR']) (g.revisit as Float64Array)[run.o(iso)] = revisit;
        const live = sight(run.w, usa);
        const target = g.regions.filter((r) => s.holder[r.id] === twn && r.kind === 'land' && !live[r.id])
          .sort((a, b) => read.force(run.w, b.id, twn, FORCE.troops) - read.force(run.w, a.id, twn, FORCE.troops))[0].id;
        declareWar(s, O, chn, twn);
        run.step(1);
        const c = forceCell(g, target, chn, FORCE.troops);
        let seen = 0;
        for (let d = 0; d < 14; d++) {
          s.amount[c] = Math.max(20_000, s.amount[c]);
          run.step(1);
          seen = Math.max(seen, believedForces(run.w, usa, target, chn));
        }
        return { commit: s.commit[usa * O + chn], seen, place: run.name(target) };
      };
      // Share of China's land beyond 800 km of Taipei that Taiwan has looked at in the last 3 days, after 10 days.
      const picture = (shared: boolean) => {
        const run = new Run(null, false), g = run.g, O = g.owners.length, twn = run.o('TWN'), chn = run.o('CHN');
        if (!shared) (g.shares as Uint8Array)[run.o('USA') * O + twn] = 0;
        run.sim.player = twn;
        run.step(10);
        const far = g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === chn && distanceKm(g, r.id, run.r('Taipei')) > 800);
        return far.filter((r) => run.day - lastLook(run.w, twn, r.id).day <= STRIKE_SEEN_DAYS).length / far.length;
      };
      const moved = strike(true), stayed = strike(false);
      const blind = entry(10_000), seeing = entry(1);
      const shared = picture(true), alone = picture(false);
      const commit = (c: number) => (c === COMMIT.full ? 'full' : c === COMMIT.none ? 'none' : 'limited');
      return {
        facts: [
          `strike on ${moved.zone} (fleet seen as about ${k(moved.seen)}): sailed on after the look, ${k(moved.sunk)} ships sunk for ${k(moved.fired)} missiles; still there, ${k(stayed.sunk)} sunk for ${k(stayed.fired)}`,
          `lodgement in ${blind.place}: US satellites never passing, the US sees at most ${k(blind.seen)} there and commits ${commit(blind.commit)}; passing daily, at most ${k(seeing.seen)} and commits ${commit(seeing.commit)}`,
          `Taiwan's looks at far China under 3 days old after 10 days: ${pct(shared)} with US sharing, ${pct(alone)} without`,
        ],
        bands: [
          band('What a side knows changes the battle: a strike on a fleet that sailed on after the last look hits empty sea and still spends its missiles, where the same strike on a fleet still there sinks ships', moved.sunk < 1 && moved.fired > 0 && stayed.sunk > 100, `${k(moved.sunk)} vs ${k(stayed.sunk)} sunk`),
          band('A nation decides on what it sees: the United States stays out of a war over Taiwan while its satellites miss a Chinese landing, and joins in full when they see it', blind.commit === COMMIT.none && seeing.commit === COMMIT.full, `${commit(blind.commit)} vs ${commit(seeing.commit)}`),
          band('Allies sharing imagery changes the picture: Taiwan sees most of far China freshly with US sharing and none of it without', shared > 0.8 && alone === 0, `${pct(shared)} vs ${pct(alone)}`),
          notBuilt('Deception changes the battle: decoys or feints make a side misjudge', 'only cloud hides movement; there are no decoys, feints or deception orders'),
        ],
      };
    },
  },
  logistics: {
    criterion: 4,
    plan: 'China gathers the armies around Ningbo (the East Sea Fleet\'s base) there and lands them on Taichung on day 180; in one game its Fuzhou, Quanzhou and Zhanjiang fleets blockaded Taiwan from day 0, in the other it declared war from afar and waited; no nation acts on its habits, so only the orders differ',
    play() {
      const land = (blockade: boolean) => {
        const run = new Run('CHN', false), chn = run.me, twn = run.o('TWN'), target = run.r('Taichung'), hub = run.r('Ningbo'), O = run.g.owners.length;
        for (const r of run.bases(chn, FORCE.troops, hub).slice(1, 11)) run.order({ verb: 'move', from: r, to: hub, share: 1, arm: 'army' });
        if (blockade) for (const p of ['Fuzhou', 'Quanzhou', 'Zhanjiang']) run.order({ verb: 'blockade', from: run.r(p), coast: run.r('Kaohsiung') });
        else declareWarFromAfar(run, chn, target);
        run.step(180);
        const readyAtLanding = run.s.readiness[target * O + twn];
        run.order({ verb: 'take', from: hub, to: target, share: 1 });
        const byOwner = read.sides(run.g, chn, twn, target);
        let lostA = 0, lostD = 0, fell = -1;
        run.step(60, () => {
          const f = run.flows(byOwner, 2);
          lostA -= f[LAW.battle];
          lostD -= f[LAWS + LAW.battle];
          if (fell < 0 && run.s.holder[target] === chn) fell = run.day;
        });
        return { exchange: lostD > 0 ? lostA / lostD : NaN, fell, ready: readyAtLanding };
      };
      const starved = land(true), fed = land(false);
      const txt = (x: typeof fed) => `defenders' readiness ${x.ready.toFixed(2)} at the landing, ${Number.isNaN(x.exchange) ? 'no battle' : `attacker lost ${x.exchange.toFixed(2)} per defender`}, ${x.fell < 0 ? 'held' : `fell day ${x.fell}`}`;
      const differs = (starved.fell >= 0) !== (fed.fell >= 0) || Math.abs(starved.fell - fed.fell) >= 5 || starved.exchange < 0.8 * fed.exchange;
      return {
        facts: [`after a blockade: ${txt(starved)}`, `without one: ${txt(fed)}`],
        bands: [band('Choosing to cut the defender\'s supplies first changes the battle: the place falls at a different time or the attacker pays at least 20% less per defender', differs, `${txt(starved)} vs ${txt(fed)}`)],
      };
    },
  },

  // 5. Persistent damage ------------------------------------------------------------------------
  'bombed-city': {
    criterion: 5,
    plan: 'China strikes Taichung from every air base in range for 60 days, both sides make peace, and the world runs to day 240',
    play() {
      const { run, target, cap60, cap150, peace, capAfter } = bombing();
      const base = (d: number) => read.capacity(untouched(d).w, target);
      const dmg60 = cap60 / base(60), dmg150 = cap150 / base(150), dmg240 = read.capacity(run.w, target) / base(240);
      const capOther = [...Array(LAWS).keys()].filter((l) => l !== LAW.rebuild && l !== LAW.invest && capAfter[l] > 1).map((l) => `${LAW_NAMES[l]} ${k(capAfter[l])}`);
      return {
        facts: [
          `peace: ${peace.ok ? peace.note : peace.reason}`,
          `Taichung capacity vs untouched: day 60 ${pct(dmg60)}, day 150 ${pct(dmg150)}, day 240 ${pct(dmg240)}`,
          `after peace, Taiwan's capacity rose by rebuilding ${k(capAfter[LAW.rebuild])} and investment ${k(capAfter[LAW.invest])} US$/day of output`,
        ],
        bands: [
          band('Wrecked capacity is still visible 3 months after the bombing stops: Taichung below 95% of an untouched world on day 150', dmg60 < 0.95 && dmg150 < 0.95, `day 60 ${pct(dmg60)}, day 150 ${pct(dmg150)}`),
          band('Capacity comes back, and only through rebuilding and investment', capOther.length === 0 && dmg240 > dmg60, capOther.length ? capOther.join(', ') : `day 240 ${pct(dmg240)}`),
        ],
      };
    },
  },
  'after-the-war': {
    criterion: 5,
    plan: 'North Korea attacks Suwon and strikes Seoul for 60 days, both sides make peace, and the world runs to day 240',
    play() {
      const { run, prk, kor, suwon, at60, peace, prkAfter, prkLost, fledFromSuwon, korDeaths } = koreanWar();
      const b240 = untouched(240).w;
      const forceGain = [...Array(LAWS).keys()].filter((l) => l !== LAW.build && l !== LAW.callUp && prkAfter[l] > 1).map((l) => `${LAW_NAMES[l]} ${k(prkAfter[l])}`);
      const forceGap = read.forces(b240, prk) - read.forces(run.w, prk), civGap = read.civilians(b240, kor) - read.civilians(run.w, kor);
      const suwonNow = read.people(run.w, suwon);
      return {
        facts: [
          `peace: ${peace.ok ? peace.note : peace.reason}; Suwon held by ${run.g.owners[run.s.holder[suwon]].iso}`,
          `North Korea lost ${k(prkLost)} in the war; after peace its forces rose by raising ${k(prkAfter[LAW.build])} and call-up ${k(prkAfter[LAW.callUp])}`,
          `${k(fledFromSuwon)} fled Suwon during the war; Suwon has ${k(at60.suwonPeople)} people at peace and ${k(suwonNow)} on day 240`,
          `South Korea's military budget on day 240 is ${(run.s.setting[kor * SETTINGS + SETTING.militaryBudget] / ((run.g.owners[kor].facts.militaryUsd?.value ?? 0) / 365)).toFixed(1)}x its peacetime level, 180 days after peace`,
        ],
        bands: [
          band('Forces lost stay lost: North Korea\'s forces on day 240 fall short of an untouched world\'s by at least 90% of its war losses', forceGap >= 0.9 * prkLost && prkLost > 0, `${k(forceGap)} short, ${k(prkLost)} lost`),
          band('Lost forces are replaced only by raising and calling up new ones', forceGain.length === 0, forceGain.length ? forceGain.join(', ') : 'only raising and call-up'),
          band('The dead stay dead: South Korea\'s civilians on day 240 fall short of an untouched world by at least 90% of the civilians killed', civGap >= 0.9 * korDeaths, `${k(civGap)} short, ${k(korDeaths)} killed`),
          band('People who fled are still displaced after peace: Suwon has not regained them by day 240', fledFromSuwon > 0 && suwonNow < at60.suwonPeople + 0.5 * fledFromSuwon, fledFromSuwon > 0 ? `${k(suwonNow - at60.suwonPeople)} change after peace` : 'nobody fled'),
          notBuilt('Displaced people go home through a modelled return once the fighting stops', 'people flee but never return; there is no return migration'),
        ],
      };
    },
  },

  'repaired-plant': {
    criterion: 5,
    plan: 'The power-plant game: after 30 days of strikes both sides make peace and the world runs to day 240',
    play() {
      const { plant, at90, whole, peace, siteAfter, repairPaid } = plantRun();
      const other = [...Array(LAWS).keys()].filter((l) => l !== LAW.repair && Math.abs(siteAfter[l]) > 1e-12).map((l) => LAW_NAMES[l]);
      const cost = plant.size * SITE_KINDS.power.repairUsd.value;
      return {
        facts: [`peace: ${peace.ok ? peace.note : peace.reason}`, `plant condition on day 90 ${pct(at90)}; whole again on day ${whole < 0 ? 'never' : whole}; Taiwan paid ${k(repairPaid)} US$ for its repair`],
        bands: [
          band('The plant stays damaged after the bombing stops: below 50% two months after peace', at90 < 0.5, pct(at90)),
          band('Repairing it takes months: whole again no sooner than 100 days after peace', whole < 0 || whole - 30 >= 100, whole < 0 ? 'not whole by day 240' : `${whole - 30} days after peace`),
          band('Repairing it costs money: the treasury pays what restoring it to whole costs', repairPaid > 0.9 * cost && repairPaid < 1.01 * cost, `${k(repairPaid)} of ${k(cost)} US$`),
          band('It comes back only through repairs', other.length === 0 && siteAfter[LAW.repair] > 0, other.length ? other.join(', ') : 'only repairs'),
        ],
      };
    },
  },

  // 6. Counterfactual behaviour -----------------------------------------------------------------
  'one-lane-cut': {
    criterion: 6,
    plan: 'China at war with Taiwan (declared from afar, no fighting) parks its biggest fleet on one of Taiwan\'s import lanes in one game, and on a sea zone no Taiwanese lane crosses in the other; 90 days',
    play() {
      const game = (cut: boolean) => {
        const run = new Run('CHN'), chn = run.me, twn = run.o('TWN');
        const { zone, onAny } = laneZone(run, twn);
        const ports = run.g.regions.filter((r) => run.s.holder[r.id] === chn && read.force(run.w, r.id, chn, FORCE.ships) > 0).map((r) => r.id)
          .sort((a, b) => read.force(run.w, b, chn, FORCE.ships) - read.force(run.w, a, chn, FORCE.ships));
        const port = ports[0];
        const control = run.g.regions.filter((r) => r.kind === 'sea' && !onAny.has(r.id))
          .map((r) => r.id).sort((a, b) => Math.abs(distanceKm(run.g, port, a) - distanceKm(run.g, port, zone)) - Math.abs(distanceKm(run.g, port, b) - distanceKm(run.g, port, zone)))[0];
        declareWarFromAfar(run, chn, run.r('Taipei'));
        const sent = read.force(run.w, port, chn, FORCE.ships);
        const sail = run.order({ verb: 'move', from: port, to: cut ? zone : control, share: 1, arm: 'fleet' });
        // The sea zones Chinese ships pass through or hold on any day: a fleet denies the lanes it sails across.
        const sailed = new Set<number>();
        run.step(90, () => { for (const r of run.g.regions) if (r.kind === 'sea' && read.force(run.w, r.id, chn, FORCE.ships) > 0) sailed.add(r.id); });
        const fleetLeft = read.force(run.w, cut ? zone : control, chn, FORCE.ships) / sent;
        return { run, zone, control, port, sail, fleetLeft, sailed };
      };
      const a = game(false), b = game(true);
      const g = a.run.g, twn = a.run.o('TWN'), chn = a.run.o('CHN');
      const lanes = g.lanes.filter((l) => l.purpose === 'import' && a.run.s.holder[l.to] === twn);
      const crossed = new Set([b.zone, ...[...b.sailed].filter((z) => !a.sailed.has(z))]);
      const through = lanes.filter((l) => l.via.includes(b.zone)), others = lanes.filter((l) => !l.via.some((z) => crossed.has(z)));
      /** Mean open share over the 90 days: the fleet may be sunk before the end. */
      const open = (x: typeof a, l: (typeof lanes)[number]) => x.run.reports.reduce((s, rep) => s + rep.laneOpen[l.id], 0) / x.run.reports.length;
      const otherDiff = Math.max(0, ...others.map((l) => Math.abs(open(a, l) - open(b, l))));
      let worst = 0, worstWho = 'none';
      // A nation that entered the war in either game has a part in it.
      const joined = (o: number) => [a, b].some((x) => x.run.s.stance[o * g.owners.length + chn] === STANCE.war);
      const entered = g.owners.filter((o) => o.id !== twn && joined(o.id)).map((o) => o.iso);
      for (const o of g.owners) {
        if (o.id === twn || o.id === chn || joined(o.id)) continue;
        const measures: [string, (w: World, rep: DayReport) => number][] = [
          ['people', (w) => read.civilians(w, o.id)], ['output', (w, rep) => read.output(w, rep, o.id)], ['backing', (w) => read.backing(w, o.id)],
          ['treasury', (w) => read.money(w, o.id)], ['forces', (w) => read.forces(w, o.id)],
        ];
        for (const [what, f] of measures) {
          const x = f(a.run.w, a.run.rep), y = f(b.run.w, b.run.rep);
          const d = Math.abs(x - y) / Math.max(Math.abs(x), 1);
          if (d > worst) { worst = d; worstWho = `${o.iso} ${what}`; }
        }
      }
      const twnOut = read.output(b.run.w, b.run.rep, twn) / read.output(a.run.w, a.run.rep, twn);
      const imports = (x: typeof a) => x.run.reports.reduce((s, rep) => s + ENERGY.reduce((v, k) => v + g.goods.price0[k] * rep.imports[twn * GOODS + k], 0), 0);
      return {
        facts: [
          `fleet from ${g.regions[a.port].name} (${a.sail.ok ? 'sailed' : 'refused'}) to ${g.regions[b.zone].name} (cut, ${pct(b.fleetLeft)} afloat on day 90) or ${g.regions[a.control].name} (control, ${pct(a.fleetLeft)} afloat)`,
          `mean open share of the lane through the cut zone: control ${through.map((l) => pct(open(a, l))).join(', ')}, cut ${through.map((l) => pct(open(b, l))).join(', ')}`,
          `Taiwan output with the lane cut ${pct(twnOut)} of control; energy imports over 90 days ${pct(imports(b) / imports(a))} of control`,
          `entered the war in either game: ${entered.join(', ') || 'nobody'}`,
        ],
        bands: [
          band('The cut lane carries less: its open share over the 90 days falls', through.length > 0 && through.every((l) => open(b, l) < open(a, l) - 0.05), through.map((l) => `${pct(open(a, l))} -> ${pct(open(b, l))}`).join(', ')),
          band(`Taiwan\'s lanes the fleet never crosses are not touched by the cut (${others.length} of ${lanes.length})`, others.length > 0 && otherDiff < 1e-9, otherDiff.toExponential(1)),
          band('Nations with no lane through the cut zone and no part in the war feel it only through world prices: no measure moves 1%', worst < 0.01, worst === 0 ? 'identical' : `${worst.toExponential(2)} (${worstWho})`),
        ],
      };
    },
  },

  'us-entry': {
    criterion: 6,
    plan: 'Twin worlds with every nation on its habits: China blockades Taiwan (300 days), or blockades and lands on it (120 days); China\'s wings in range strike Kadena, a US-run base in Japan, or Taiwan\'s biggest air base instead (one day each); and South Korea strikes Pyongyang, bringing in China, whose wings then strike Suwon, where US troops stand (14 days)',
    play() {
      const war = (run: Run, a: string, b: string) => run.s.stance[run.o(a) * run.g.owners.length + run.o(b)] === STANCE.war;
      const level = (run: Run, a: string, b: string) => (war(run, a, b) ? run.s.commit[run.o(a) * run.g.owners.length + run.o(b)] : COMMIT.none);
      const taiwan = (shock: string, days: number) => {
        const run = new Run('CHN');
        SHOCKS[shock].setup(run.sim);
        const twn = run.o('TWN'), chn = run.me, usa = run.o('USA');
        let landed = -1, usIn = -1, japanIn = -1, koreaIn = -1, gifts = 0, escorts = 0;
        run.step(days, () => {
          if (landed < 0 && run.g.regions.some((r) => run.g.homeOwner[r.id] === twn && read.force(run.w, r.id, chn, FORCE.troops) > 0)) landed = run.day;
          if (usIn < 0 && war(run, 'USA', 'CHN')) usIn = run.day;
          if (japanIn < 0 && war(run, 'JPN', 'CHN')) japanIn = run.day;
          if (koreaIn < 0 && war(run, 'KOR', 'CHN')) koreaIn = run.day;
          if (run.day === 120) gifts = run.sim.intents.filter((i) => i.owner === usa && i.verb === 'give').length;
          if (escorts === 0 && usIn >= 0) escorts = run.sim.intents.filter((i) => i.owner === usa && i.verb === 'move' && i.carry[FORCE.ships] > 0 && run.g.regions[i.path[i.path.length - 1]].kind === 'sea').length;
        });
        return { run, landed, usIn, japanIn, koreaIn, gifts, escorts, usLevel: level(run, 'USA', 'CHN'), japanLevel: level(run, 'JPN', 'CHN') };
      };
      const blockade = taiwan('blockade-taiwan', 300), invasion = taiwan('invade-taiwan', 120);
      // South Korea starts it, so the US is not at war by treaty; then China's wings strike Suwon, where US troops stand.
      const korea = (() => {
        const run = new Run('KOR'), kor = run.me, chn = run.o('CHN'), usa = run.o('USA'), suwon = run.r('Suwon'), py = run.r('Pyongyang');
        const from = run.g.regions.find((r) => run.s.holder[r.id] === kor && read.force(run.w, r.id, kor, FORCE.planes) > 0 && kmToPoint(run.g, r.id, run.g.regions[py].lon, run.g.regions[py].lat) <= run.P.airRangeKm)!.id;
        run.order({ verb: 'strike', from, to: py });
        const byTreaty = war(run, 'USA', 'CHN');
        run.sim.player = chn;
        const usTroops = read.force(run.w, suwon, usa, FORCE.troops);
        for (const r of run.g.regions) {
          if (run.s.holder[r.id] === chn && read.force(run.w, r.id, chn, FORCE.planes) > 0 && kmToPoint(run.g, r.id, run.g.regions[suwon].lon, run.g.regions[suwon].lat) <= run.P.airRangeKm) run.order({ verb: 'strike', from: r.id, to: suwon }, chn);
        }
        let usIn = -1;
        run.step(14, () => { if (usIn < 0 && war(run, 'USA', 'CHN')) usIn = run.day; });
        return { byTreaty, usTroops, usIn, usLevel: level(run, 'USA', 'CHN') };
      })();
      const strike = (atKadena: boolean) => {
        const run = new Run('CHN'), chn = run.me;
        const site = atKadena ? run.g.sites.find((x) => x.name === 'Kadena Air Base')!
          : run.g.sites.filter((x) => x.kind === 'airbase' && run.g.homeOwner[x.region] === run.o('TWN')).sort((a, b) => b.size - a.size || a.id - b.id)[0];
        const kadena = run.g.sites.find((x) => x.name === 'Kadena Air Base')!;
        // The same wings in both games: those in range of both targets.
        const wings = run.g.regions.filter((r) => run.s.holder[r.id] === chn && read.force(run.w, r.id, chn, FORCE.planes) > 0 &&
          kmToPoint(run.g, r.id, kadena.lon, kadena.lat) <= run.P.airRangeKm && kmToPoint(run.g, r.id, site.lon, site.lat) <= run.P.airRangeKm).map((r) => r.id);
        for (const b of wings) run.order({ verb: 'strike', from: b, to: site.region, site: site.id });
        run.step(1);
        return { run, site, wings: wings.length, usa: level(run, 'USA', 'CHN') };
      };
      const atKadena = strike(true), atTaiwan = strike(false);
      const day = (d: number) => (d < 0 ? 'never' : `day ${d}`);
      return {
        facts: [
          `blockade: US at war ${day(blockade.usIn)} (commitment ${blockade.usLevel} on day 300), ${blockade.escorts} US fleets sailing once in; ${blockade.gifts} US gifts of planes to Taiwan by day 120; Japan at war ${day(blockade.japanIn)}`,
          `Korea starts it: US at war with China by treaty ${korea.byTreaty}; China strikes Suwon with ${k(korea.usTroops)} US troops there; US at war ${day(korea.usIn)} (commitment ${korea.usLevel})`,
          `invasion: Chinese troops ashore ${day(invasion.landed)}; US at war ${day(invasion.usIn)} (commitment ${invasion.usLevel}); Japan ${day(invasion.japanIn)} (commitment ${invasion.japanLevel}); South Korea ${day(invasion.koreaIn)}`,
          `${atKadena.wings} Chinese wings strike Kadena or ${atTaiwan.site.name}: US commitment after one day ${atKadena.usa} or ${atTaiwan.usa}`,
        ],
        bands: [
          band('A blockade alone keeps the United States out for 120 days while it arms Taiwan (the Taiwan Relations Act promises arms, not war)', (blockade.usIn < 0 || blockade.usIn > 120) && blockade.gifts > 0, `${day(blockade.usIn)}, ${blockade.gifts} gifts`),
          band('A long blockade that starves Taiwan brings the United States in within 300 days, sending its fleets to break it (a guess; Berlin 1948 was answered by an airlift)', blockade.usIn > 120 && blockade.escorts > 0, `${day(blockade.usIn)}, ${blockade.escorts} fleets sailing`),
          band('An attack on a treaty ally\'s land where US troops stand brings the United States in, in full, within a week, even when the ally started the war (US forces in Korea serve under Combined Forces Command)', !korea.byTreaty && korea.usIn >= 0 && korea.usIn <= 7 && korea.usLevel === COMMIT.full, `${day(korea.usIn)}, commitment ${korea.usLevel}`),
          band('Troops landing on Taiwan bring the United States in, in full, within a week (published wargames assume the US fights an invasion)',
            invasion.landed >= 0 && invasion.usIn >= invasion.landed && invasion.usIn - invasion.landed <= 7 && invasion.usLevel === COMMIT.full, invasion.landed < 0 ? 'no landing' : `${invasion.usIn - invasion.landed} days after landing, commitment ${invasion.usLevel}`),
          band('Japan lets US bases be used, and becomes a belligerent, within two weeks of the US fighting in full off its shores; South Korea, out of range of the fight, stays out',
            invasion.usIn >= 0 && invasion.japanIn > invasion.usIn && invasion.japanIn - invasion.usIn <= 14 && invasion.koreaIn < 0, `Japan ${invasion.japanIn < 0 ? 'never' : `${invasion.japanIn - invasion.usIn} days after the US`}, Korea ${day(invasion.koreaIn)}`),
          band('Striking a US-run base brings the United States in at once, in full; the same wings striking a Taiwanese base do not', atKadena.usa === COMMIT.full && atTaiwan.usa === COMMIT.none, `${atKadena.usa} vs ${atTaiwan.usa}`),
        ],
      };
    },
  },

  'war-weariness': {
    criterion: 6,
    plan: 'Twin worlds: China invades Taiwan (150 days, every nation on its habits), once as written and once with no casualty aversion (mueller 0)',
    play() {
      const game = (params: Partial<Params>) => {
        const run = new Run('CHN', true, params);
        SHOCKS['invade-taiwan'].setup(run.sim);
        const war: number[] = [];
        run.step(150, () => war.push(read.share(run.w, run.o('TWN'), KIND.war)));
        return { run, war, chn: read.share(run.w, run.o('CHN'), KIND.war) };
      };
      const real = game({}), twin = game({ mueller: 0 });
      const twn = real.run.o('TWN'), perMillion = (real.run.s.casualties[twn] / read.civilians(real.run.w, twn)) * 1e6;
      return {
        facts: [
          `Taiwan: ${k(real.run.s.casualties[twn])} killed or wounded (${perMillion.toFixed(0)} per million); backing for the war ${pct(real.war[29])} on day 30, ${pct(real.war[149])} on day 150; twin with no casualty aversion ${pct(twin.war[149])}`,
          `China, whose controlled media slow every shift: ${pct(real.chn)} back the war on day 150, twin ${pct(twin.chn)}`,
        ],
        bands: [
          band('Heavy casualties wear down backing for the war over months: down at least 5 points from day 30 to day 150 (Korea and Vietnam lost about 15 points per tenfold rise in casualties, Mueller 1973)', real.war[149] < real.war[29] - 0.05, `${pct(real.war[29])} -> ${pct(real.war[149])}`),
          band('The casualties, not the war alone, do it: a twin with no casualty aversion keeps at least 5 points more', real.war[149] < twin.war[149] - 0.05, `${pct(real.war[149])} vs ${pct(twin.war[149])}`),
          band('The attacker\'s public feels its losses too, more slowly under controlled media', real.chn < twin.chn - 0.03, `${pct(real.chn)} vs ${pct(twin.chn)}`),
        ],
      };
    },
  },
  'besieged-public': {
    criterion: 6,
    plan: 'Twin worlds: China blockades Taiwan for 260 days, as written, with no rally, and with people who blame their own government for the hardship as much as if no enemy had caused it',
    play() {
      const game = (params: Partial<Params>) => {
        const run = new Run('CHN', true, params), twn = run.o('TWN');
        SHOCKS['blockade-taiwan'].setup(run.sim);
        const war: number[] = [], backing: number[] = [], events: string[] = [];
        run.step(260, () => {
          war.push(read.share(run.w, twn, KIND.war));
          backing.push(read.share(run.w, twn, KIND.backing));
          for (const e of run.rep.politics) if (e.owner === twn) events.push(`${e.kind} day ${run.day}`);
        });
        return { war, backing, events };
      };
      const real = game({}), flat = game({ rally: 0 }), blaming = game({ blameAttacked: 1 });
      const seed = POLLS.TWN.war.value, peak = Math.max(...real.war.slice(0, 30)), flatPeak = Math.max(...flat.war.slice(0, 30));
      const fell = (x: typeof real) => x.events.some((e) => e.startsWith('toppled'));
      return {
        facts: [
          `backing for the war: poll ${pct(seed)}, peak in the first month ${pct(peak)} (no rally ${pct(flatPeak)}), day 90 ${pct(real.war[89])}, day 220 ${pct(real.war[219])}`,
          `backing for the government: day 90 ${pct(real.backing[89])}, day 220 ${pct(real.backing[219])}; blaming their government ${pct(blaming.backing[219])}`,
          `Taiwan's political turns: ${real.events.join(', ') || 'none'}; blaming their government: ${blaming.events.join(', ') || 'none'}`,
        ],
        bands: [
          band('An attacked public rallies: backing for the war rises above its poll in the first month, and does not without the rally (Mueller 1970)', peak > seed + 0.02 && flatPeak < peak - 0.02, `${pct(seed)} -> ${pct(peak)}, no rally ${pct(flatPeak)}`),
          band('It holds while food lasts: within 10 points of its poll after three months of blockade (London 1940, Leningrad 1941)', real.war[89] > seed - 0.1, pct(real.war[89])),
          band('Hunger then wears it down: at least 10 points lower by day 220 than on day 90', real.war[219] < real.war[89] - 0.1, `${pct(real.war[89])} -> ${pct(real.war[219])}`),
          band('The government stands through the siege, its people blaming the attacker (Britain 1940-41, Leningrad, Sarajevo, Ukraine under grid strikes 2022-23); had they blamed it as if no enemy had caused the hardship, it would fall (Sri Lanka 2022)', !fell(real) && fell(blaming), `${fell(real) ? 'fell' : 'stood'} vs ${fell(blaming) ? 'fell' : 'stood'}`),
        ],
      };
    },
  },

  // 7. Autonomous continuation ------------------------------------------------------------------
  'ten-years': {
    criterion: 7,
    plan: 'Nobody gives an order for ten years; every nation runs on its habits',
    play() {
      const run = new Run(null), g = run.g, owners = deep(g);
      const years = 10, out0 = owners.map((o) => read.output(run.w, run.rep, o)), p0 = owners.map((o) => read.civilians(run.w, o)), m0 = owners.map((o) => read.money(run.w, o));
      const outYear: number[][] = owners.map(() => []);
      let worstFood = 1, worstEnergy = 1, battles = 0, worstFoodWho = '', worstEnergyWho = '';
      const firstShort = new Map<number, number>();
      const land = g.regions.filter((r) => r.kind === 'land' && owners.includes(g.homeOwner[r.id])).map((r) => r.id);
      run.step(365 * years, () => {
        for (const r of land) {
          if (run.rep.foodMet[r] < worstFood) { worstFood = run.rep.foodMet[r]; worstFoodWho = `${g.owners[g.homeOwner[r]].iso} ${g.regions[r].name} day ${run.day}`; }
          if (run.rep.energyMet[r] < 0.95 && !firstShort.has(g.homeOwner[r])) firstShort.set(g.homeOwner[r], run.day);
          if (run.rep.energyMet[r] < worstEnergy) { worstEnergy = run.rep.energyMet[r]; worstEnergyWho = `${g.owners[g.homeOwner[r]].iso} ${g.regions[r].name} day ${run.day}`; }
        }
        battles += run.rep.battles.length;
        if (run.day % 365 === 0) owners.forEach((o, i) => outYear[i].push(read.output(run.w, run.rep, o)));
      });
      const rows = owners.map((o, i) => {
        const f = (key: string) => g.owners[o].facts[key]?.value ?? 0;
        const growth = (Math.pow(outYear[i][years - 1] / out0[i], 1 / years) - 1) * 100;
        const first = (outYear[i][0] / out0[i] - 1) * 100, last = (outYear[i][years - 1] / outYear[i][years - 2] - 1) * 100;
        const pop = (Math.pow(read.civilians(run.w, o) / p0[i], 1 / years) - 1) * 100;
        const popWant = (f('birthsPer1000') - f('deathsPer1000')) / 10;
        const treasury = ((read.money(run.w, o) - m0[i]) / gdp0(g, o) / years) * 100;
        return { iso: g.owners[o].iso, growth, growthWant: f('gdpGrowthPct'), drift: last - first, pop, popWant, backing: read.backing(run.w, o), seed: seedOf(g, o, KIND.backing), treasury };
      });
      const worst = <T>(xs: T[], by: (x: T) => number) => xs.reduce((a, b) => (by(b) > by(a) ? b : a));
      const g1 = worst(rows, (x) => Math.abs(x.growth - x.growthWant)), g2 = worst(rows, (x) => Math.abs(x.drift)), g3 = worst(rows, (x) => Math.abs(x.pop - x.popWant));
      const g4 = worst(rows, (x) => Math.abs(x.backing - x.seed)), g5 = worst(rows, (x) => Math.abs(x.treasury));
      return {
        facts: [...rows.map((x) => `${x.iso}: output ${x.growth.toFixed(2)}%/yr (sourced ${x.growthWant.toFixed(2)}), last minus first year's growth ${x.drift.toFixed(2)} pts, people ${x.pop.toFixed(2)}%/yr (sourced ${x.popWant.toFixed(2)}), backing ${x.backing.toFixed(3)} (polls ${x.seed.toFixed(3)}), treasury ${x.treasury.toFixed(2)}% of output/yr`), `first day energy need met below 95%: ${firstShort.size ? [...firstShort].map(([o, d]) => `${g.owners[o].iso} day ${d}`).join(', ') : 'never'}`],
        bands: [
          band('Output grows within 1.5 points a year of each nation\'s sourced rate over ten years', Math.abs(g1.growth - g1.growthWant) <= 1.5, `worst ${g1.iso}: ${g1.growth.toFixed(2)} vs ${g1.growthWant.toFixed(2)}`),
          band('Growth does not drift: the last year grows within 0.5 points of the first', Math.abs(g2.drift) <= 0.5, `worst ${g2.iso}: ${g2.drift.toFixed(2)} pts`),
          band('Population changes within 0.25 points a year of each nation\'s sourced births minus deaths', Math.abs(g3.pop - g3.popWant) <= 0.25, `worst ${g3.iso}: ${g3.pop.toFixed(2)} vs ${g3.popWant.toFixed(2)}`),
          band('Backing for each government stays within 0.05 of where the polls put it', Math.abs(g4.backing - g4.seed) <= 0.05, `worst ${g4.iso}: ${g4.backing.toFixed(3)} against ${g4.seed.toFixed(3)}`),
          band('Treasuries hold: change within 0.5% of output a year', Math.abs(g5.treasury) <= 0.5, `worst ${g5.iso}: ${g5.treasury.toFixed(2)}%`),
          band('Nobody goes hungry: food need met at least 95% everywhere, every day', worstFood >= 0.95, `${pct(worstFood)} (${worstFoodWho || 'none'})`),
          band('Energy need met at least 95% everywhere, every day', worstEnergy >= 0.95, `${pct(worstEnergy)} (${worstEnergyWho || 'none'})`),
          band('Nobody fights unprovoked', battles === 0, `${battles} battle-days`),
        ],
      };
    },
  },

  // 8. Explainability and validation ------------------------------------------------------------
  'why-chains': {
    criterion: 8,
    plan: 'After the Korean war game (day 240), every cell that changed on the last day is asked why',
    play() {
      const { run, seoul, suwon, kor } = koreanWar();
      const g = run.g, c = run.sim.causes, rx = run.sc.rx;
      const lastDay = run.day - 1;
      const top = new Map<number, { law: number; mag: number }>();
      for (let i = 0; i < rx.n; i++) {
        if (rx.rate[i] === 0) continue;
        for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
          const cl = rx.termCell[t], mag = Math.abs(rx.rate[i] * rx.termCoef[t]), cur = top.get(cl);
          if (!cur || mag > cur.mag) top.set(cl, { law: rx.law[i], mag });
        }
      }
      const changed = [...top.keys()].filter((cl) => c.day[cl] === lastDay);
      const agree = changed.filter((cl) => c.law[cl] === top.get(cl)!.law).length;
      const stride = Math.max(1, Math.floor(changed.length / 300));
      let empty = 0, rooted = 0, asked = 0;
      for (let i = 0; i < changed.length; i += stride) {
        const steps = why(run.w, run.P, c, run.rep, run.sim.intents, changed[i]);
        asked++;
        if (!steps.length || steps[0].text.includes('has not changed')) empty++;
        if (steps.length < 5) rooted++;
      }
      const named = [cell(seoul, KIND.capacity), cell(suwon, KIND.working), forceCell(g, suwon, kor, FORCE.troops)];
      const facts = named.map((cl) => why(run.w, run.P, c, run.rep, run.sim.intents, cl).map((s) => s.text).join(' '));
      return {
        facts,
        bands: [
          band('Every changed cell has a cause: its why-chain names the law that moved it', empty === 0, `${asked - empty}/${asked} sampled`),
          band('The recorded cause is the law that moved the cell most that day', agree === changed.length, `${agree}/${changed.length}`),
          band('Chains end on a root (an order, a trend, an enemy, a policy) within five steps', rooted === asked, `${rooted}/${asked}`),
        ],
      };
    },
  },
  invariants: {
    criterion: 8,
    plan: 'Every run above is audited each day; this one reads the audit of the Korean war game and of a fresh untouched year, and checks the harness against sim.advance',
    play() {
      const war = koreanWar().run, plant = plantRun().run, year = new Run(null);
      year.step(365);
      const bands: Band[] = [];
      for (const [label, run] of [['war', war], ['plant strikes', plant], ['untouched year', year]] as const) {
        const A = run.audit, leak = Math.max(...A.leak), which = [...A.leak].indexOf(leak);
        bands.push(
          band(`Amounts stay finite and only treasuries go negative (${label}, ${A.days} days)`, A.nonFinite === 0 && A.negative === 0, `${A.nonFinite} non-finite, ${A.negative} negative`),
          band(`Every change is a reaction: nothing appears or vanishes outside the ledger (${label})`, leak < 1e-12, `${leak.toExponential(2)} of the stock (${which === KINDS ? 'forces, kit and sites' : KIND_NAMES[which]})`),
          band(`The supply network only moves goods, never makes them (${label})`, A.marketNet < 1e-9, A.marketNet.toExponential(2)),
          band(`Trade with the world market moves goods and money, never makes them: what one side gains the other pays (${label})`, A.tradeNet < 1e-9, A.tradeNet.toExponential(2)),
          band(`Movement conserves forces (${label})`, A.moveNet < 1e-6, `${A.moveNet.toExponential(2)} persons`),
          band(`Battle never adds forces (${label})`, A.battleGain <= 1e-6, `${A.battleGain.toExponential(2)} persons`),
        );
      }
      const s = year.s, O = year.g.owners.length;
      let asym = 0;
      for (let a = 0; a < O; a++) for (let b = 0; b < O; b++) if (s.stance[a * O + b] !== s.stance[b * O + a] || (a === b && s.stance[a * O + b] !== STANCE.peace)) asym++;
      bands.push(band('Stances are mutual', asym === 0, `${asym} one-sided`));
      const plain = createSim(raw, sites);
      plain.advance(365);
      bands.push(band('harness-fidelity: stepping through this harness gives the same world as sim.advance, bit for bit', plain.fingerprint() === fingerprint(year.s), `${fingerprint(year.s)} vs ${plain.fingerprint()}`));
      const again = new Run(null);
      again.step(365);
      bands.push(band('The same game twice gives the same world', fingerprint(again.s) === fingerprint(year.s), fingerprint(again.s)));
      return { facts: [], bands };
    },
  },
};

function main() {
  const pick = process.argv[2];
  const chosen = Object.entries(SCENARIOS).filter(([name, sc]) => !pick || name === pick || String(sc.criterion) === pick);
  if (!chosen.length) { console.log(`no scenario or criterion ${pick}; scenarios: ${Object.keys(SCENARIOS).join(', ')}`); process.exit(2); }
  const verdicts = new Map<number, Verdict[]>();
  let last = 0;
  for (const [name, sc] of chosen) {
    if (sc.criterion !== last) { console.log(`\n# ${sc.criterion}. ${CRITERIA[sc.criterion]}`); last = sc.criterion; }
    const t0 = performance.now();
    const { bands, facts } = sc.play();
    console.log(`\n## ${name}: ${sc.plan} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
    for (const f of facts) console.log(`   ${f}`);
    for (const b of bands) {
      console.log(`   ${b.verdict.padEnd(9)} ${b.claim}: ${b.got}`);
      verdicts.set(sc.criterion, [...(verdicts.get(sc.criterion) ?? []), b.verdict]);
    }
  }
  console.log('\n# Summary');
  let failed = 0;
  for (const [n, vs] of [...verdicts].sort((a, b) => a[0] - b[0])) {
    const ok = vs.filter((v) => v === 'ok').length, fail = vs.filter((v) => v === 'FAIL').length, nb = vs.filter((v) => v === 'NOT BUILT').length;
    failed += fail;
    const status = fail ? 'FAIL' : nb && !ok ? 'NOT BUILT' : nb ? 'PARTIAL' : 'PASS';
    console.log(`   ${String(n).padEnd(2)} ${CRITERIA[n].padEnd(32)} ${status.padEnd(10)} ${ok} ok, ${fail} fail, ${nb} not built`);
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1]?.endsWith('accept.ts')) main();
