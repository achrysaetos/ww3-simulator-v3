import { type Params } from '../rules';
import { COHORTS, COHORT_YEARS, KIND, SETTING, cell, debtYears, type Geography, type State } from '../world';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { inNationAtWar, isOccupied, moodPer, people, setting } from './shared';

export function changeLaws(g: Geography, s: State, P: Params, prev: DayReport, rx: Reactions) {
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
    const starving = P.famine * hunger ** P.famineCurve;
    const why = hunger > 0.01 ? packLimit(LIMIT.hunger, r) : packLimit(LIMIT.trend, o);
    // Births, deaths and growing older as one reaction: each age group gains those growing into it
    // and loses its dead and those growing out of it.
    rx.begin(LAW.people, r, 1, why);
    let net = 0;
    COHORTS.forEach((k, c) => {
      const n = s.amount[cell(r, k)];
      const born = c === 0 && nation >= 0 ? pp * g.birthRate[nation] : 0;
      const died = n * ((nation >= 0 ? g.deathRate[nation * COHORTS.length + c] : 0) + starving);
      const grownIn = c > 0 ? s.amount[cell(r, COHORTS[c - 1])] / (365 * COHORT_YEARS[c - 1]) : 0;
      const grownOut = c + 1 < COHORTS.length ? n / (365 * COHORT_YEARS[c]) : 0;
      rx.term(cell(r, k), born - died + grownIn - grownOut);
      net += born - died;
    });
    rx.term(cell(r, KIND.mood), net * m);

    const cap = s.amount[cell(r, KIND.capacity)];
    if (nation >= 0 && cap > 0) {
      rx.begin(LAW.trend, r, cap * g.outputTrend[nation], packLimit(LIMIT.trend, nation));
      rx.term(cell(r, KIND.capacity), 1);
    }

    const out0 = s.amount[cell(r, KIND.capacity)];
    // Work lost to disruption, not to an ageing workforce: output against what its people could make.
    const able = out0 * Math.min(1.2, reg.working0 > 0 ? s.amount[cell(r, KIND.working)] / reg.working0 : 1);
    const util = able > 0 ? Math.min(1, prev.output[r] / able) : 1;
    const foreign = reg.people0 > 0 && g.owners[o].depth !== 'deep' || isOccupied(g, s, r);
    const war = inNationAtWar(s, O, o) ? 1 : 0;
    // A nation's own people feel its taxes and, once lenders balk, the prices its printed money raises.
    const tax = nation >= 0 && !foreign && g.revenueShare[o] > 0 ? P.moodTax * Math.max(0, setting(s, o, SETTING.taxRate) / g.revenueShare[o] - 1) : 0;
    const prices = nation >= 0 && !foreign ? P.moodDebt * Math.max(0, debtYears(g, s, o) - P.debtTolerance) : 0;
    let target = P.moodBase - P.moodFood * hunger - P.moodEnergy * (1 - prev.energyMet[r]) -
      P.moodWork_ * (1 - util) - (foreign ? P.moodOccupied : 0) - P.moodWar * war - tax - prices;
    target = Math.max(0, Math.min(1, target));
    let limit = packLimit(LIMIT.trend, o), biggest = 0;
    const consider = (v: number, l: number) => { if (v > biggest) { biggest = v; limit = l; } };
    consider(P.moodFood * hunger, packLimit(LIMIT.hunger, r));
    consider(P.moodEnergy * (1 - prev.energyMet[r]), packLimit(LIMIT.input, cell(r, KIND.energy)));
    consider(P.moodWork_ * (1 - util), packLimit(LIMIT.capacity, r));
    if (foreign) consider(P.moodOccupied, packLimit(LIMIT.occupied, r));
    if (war) consider(P.moodWar, packLimit(LIMIT.war, o));
    consider(tax, packLimit(LIMIT.tax, o));
    consider(prices, packLimit(LIMIT.debt, o));
    rx.begin(LAW.mood, r, (pp * (target - m)) / P.moodTauDays, limit);
    rx.term(cell(r, KIND.mood), 1);
  }
}
