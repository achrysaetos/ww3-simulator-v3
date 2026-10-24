import { type Params } from '../rules';
import { KIND, SETTING, cell, seatHolder, type Geography, type State } from '../world';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { moodPer, people, setting } from './shared';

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
    const spend = g.spend0[o] + (setting(s, o, SETTING.militaryBudget) - (g.owners[o].facts.militaryUsd?.value ?? 0) / 365);
    if (spend <= 0) continue;
    rx.begin(LAW.spend, seatHolder(g, o), spend, packLimit(LIMIT.trend, o));
    rx.term(cell(seatHolder(g, o), KIND.money), -1);
  }
}
