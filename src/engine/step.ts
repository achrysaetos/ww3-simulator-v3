// One day of the world: every process is a reaction with a rate and a list of (cell, coefficient)
// terms. Each day the laws in laws/ write today's reactions into a buffer (reactions.ts), shared
// inputs are rationed proportionally, and then every term is applied through one write path that
// also records the largest cause of each cell's change.
//
//   laws/convert   produce, farm, extract, refine, use goods, burn fuel, spend, make munitions into magazines
//   laws/flow      supply networks, prices, trade with the world market, the rest of the world
//   laws/supply    formations eat and burn from their own stores and refill them from friendly ground
//   laws/contest   battles on land and at sea, ground pushed across and taken, presence in others' waters   (Lanchester, linear)
//   laws/change    people, beliefs                        (growth and relaxation)
//   laws/build     investment, wear, rebuilding, construction
//   laws/sea       sea control and which lanes are open
//   laws/politics  protests, elections, coups and governments falling
//
// Determinism: loops run in index order, no randomness, and the same inputs give the same bits.

import { type Params } from './rules';
import { COHORTS, FORM, FORM_KINDS, GOOD, GOODS, KIND, KINDS, STANCE, formBase, peopleIn, type Geography, type State, type World } from './world';
import { restingOf, type Intent } from './orders';
import { LAW, Reactions, apply, ration, type Causes } from './reactions';
import { emptyReport, snapshotReport, type DayReport } from './report';
import { lanesOpen, navalDenial, sayQuarantine } from './laws/sea';
import { convertLaws } from './laws/convert';
import { changeLaws } from './laws/change';
import { desertionLaws, peopleLaws, repairLaws } from './laws/people';
import { constructionLaws, finishBuilds, investLaws } from './laws/build';
import { flowLaws } from './laws/flow';
import { airLaws, battleLaws, controlLaws, moveLaws, presenceLaws, readinessDrift, sayPressure, strikeLaws } from './laws/contest';
import { politics } from './laws/politics';
import { favourDrift, keepLedger } from './statecraft';
import { nationalShares } from './beliefs';
import { INVADERS, createGoodsDay, knowsLosses, resetGoodsDay, type GoodsDay } from './laws/shared';
import { look } from './knowledge';
import { sayFootings } from './will/will';
import { TALLY, createTally, forcesAt, homeOf, regroupLaws, relocate, retire, tallyOf, type Relocations, type Tally } from './formations';
import { trackBattles } from './battles';
import { createArmySupply, planSupply, readSupply, supplyLaws, type ArmySupply } from './laws/supply';

export interface StepScratch {
  readonly rx: Reactions;
  readonly demand: Float64Array;
  readonly ratio: Float64Array;
  readonly causeMag: Float64Array;
  readonly touched: Int32Array;
  readonly supply: ArmySupply;
  readonly goods: GoodsDay;
  /** The forces standing in each place as of the last write: built here, rebuilt after each day's reactions apply. */
  readonly tally: Tally;
  /** Where formations moving or falling back today stand once the reactions apply. */
  readonly moves: Relocations;
  report: DayReport;
}

export function createScratch(g: Geography, s: State, cells: number): StepScratch {
  const tally = createTally(g);
  tallyOf(g, s, tally);
  return {
    rx: new Reactions(cells, formBase(g)),
    demand: new Float64Array(cells),
    ratio: new Float64Array(cells).fill(1),
    causeMag: new Float64Array(cells),
    touched: new Int32Array(cells),
    supply: createArmySupply(g),
    goods: createGoodsDay(g),
    tally,
    moves: [],
    report: snapshotReport(g),
  };
}

/** Advance the world one day. Mutates state, causes, the intents' progress and scratch.report. The player's nation keeps its picture even at peace (knowledge.ts). */
export function step(w: World, intents: Intent[], P: Params, causes: Causes, sc: StepScratch, player: number): DayReport {
  const { geo: g, state: s } = w;
  const prev = sc.report;
  const report = emptyReport(g);
  sc.report = report;
  const rx = sc.rx, t = sc.tally;
  sayFootings(w, t, prev, intents, P, report.words);
  sayPressure(g, s, report.words);
  sayQuarantine(g, s, t, prev, report.words);
  rx.reset();
  resetGoodsDay(sc.goods);
  const live = intents.filter(isLive);

  regroupLaws(g, s, carried(intents), rx);
  // The sky is fought first: sea control, sea battles and strikes all read who holds the air.
  const sky = airLaws(g, s, t, P, intents, report, rx);
  lanesOpen(g, s, navalDenial(g, s, t, P, report.skyAir), report);
  nationalShares(g, s, report.shares);
  convertLaws(g, s, P, prev, report, rx, sc.goods);
  changeLaws(g, s, P, prev, rx);
  peopleLaws(g, s, t, P, prev, rx);
  desertionLaws(g, s, P, report, rx);
  investLaws(g, s, P, prev, report, rx, sc.goods);
  constructionLaws(g, s, P, prev, report, rx, sc.goods);
  repairLaws(g, s, P, prev, rx);
  planSupply(g, s, t, P, rx, sc.supply);
  flowLaws(g, s, P, sc.supply, sc.goods, report, rx);
  supplyLaws(g, s, sc.supply, rx);
  moveLaws(g, s, t, P, intents, rx, prev.supplied, sc.moves);
  battleLaws(g, s, t, P, intents, report, rx, sc.moves);
  strikeLaws(g, s, t, P, sky, report, rx);
  const met = presenceLaws(g, s, t, P, intents, report, rx);

  ration(g, s, sc);
  readSupply(g, s, P, sc.supply, report.supplied);
  apply(g, s, sc, causes);
  readCompletion(g, s, sc, report);
  readinessDrift(g, s, P, report.supplied, met, new Set(restingOf(s, intents).keys()), new Set(report.battles.map((b) => b.region)));
  relocate(g, s, sc.moves);
  retire(g, s);
  tallyOf(g, s, t);
  expectTrade(g, s, P, report);
  sow(g, s, P, report);
  controlLaws(g, s, t, P, intents, report);
  markInvaded(g, s, t);
  trackBattles(g, s, report);
  finishBuilds(s, report);
  politics(g, s, P, report, intents);
  favourDrift(g, s, P);
  keepLedger(g, s, report);
  for (const it of live) {
    if (isLive(it)) continue;
    report.ended.push({ id: it.id, owner: it.owner, verb: it.verb, origin: it.origin, to: it.path[it.path.length - 1], status: it.status, reason: it.reason });
  }
  s.day++;
  look(g, s, t, intents, player);
  return report;
}

/** Each nation whose home land enemy troops stand on today: the day is kept (State.invaded). */
function markInvaded(g: Geography, s: State, t: Tally) {
  const O = g.owners.length;
  for (let r = 0; r < g.regions.length; r++) {
    const h = g.homeOwner[r];
    if (h < 0 || s.invaded[h] === s.day || s.warStart[h] < 0 || g.regions[r].kind !== 'land') continue;
    for (let x = 0; x < O; x++) {
      if (s.stance[h * O + x] === STANCE.war && forcesAt(t, O, r, x, TALLY.troops) >= INVADERS) { s.invaded[h] = s.day; break; }
    }
  }
}

/** The formations live orders carry or are about to split, which do not rejoin others until they arrive. */
function carried(intents: readonly Intent[]): Set<number> {
  const out = new Set<number>();
  for (const it of intents) {
    if (!isLive(it)) continue;
    for (const i of it.forms) out.add(i);
    for (const r of it.split) out.add(r.slot);
  }
  return out;
}

const isCohort = (k: number) => (COHORTS as readonly number[]).includes(k);
const isLive = (it: Intent) => it.status === 'moving' || it.status === 'flying';

/**
 * Read back what each region achieved today, for tomorrow's output, beliefs, deaths and the report:
 * output, the share of each good's need met, what was traded, how much energy people got (the least
 * of the grid's working share and the fuel they got), whom the enemy killed or wounded, and what
 * moved each belief.
 */
function readCompletion(g: Geography, s: State, sc: StepScratch, report: DayReport) {
  const rx = sc.rx, day = sc.goods, G = GOODS;
  const met = (i: number) => (i < 0 || rx.want[i] <= 0 ? 1 : rx.rate[i] / rx.want[i]);
  for (let i = 0; i < rx.n; i++) {
    const law = rx.law[i], r = rx.site[i];
    if (law === LAW.battle || law === LAW.strike || law === LAW.air) readLosses(g, s, rx, i, report);
    if (law === LAW.flight && rx.rate[i] > 0) report.fled.push({ from: r, to: Math.floor(rx.termCell[rx.termStart[i] + 1] / KINDS), people: rx.rate[i] });
    if (law === LAW.produce) {
      report.output[r] = rx.rate[i];
      report.outputLimit[r] = rx.limit[i];
    } else if (law === LAW.opinion) {
      const c = rx.termCell[rx.termStart[i]], k = r * 2 + (c % KINDS === KIND.war ? 1 : 0), pp = peopleIn(s, r);
      report.opinionLimit[k] = rx.limit[i];
      report.opinionDrift[k] = pp > 0 ? rx.rate[i] / pp : 0;
    } else if (law === LAW.eat) {
      report.foodMet[r] = met(i);
    }
  }
  for (let r = 0; r < g.regions.length; r++) {
    for (let k = GOOD.fuel; k < G; k++) {
      report.met[r * G + k] = met(day.useRx[r * G + k]);
      report.burnMet[r * G + k] = met(day.burnRx[r * G + k]);
    }
    report.met[r * G + GOOD.food] = report.foodMet[r];
    const net = report.network[r] >= 0 ? report.network[r] : r;
    report.energyMet[r] = Math.min(day.grid[net], report.met[r * G + GOOD.fuel]);
  }
  report.need.set(day.need);
  for (let j = 0; j < day.trade.length; j += 3) {
    const i = day.trade[j], key = day.trade[j + 1];
    (day.trade[j + 2] > 0 ? report.imports : report.exports)[key] += rx.rate[i];
  }
}

/**
 * Whom one battle, strike or air reaction killed, wounded or took prisoner, as applied: civilians and
 * forces count to their nation's casualties; forces also to their formation, to their battle side's
 * losses, and to their home district's mourning in the eyes of every nation that knows of them.
 */
function readLosses(g: Geography, s: State, rx: Reactions, i: number, report: DayReport) {
  const R = g.regions.length, O = g.owners.length, fb = formBase(g), f = s.forms;
  const battle = rx.law[i] === LAW.battle ? report.battles.find((b) => b.region === rx.site[i]) : undefined;
  for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
    const c = rx.termCell[t], d = -rx.rate[i] * rx.termCoef[t];
    if (d <= 0) continue;
    if (c < fb) {
      const holder = Math.floor(c / KINDS);
      if (holder < R && isCohort(c % KINDS) && g.homeOwner[holder] >= 0) report.casualties[g.homeOwner[holder]] += d;
      continue;
    }
    if ((c - fb) % FORM_KINDS !== FORM.people) continue;
    const j = Math.floor((c - fb) / FORM_KINDS), o = f.owner[j], home = homeOf(g, f, j);
    report.casualties[o] += d;
    f.lost[j] += d;
    if (battle) {
      const k = battle.sides.indexOf(o);
      if (k >= 0) battle.lost[k] += d;
    }
    if (home >= 0) for (let w = 0; w < O; w++) if (knowsLosses(s, O, w, o)) s.mourned[w * R + home] += d;
  }
}

/**
 * The rest of the world comes to expect what the box buys from it, over worldAdjustDays, but builds
 * or closes no more than its spare capacity of a good in that time.
 */
function expectTrade(g: Geography, s: State, P: Params, report: DayReport) {
  const O = g.owners.length;
  for (let k = 0; k < GOODS; k++) {
    let net = 0;
    for (let o = 0; o < O; o++) net += report.imports[o * GOODS + k] - report.exports[o * GOODS + k];
    const most = g.goods.worldSpare[k] / P.worldAdjustDays;
    s.worldTrade[k] += Math.max(-most, Math.min(most, (net - s.worldTrade[k]) / P.worldAdjustDays));
  }
}

/**
 * Farmers turn spare land over to staple crops while food costs twice its 2024 price or more, and
 * back to their usual crops as it falls, a growing season each way: fallow paddies, orchards and
 * vegetable plots go to rice and sweet potatoes, as Taiwan plans for a blockade.
 */
function sow(g: Geography, s: State, P: Params, report: DayReport) {
  const step = 1 / P.sowDays, dear = 2 * g.goods.price0[GOOD.food];
  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'land' || s.holder[r] < 0) continue;
    const x = s.sown[r] + (report.price[r * GOODS + GOOD.food] >= dear ? step : -step);
    s.sown[r] = Math.max(0, Math.min(1, x));
  }
}
