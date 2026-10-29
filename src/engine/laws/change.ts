import { type Params } from '../rules';
import { COHORTS, COHORT_YEARS, FOOTING, GOOD, GOODS, KIND, SETTING, STANCE, cell, debtYears, type Belief, type Geography, type State } from '../world';
import { BASKET } from '../goods';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { carryBeliefs, drift, seedOf } from '../beliefs';
import { people, setting, workFactor } from './shared';

export function changeLaws(g: Geography, s: State, P: Params, prev: DayReport, rx: Reactions) {
  const lived = nationTerms(g, s, P);
  for (let r = 0; r < g.regions.length; r++) {
    const reg = g.regions[r];
    const o = s.holder[r];
    if (reg.kind === 'sea' || o < 0) continue;
    const pp = people(s, r);
    if (pp <= 0) continue;
    const nation = g.homeOwner[r];
    const hunger = 1 - prev.foodMet[r];
    const starving = P.famine * hunger ** P.famineCurve;
    const why = hunger > 0.01 ? packLimit(LIMIT.hunger, r) : packLimit(LIMIT.trend, o);
    // Births, deaths and growing older as one reaction: each age group gains those growing into it
    // and loses its dead and those growing out of it. The newborn and the dead hold the region's beliefs.
    rx.begin(LAW.people, r, 1, why);
    let net = 0;
    for (let c = 0; c < COHORTS.length; c++) {
      const k = COHORTS[c], n = s.amount[cell(r, k)];
      const born = c === 0 && nation >= 0 ? pp * g.birthRate[nation] : 0;
      const died = n * ((nation >= 0 ? g.deathRate[nation * COHORTS.length + c] : 0) + starving);
      const grownIn = c > 0 ? s.amount[cell(r, COHORTS[c - 1])] / (365 * COHORT_YEARS[c - 1]) : 0;
      const grownOut = c + 1 < COHORTS.length ? n / (365 * COHORT_YEARS[c]) : 0;
      rx.term(cell(r, k), born - died + grownIn - grownOut);
      net += born - died;
    }
    carryBeliefs(rx, s, r, -net);

    beliefLaws(g, s, P, prev, lived, r, pp, rx);
  }
}

/** What a nation lives through as a whole, which pulls on the beliefs of each of its regions alike. */
interface NationTerms {
  /** Per owner: the rally's lift still left, as a share of its first lift (1 on the day war starts, 0 at peace). */
  readonly rally: Float64Array;
  /** Per owner: war support lost to casualties so far (Mueller's log of casualties per million). */
  readonly casualties: Float64Array;
  /** Per owner: share of its home people under enemy rule, and enemy people it holds against its own. */
  readonly lost: Float64Array;
  readonly won: Float64Array;
  /** Per owner: 1 while an enemy holds its capital. */
  readonly capitalLost: Uint8Array;
  /** Per owner: backing lost to taxes above the snapshot rate and to prices once it prints money. */
  readonly tax: Float64Array;
  readonly prices: Float64Array;
  /** Per owner: share of hardship at home its people lay at their government's door (1 unless it is defending against a war it did not start). */
  readonly blame: Float64Array;
  /** Per owner: share of dear living and lost work its relief covers, 0 to 1. */
  readonly relief: Float64Array;
  /** Per owner: where backing for the government and for a war settle with nothing pulling, its start plus today's drift. */
  readonly calmBacking: Float64Array;
  readonly calmWar: Float64Array;
  /** Per owner: war support its people lose to a nuclear threat against them or a nation they back, and the threatener (-1 for none). */
  readonly dread: Float64Array;
  readonly threatener: Int32Array;
}

function nationTerms(g: Geography, s: State, P: Params): NationTerms {
  const O = g.owners.length, R = g.regions.length;
  const home = new Float64Array(O), lost = new Float64Array(O), won = new Float64Array(O);
  for (let r = 0; r < R; r++) {
    const h = g.homeOwner[r], o = s.holder[r];
    if (h < 0) continue;
    const pp = people(s, r);
    home[h] += pp;
    if (o !== h && o >= 0 && s.stance[h * O + o] === STANCE.war) {
      lost[h] += pp;
      won[o] += pp;
    }
  }
  const t: NationTerms = {
    rally: new Float64Array(O), casualties: new Float64Array(O), lost, won, capitalLost: new Uint8Array(O),
    tax: new Float64Array(O), prices: new Float64Array(O), blame: new Float64Array(O).fill(1), relief: new Float64Array(O),
    calmBacking: new Float64Array(O), calmWar: new Float64Array(O), ...dreadOf(g, s, P.dread),
  };
  for (let o = 0; o < O; o++) {
    t.calmBacking[o] = seedOf(g, s, o, KIND.backing) + drift(s, P, o, KIND.backing);
    t.calmWar[o] = seedOf(g, s, o, KIND.war) + drift(s, P, o, KIND.war);
    t.tax[o] = g.revenueShare[o] > 0 ? P.costTax * Math.max(0, setting(s, o, SETTING.taxRate) / g.revenueShare[o] - 1) : 0;
    t.prices[o] = P.costDebt * Math.max(0, debtYears(g, s, o) - P.debtTolerance);
    t.relief[o] = Math.min(1, setting(s, o, SETTING.relief) / P.reliefFull);
    const cap = g.capital[o];
    t.capitalLost[o] = cap >= 0 && s.holder[cap] !== o && s.holder[cap] >= 0 && s.stance[o * O + s.holder[cap]] === STANCE.war ? 1 : 0;
    lost[o] = home[o] > 0 ? lost[o] / home[o] : 0;
    won[o] = home[o] > 0 ? Math.min(1, won[o] / home[o]) : 0;
    if (s.warStart[o] < 0 || home[o] <= 0) continue;
    t.rally[o] = Math.exp(-(s.day - s.warStart[o]) / P.rallyDays);
    // A nation attacked, and attacking nobody, feels its losses less. One that entered another's war
    // chose it, as one that started its own did.
    let attacker = false, attacked = false;
    for (let b = 0; b < O; b++) {
      if (s.stance[o * O + b] !== STANCE.war) continue;
      attacker ||= s.started[o * O + b] === 1;
      attacked ||= s.started[b * O + o] === 1;
    }
    const defending = attacked && !attacker;
    if (defending) t.blame[o] = P.blameAttacked;
    const perMillion = (s.casualties[o] / home[o]) * 1e6;
    t.casualties[o] = P.mueller * (defending ? P.defenceStake : 1) * Math.log10(1 + perMillion / P.muellerStart);
  }
  return t;
}

/**
 * While o threatens a with nuclear use, the people of a, of a's allies and partners and of every nation at war with o
 * back the war `full` (Params.dread) less; where one of them threatens o back, half that (extended deterrence
 * reassures, it does not erase fear). Per owner: the pull and the threatener (-1 for none).
 */
export function dreadOf(g: Geography, s: State, full: number): { readonly dread: Float64Array; readonly threatener: Int32Array } {
  const O = g.owners.length, dread = new Float64Array(O), threatener = new Int32Array(O).fill(-1);
  for (let o = 0; o < O; o++) for (let a = 0; a < O; a++) {
    if (s.footing[o * O + a] !== FOOTING.threat) continue;
    const side = (x: number) => x !== o && (x === a || s.stance[a * O + x] === STANCE.ally || g.partners[a * O + x] === 1 || s.stance[x * O + o] === STANCE.war);
    let answered = false;
    for (let x = 0; x < O; x++) answered ||= side(x) && s.footing[x * O + o] === FOOTING.threat;
    const d = answered ? full / 2 : full;
    for (let x = 0; x < O; x++) if (side(x) && d > dread[x]) { dread[x] = d; threatener[x] = o; }
  }
  return { dread, threatener };
}

/**
 * Each belief relaxes toward a target set by what the region's people live through, at a pace set
 * by how freely news reaches them. Beliefs are about their home nation, whoever holds the region:
 * under an enemy they keep their loyalty and do not blame their own government for the occupier's
 * shortages. Each reaction's cause is the largest pull away from where polls put it at the start.
 */
function beliefLaws(g: Geography, s: State, P: Params, prev: DayReport, lived: NationTerms, r: number, pp: number, rx: Reactions) {
  const h = g.homeOwner[r];
  if (h < 0) return;
  const reg = g.regions[r];
  const tau = P.beliefTauDays / Math.max(0.05, g.pressFreedom[h]);

  // Backing for the war.
  let target = lived.calmWar[h];
  pick.reset();
  const hunger = 1 - prev.foodMet[r];
  const struck = s.amount[cell(r, KIND.wrecked)];
  const wrecked = Math.max(0, struck / Math.max(struck + s.amount[cell(r, KIND.capacity)], 1) - P.rebuildMinGap);
  target += pick.pull(P.rally * lived.rally[h], packLimit(LIMIT.rally, h))
    + pick.pull(-lived.casualties[h], packLimit(LIMIT.casualties, h))
    + pick.pull(-P.hungerWar * hunger, packLimit(LIMIT.hunger, r))
    + pick.pull(-P.costLand * lived.lost[h], packLimit(LIMIT.lost, h))
    + pick.pull(P.winWar * lived.won[h], packLimit(LIMIT.won, h))
    + pick.pull(P.anger * wrecked, packLimit(LIMIT.struck, r))
    + pick.pull(-lived.dread[h], packLimit(LIMIT.threat, Math.max(0, lived.threatener[h])));
  relax(s, r, pp, KIND.war, target, tau, rx);

  // Backing for the government. Its own people blame it for hardship at home, and for a war they have turned against.
  target = lived.calmBacking[h];
  pick.reset();
  const warNow = s.amount[cell(r, KIND.war)] / pp;
  target += pick.pull(P.rallyBacking * lived.rally[h], packLimit(LIMIT.rally, h))
    + pick.pull(-P.costCapital * lived.capitalLost[h], packLimit(LIMIT.occupied, Math.max(0, g.capital[h])))
    + pick.pull(s.warStart[h] < 0 ? 0 : -P.warDrag * Math.max(0, seedOf(g, s, h, KIND.war) - warNow), packLimit(LIMIT.opinion, cell(r, KIND.war)));
  if (s.holder[r] === h) {
    const out0 = s.amount[cell(r, KIND.capacity)];
    // Work lost to disruption, not to an ageing workforce: output against what its people could make.
    const able = out0 * Math.min(1.2, reg.working0 > 0 ? s.amount[cell(r, KIND.working)] / reg.working0 : 1);
    // Strikes are people's own protest, not work taken from them, so they do not feed back into it.
    const util = able > 0 ? Math.min(1, prev.output[r] / (able * workFactor(g, s, P, r))) : 1;
    // What a household pays for food, fuel and gas against 2024 prices, felt up to a doubling of
    // living costs; past that the shortage itself bites, through hunger and power cuts.
    let basket = 0, weights = 0, dearest: number = GOOD.food, rise = 0;
    for (let k = 0; k < GOODS; k++) {
      const wt = BASKET[k];
      if (wt <= 0) continue;
      const ratio = prev.price[r * GOODS + k] / g.goods.price0[k];
      basket += wt * ratio;
      weights += wt;
      if (wt * (ratio - 1) > rise) { rise = wt * (ratio - 1); dearest = k; }
    }
    const living = weights > 0 ? P.costPrices * Math.min(1, Math.max(0, basket / weights - 1)) : 0;
    const energyWhy = prev.met[r * GOODS + GOOD.fuel] <= prev.energyMet[r] ? packLimit(LIMIT.input, cell(r, KIND.fuel)) : prev.gridWhy[r];
    // Hunger, cold and dark homes, dear living and lost work are one hardship felt four ways: each
    // turns its share of those still backing the government, so no one is counted twice.
    // Relief pays households for dear living and lost work; it cannot put food on shelves or power in the grid.
    const covered = lived.relief[h];
    const hungry = P.costHunger * (1 - prev.foodMet[r]), dark = P.costEnergy * (1 - prev.energyMet[r]), idle = P.costWork * (1 - util) * (1 - covered);
    const dear = living * (1 - covered);
    const felt = 1 - (1 - hungry) * (1 - dark) * (1 - dear) * (1 - idle);
    const sum = hungry + dark + dear + idle, k = sum > 0 ? (lived.blame[h] * felt) / sum : 0;
    target += pick.pull(-k * hungry, packLimit(LIMIT.hunger, r))
      + pick.pull(-k * dark, energyWhy)
      + pick.pull(-k * dear, packLimit(LIMIT.price, r * GOODS + dearest))
      + pick.pull(-k * idle, packLimit(LIMIT.idle, r))
      + pick.pull(-lived.tax[h], packLimit(LIMIT.tax, h))
      + pick.pull(-lived.prices[h], packLimit(LIMIT.debt, h))
      + pick.pull(P.reliefGain * covered, packLimit(LIMIT.relief, h))
      + pick.pull(-P.crackdownCost * setting(s, h, SETTING.crackdown), packLimit(LIMIT.crackdown, h));
  }
  relax(s, r, pp, KIND.backing, target, tau, rx);
  // Loyalty has no law of its own: who people feel they belong to changes over generations, not in a
  // war's span, so it moves only with the people who hold it.
}

/** The largest pull on a belief today, the cause its change records. Less than half a point is noise: the belief is drifting back to where polls put it. */
const pick = {
  most: 0.005,
  limit: -1,
  reset() { this.most = 0.005; this.limit = -1; },
  pull(v: number, limit: number): number {
    const a = v < 0 ? -v : v;
    if (a > this.most) { this.most = a; this.limit = limit; }
    return v;
  },
};

function relax(s: State, r: number, pp: number, b: Belief, target: number, tau: number, rx: Reactions) {
  const m = s.amount[cell(r, b)] / pp, gap = Math.max(0, Math.min(1, target)) - m;
  // A belief already at its target needs no reaction.
  if (gap < 1e-6 && gap > -1e-6) return;
  rx.begin(LAW.opinion, r, (pp * gap) / tau,pick.limit >= 0 ? pick.limit : packLimit(LIMIT.polls, cell(r, b)));
  rx.term(cell(r, b), 1);
}
