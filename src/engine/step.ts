// One day of the world: every process is a reaction with a rate and a list of (cell, coefficient)
// terms. Each day the laws in laws/ write today's reactions into a buffer (reactions.ts), shared
// inputs are rationed proportionally, and then every term is applied through one write path that
// also records the largest cause of each cell's change.
//
//   laws/convert   produce, farm, mine, eat, spend        (Leontief: the scarcest input binds)
//   laws/flow      land links, coastal lanes, imports     (pressure: gap in days of supply)
//   laws/supply    forces eat and burn fuel where they are supplied from
//   laws/contest   battles on land and at sea, captures   (Lanchester, linear)
//   laws/change    people, capacity trend, beliefs        (growth and relaxation)
//   laws/sea       sea control and which lanes are open
//   laws/politics  protests, elections, coups and governments falling
//
// Determinism: loops run in index order, no randomness, and the same inputs give the same bits.

import { type Params } from './rules';
import { COHORTS, FORCE_KINDS, KIND, KINDS, equipBase, forceBase, peopleIn, type Geography, type State, type World } from './world';
import type { Intent } from './orders';
import { LAW, Reactions, apply, ration, type Causes } from './reactions';
import { emptyReport, snapshotReport, type DayReport } from './report';
import { lanesOpen, navalDenial } from './laws/sea';
import { convertLaws } from './laws/convert';
import { changeLaws } from './laws/change';
import { desertionLaws, peopleLaws, repairLaws } from './laws/people';
import { flowLaws } from './laws/flow';
import { battleLaws, captures, moveLaws, readinessDrift, strikeLaws } from './laws/contest';
import { politics } from './laws/politics';
import { createArmySupply, planSupply, readSupply, supplyLaws, type ArmySupply } from './laws/supply';

export interface StepScratch {
  readonly rx: Reactions;
  readonly demand: Float64Array;
  readonly ratio: Float64Array;
  readonly causeMag: Float64Array;
  readonly touched: Int32Array;
  readonly supply: ArmySupply;
  report: DayReport;
}

export function createScratch(g: Geography, cells: number): StepScratch {
  return {
    rx: new Reactions(),
    demand: new Float64Array(cells),
    ratio: new Float64Array(cells).fill(1),
    causeMag: new Float64Array(cells),
    touched: new Int32Array(cells),
    supply: createArmySupply(g),
    report: snapshotReport(g),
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
  const live = intents.filter(isLive);

  const seaControl = navalDenial(g, s, P);
  lanesOpen(g, s, seaControl, report);
  convertLaws(g, s, P, prev, report, rx);
  changeLaws(g, s, P, prev, rx);
  peopleLaws(g, s, P, prev, rx);
  desertionLaws(g, s, P, rx);
  repairLaws(g, s, P, prev, rx);
  planSupply(g, s, P, sc.supply);
  flowLaws(g, s, P, sc.supply, report, rx);
  supplyLaws(g, sc.supply, rx);
  moveLaws(g, s, P, intents, rx);
  battleLaws(g, s, P, report, rx);
  strikeLaws(g, s, P, intents, report, rx);

  ration(g, s, sc);
  readSupply(g, P, sc.supply, rx, report.supplied);
  apply(g, s, sc, causes);
  readCompletion(g, s, sc, report);
  captures(g, s, P, intents, report);
  readinessDrift(g, s, P, report.supplied);
  politics(g, s, P, report);
  for (const it of live) {
    if (isLive(it)) continue;
    report.ended.push({ id: it.id, owner: it.owner, verb: it.verb, origin: it.origin, to: it.path[it.path.length - 1], status: it.status, reason: it.reason });
  }
  s.day++;
  return report;
}

const isCohort = (k: number) => (COHORTS as readonly number[]).includes(k);
const isLive = (it: Intent) => it.status === 'moving' || it.status === 'striking';

/** Read back what each region achieved today and whom the enemy killed or wounded, for tomorrow's beliefs, deaths and the report. */
function readCompletion(g: Geography, s: State, sc: StepScratch, report: DayReport) {
  const rx = sc.rx, O = g.owners.length, R = g.regions.length, fb = forceBase(g), eb = equipBase(g);
  for (let i = 0; i < rx.n; i++) {
    const law = rx.law[i], r = rx.site[i];
    if (law === LAW.battle || law === LAW.strike) {
      for (let t = rx.termStart[i]; t < rx.termStart[i + 1]; t++) {
        const c = rx.termCell[t], d = rx.rate[i] * rx.termCoef[t];
        if (d >= 0) continue;
        const holder = Math.floor(c / KINDS);
        const o = c >= fb && c < eb ? Math.floor((c - fb) / FORCE_KINDS) % O : c < fb && holder < R && isCohort(c % KINDS) ? g.homeOwner[holder] : -1;
        if (o >= 0) report.casualties[o] -= d;
      }
    }
    const met = rx.want[i] > 0 ? rx.rate[i] / rx.want[i] : 1;
    if (law === LAW.produce) {
      report.output[r] = rx.rate[i];
      report.outputLimit[r] = rx.limit[i];
      report.energyMet[r] = Math.min(report.energyMet[r], met);
    } else if (law === LAW.homes) {
      report.energyMet[r] = Math.min(report.energyMet[r], met);
    } else if (law === LAW.opinion) {
      const c = rx.termCell[rx.termStart[i]], k = r * 2 + (c % KINDS === KIND.war ? 1 : 0), pp = peopleIn(s, r);
      report.opinionLimit[k] = rx.limit[i];
      report.opinionDrift[k] = pp > 0 ? rx.rate[i] / pp : 0;
    } else if (law === LAW.eat) {
      report.foodMet[r] = met;
    }
  }
}
