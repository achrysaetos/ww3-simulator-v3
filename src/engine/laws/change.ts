import { type Params } from '../rules';
import { KIND, SETTING, cell, debtYears, type Geography, type State } from '../world';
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
    const trend = nation >= 0 ? g.popTrend[nation] : 0;
    const dPeople = pp * trend - pp * P.famine * hunger ** P.famineCurve;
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
