import { type Params } from '../rules';
import { FORCE_KINDS, KIND, SETTING, cell, forceCell, seatHolder, type Geography, type State } from '../world';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { debtYears, gdp0, moodPer, people, setting } from './shared';

export function convertLaws(g: Geography, s: State, P: Params, prev: DayReport, report: DayReport, rx: Reactions) {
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
    const extra = setting(s, o, SETTING.militaryBudget) - (g.owners[o].facts.militaryUsd?.value ?? 0) / 365;
    const spend = g.spend0[o] + Math.min(0, extra);
    if (spend > 0) {
      rx.begin(LAW.spend, seatHolder(g, o), spend, packLimit(LIMIT.trend, o));
      rx.term(cell(seatHolder(g, o), KIND.money), -1);
    }
    if (extra > 0) raiseForces(g, s, P, o, extra, rx);
    // Only nations modelled whole have a treasury that balances; a thin one's books are not kept.
    const debt = g.owners[o].depth === 'deep' ? debtYears(g, s, o) : 0;
    if (debt > 0) {
      rx.begin(LAW.interest, seatHolder(g, o), (debt * gdp0(g, o) * (P.interestRate + P.riskPremium * debt)) / 365, packLimit(LIMIT.debt, o));
      rx.term(cell(seatHolder(g, o), KIND.money), -1);
    }
  }
}

/**
 * Military spending above the snapshot's budget raises new forces, in the services' current
 * proportions, where each service already stands at home. Growth per day is capped: soldiers
 * take months to train and ships and aircraft years to build, whatever the budget.
 */
function raiseForces(g: Geography, s: State, P: Params, o: number, extra: number, rx: Reactions) {
  const cost = [P.troopCostUsd, P.shipCostUsd, P.planeCostUsd];
  const total = [0, 0, 0];
  for (let r = 0; r < g.regions.length; r++) {
    if (s.holder[r] !== o || g.homeOwner[r] !== o) continue;
    for (let f = 0; f < FORCE_KINDS; f++) total[f] += s.amount[forceCell(g, r, o, f as 0 | 1 | 2)];
  }
  const personnel = total[0] + total[1] + total[2];
  if (personnel <= 0) return;
  // Dollars per new person, at the current mix of services.
  const perPerson = (total[0] * cost[0] + total[1] * cost[1] + total[2] * cost[2]) / personnel;
  const capped = P.mobilisePerDay * personnel * perPerson;
  const rate = Math.min(extra, capped);
  rx.begin(LAW.build, seatHolder(g, o), rate, rate < extra ? packLimit(LIMIT.training, o) : packLimit(LIMIT.budget, o));
  rx.term(cell(seatHolder(g, o), KIND.money), -1);
  for (let r = 0; r < g.regions.length; r++) {
    if (s.holder[r] !== o || g.homeOwner[r] !== o) continue;
    for (let f = 0; f < FORCE_KINDS; f++) {
      const here = s.amount[forceCell(g, r, o, f as 0 | 1 | 2)];
      if (here > 0) rx.term(forceCell(g, r, o, f as 0 | 1 | 2), here / personnel / perPerson);
    }
    // Recruits arrive green: they pull the region's readiness down by their share.
    const here = s.amount[forceCell(g, r, o, 0)] + s.amount[forceCell(g, r, o, 1)] + s.amount[forceCell(g, r, o, 2)];
    const added = (rate * here) / personnel / perPerson;
    const i = r * g.owners.length + o;
    if (here + added > 0) s.readiness[i] = (s.readiness[i] * here + P.recruitReadiness * added) / (here + added);
  }
}
