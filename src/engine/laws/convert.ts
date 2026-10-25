import { type Params } from '../rules';
import { COMMIT, FORCE, FORCE_KINDS, KIND, SETTING, cell, commitment, debtYears, equipCell, forceCell, gdp0, seatHolder, type EquipKind, type Geography, type State } from '../world';
import { EQUIP_LIST, KIT } from '../kit';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { people, setting, willingToServe, workFactor } from './shared';
import { carryBeliefs, nationalShares } from '../beliefs';
import { gridShares, nationShares } from '../sites';

export function convertLaws(g: Geography, s: State, P: Params, prev: DayReport, report: DayReport, rx: Reactions) {
  const R = g.regions.length;
  // Output needs electricity from the plants of its supply network (as yesterday drew it), and the
  // oil share of the energy a nation produces passes through its refineries.
  const grid = new Float64Array(R), gridWorst = new Int32Array(R);
  gridShares(g, s, prev.network, grid, gridWorst);
  const refined = new Float64Array(g.owners.length), refineryWorst = new Int32Array(g.owners.length);
  nationShares(g, s, 'refinery', refined, refineryWorst);
  for (let r = 0; r < R; r++) {
    const reg = g.regions[r];
    const o = s.holder[r];
    if (reg.kind !== 'land' || o < 0 || g.owners[o].depth !== 'deep' && reg.people0 === 0) continue;
    const pp = people(s, r);
    const labour = reg.working0 > 0 ? Math.min(1.2, s.amount[cell(r, KIND.working)] / reg.working0) : 0;
    const strikes = workFactor(g, s, P, r);
    const exportFactor = 1 - g.exportShare[o] * (1 - report.exportAccess[o]);
    const occupied = reg.people0 > 0 && g.owners[o].depth === 'deep' ? 1 : 0.5; // a foreign holder runs it at half
    const cap = s.amount[cell(r, KIND.capacity)];
    const net = prev.network[r] >= 0 ? prev.network[r] : r;
    const power = 1 - P.powerDependence * (1 - grid[net]);

    let limit = packLimit(LIMIT.capacity, r), worst = 1;
    if (labour < worst) { worst = labour; limit = packLimit(LIMIT.labour, r); }
    if (exportFactor < worst) { worst = exportFactor; limit = packLimit(LIMIT.exports, o); }
    if (strikes < worst) { worst = strikes; limit = packLimit(LIMIT.protest, r); }
    if (power < worst && gridWorst[net] >= 0) { worst = power; limit = packLimit(LIMIT.site, gridWorst[net]); }
    const rate = cap * labour * strikes * exportFactor * occupied * power;
    rx.begin(LAW.produce, r, rate, limit);
    rx.term(cell(r, KIND.energy), -g.energyPerDollar[o]);
    rx.term(cell(seatHolder(g, o), KIND.money), setting(s, o, SETTING.taxRate));

    const farmRate = g.farm[r] * Math.min(1, labour) * strikes;
    if (farmRate > 0) {
      rx.begin(LAW.farm, r, farmRate, labour < 1 ? packLimit(LIMIT.labour, r) : packLimit(LIMIT.capacity, r));
      rx.term(cell(r, KIND.food), 1);
    }
    const refining = 1 - P.oilShare * (1 - refined[o]);
    const mineRate = g.mine[r] * Math.min(1, labour) * refining;
    if (mineRate > 0) {
      const why = refining < Math.min(1, labour) && refineryWorst[o] >= 0 ? packLimit(LIMIT.site, refineryWorst[o])
        : labour < 1 ? packLimit(LIMIT.labour, r) : packLimit(LIMIT.capacity, r);
      rx.begin(LAW.mine, r, mineRate, why);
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
  const working = new Float64Array(g.owners.length), working0 = new Float64Array(g.owners.length);
  for (let r = 0; r < R; r++) {
    const o = g.homeOwner[r];
    if (o < 0) continue;
    working0[o] += g.regions[r].working0;
    if (s.holder[r] === o) working[o] += s.amount[cell(r, KIND.working)];
  }
  const war = nationalShares(g, s);
  for (let o = 0; o < g.owners.length; o++) {
    const extra = setting(s, o, SETTING.militaryBudget) - (g.owners[o].facts.militaryUsd?.value ?? 0) / 365;
    // Government spending keeps its share of the nation's trend output, output per worker times the
    // working-age people it still holds, so a growing economy does not pile up a surplus and an
    // ageing one does not sink into debt; a war or a blockade that cuts output still leaves it to be paid.
    const trend = working0[o] > 0 ? Math.exp(g.outputTrend[o] * s.day) * working[o] / working0[o] : Math.exp(g.outputTrend[o] * s.day);
    const spend = g.spend0[o] * trend + Math.min(0, extra);
    if (spend > 0) {
      rx.begin(LAW.spend, seatHolder(g, o), spend, packLimit(LIMIT.trend, o));
      rx.term(cell(seatHolder(g, o), KIND.money), -1);
    }
    if (extra > 0) raiseForces(g, s, P, o, extra, willingToServe(P, war[o * 3 + 1]), rx);
    lift(g, s, o, rx);
    const debt = debtYears(g, s, o);
    if (debt > 0) {
      rx.begin(LAW.interest, seatHolder(g, o), (debt * gdp0(g, o) * (P.interestRate + P.riskPremium * debt)) / 365, packLimit(LIMIT.debt, o));
      rx.term(cell(seatHolder(g, o), KIND.money), -1);
    }
  }
}

/** guess: readiness of forces arriving from outside the map, trained units that have just crossed an ocean. */
const LIFT_READINESS = 0.8;

/**
 * An overseas power fighting a war in full sends the forces it holds outside the map to its arrival
 * region, as fast as sea and air lift carry them, split between the services as its facts say.
 */
function lift(g: Geography, s: State, o: number, rx: Reactions) {
  const f = g.owners[o].facts;
  if (!f.reinforcements || !f.arrivalRegion || commitment(s, g.owners.length, o) !== COMMIT.full) return;
  const pool = cell(seatHolder(g, o), KIND.reservists);
  const rate = Math.min(f.liftPerDay?.value ?? 0, s.amount[pool]);
  if (rate <= 0) return;
  const at = f.arrivalRegion.value, troops = f.liftTroops?.value ?? 0, ships = f.liftShips?.value ?? 0;
  const share = [troops, ships, Math.max(0, 1 - troops - ships)];
  rx.begin(LAW.lift, at, rate, packLimit(LIMIT.war, o));
  rx.term(pool, -1);
  let here = 0;
  for (let k = 0; k < FORCE_KINDS; k++) {
    here += s.amount[forceCell(g, at, o, k as 0 | 1 | 2)];
    if (share[k] > 0) rx.term(forceCell(g, at, o, k as 0 | 1 | 2), share[k]);
  }
  const i = at * g.owners.length + o;
  s.readiness[i] = (s.readiness[i] * here + LIFT_READINESS * rate) / (here + rate);
}

/** Reservists a nation can still call up: those it can arm, less those already serving. The rest of the paper reserve has no kit. */
export function reservistsLeft(g: Geography, s: State, P: Params, o: number): number {
  const paper = g.owners[o].facts.reservists?.value ?? 0;
  return Math.max(0, s.amount[cell(seatHolder(g, o), KIND.reservists)] - (1 - P.reserveKit) * paper);
}

/**
 * Military spending above the snapshot's budget raises forces. It calls up trained reservists
 * first, which is fast and cheap, then pays for new recruits in the services' current proportions.
 * Both join where each service already stands at home. Recruits are capped per day: soldiers take
 * months to train and ships and aircraft years to build, whatever the budget. What is left buys
 * heavy equipment.
 */
function raiseForces(g: Geography, s: State, P: Params, o: number, extra: number, willing: number, rx: Reactions) {
  const cost = [P.troopCostUsd, P.shipCostUsd, P.planeCostUsd];
  const total = [0, 0, 0];
  for (let r = 0; r < g.regions.length; r++) {
    if (s.holder[r] !== o || g.homeOwner[r] !== o) continue;
    for (let f = 0; f < FORCE_KINDS; f++) total[f] += s.amount[forceCell(g, r, o, f as 0 | 1 | 2)];
  }
  const personnel = total[0] + total[1] + total[2];
  if (personnel <= 0) return;

  const pool = cell(seatHolder(g, o), KIND.reservists);
  // The reservists a nation can arm report over callUpDays, at an even pace, as far as the budget allows.
  const paper = g.owners[o].facts.reservists?.value ?? 0;
  const pace = (willing * P.reserveKit * paper) / P.callUpDays;
  const callUp = Math.min(reservistsLeft(g, s, P, o), pace, extra / P.reservistCostUsd);
  if (callUp > 0 && total[0] > 0) {
    const why = callUp * P.reservistCostUsd >= extra ? LIMIT.budget : willing < 1 && callUp === pace ? LIMIT.draft : LIMIT.reserves;
    rx.begin(LAW.callUp, seatHolder(g, o), callUp, packLimit(why, o));
    rx.term(cell(seatHolder(g, o), KIND.money), -P.reservistCostUsd);
    rx.term(pool, -1);
    join(g, s, o, [1, 0, 0], total, callUp, P.reserveReadiness, rx);
    extra -= callUp * P.reservistCostUsd;
  }
  if (extra <= 0) return;

  // Dollars per new person, at the current mix of services.
  const perPerson = (total[0] * cost[0] + total[1] * cost[1] + total[2] * cost[2]) / personnel;
  const rate = Math.min(extra, willing * P.mobilisePerDay * g.personnel0[o] * perPerson);
  rx.begin(LAW.build, seatHolder(g, o), rate, rate < extra ? packLimit(willing < 1 ? LIMIT.draft : LIMIT.training, o) : packLimit(LIMIT.budget, o));
  rx.term(cell(seatHolder(g, o), KIND.money), -1);
  join(g, s, o, total.map((x) => x / personnel / perPerson), total, rate, P.recruitReadiness, rx);
  makeKit(g, s, o, extra - rate, rx);
}

/**
 * War money left after raising forces buys heavy equipment from the arms works in the nation's hands,
 * up to what they can make in a day, each drawing the energy its output needs. The works make the
 * kind the army is furthest short of against its doctrine (KIT perThousand), and the new kit joins
 * the forces at home where troops stand. A works with no energy in store makes nothing that day.
 * At the peacetime budget nothing is made: upkeep and replacement are already in that budget.
 */
function makeKit(g: Geography, s: State, o: number, money: number, rx: Reactions) {
  if (money <= 0) return;
  let troops = 0, homeTroops = 0, works = 0;
  const kit = [0, 0, 0];
  for (let r = 0; r < g.regions.length; r++) {
    const t = s.amount[forceCell(g, r, o, FORCE.troops)];
    troops += t;
    if (s.holder[r] === o && g.homeOwner[r] === o) homeTroops += t;
    for (const e of EQUIP_LIST) kit[e] += s.amount[equipCell(g, r, o, e)];
    if (s.holder[r] === o && powered(g, s, r, o)) works += s.amount[cell(r, KIND.arms)];
  }
  if (works <= 0 || homeTroops <= 0) return;
  let short: EquipKind = EQUIP_LIST[0], least = Infinity;
  for (const e of EQUIP_LIST) {
    const ratio = kit[e] / (troops * KIT[e].perThousand.value);
    if (ratio < least) { least = ratio; short = e; }
  }
  const rate = Math.min(money, works);
  rx.begin(LAW.equip, seatHolder(g, o), rate, rate < money ? packLimit(LIMIT.arms, o) : packLimit(LIMIT.budget, o));
  rx.term(cell(seatHolder(g, o), KIND.money), -1);
  for (let r = 0; r < g.regions.length; r++) {
    if (s.holder[r] !== o) continue;
    const arms = s.amount[cell(r, KIND.arms)];
    if (arms > 0 && powered(g, s, r, o)) rx.term(cell(r, KIND.energy), (-arms / works) * g.energyPerDollar[o]);
    const t = s.amount[forceCell(g, r, o, FORCE.troops)];
    if (t > 0 && g.homeOwner[r] === o) rx.term(equipCell(g, r, o, short), t / homeTroops / KIT[short].cost.value);
  }
}

/** An arms works runs today only with a day's energy for its full output in store. */
const powered = (g: Geography, s: State, r: number, o: number) =>
  s.amount[cell(r, KIND.arms)] > 0 && s.amount[cell(r, KIND.energy)] >= s.amount[cell(r, KIND.arms)] * g.energyPerDollar[o];

/**
 * Terms adding `perUnit[f]` of each service per unit of the reaction, spread over home regions in
 * proportion to where that service stands. The newcomers are working-age civilians drawn from every
 * home region by its share of the working-age people, and they pull their forces' readiness down.
 */
function join(g: Geography, s: State, o: number, perUnit: number[], total: number[], rate: number, readiness: number, rx: Reactions) {
  let working = 0, joining = 0;
  for (let r = 0; r < g.regions.length; r++) {
    if (s.holder[r] !== o || g.homeOwner[r] !== o) continue;
    working += s.amount[cell(r, KIND.working)];
    let here = 0, added = 0;
    for (let f = 0; f < FORCE_KINDS; f++) {
      const c = forceCell(g, r, o, f as 0 | 1 | 2), x = s.amount[c];
      here += x;
      if (x <= 0 || total[f] <= 0) continue;
      const share = (x / total[f]) * perUnit[f];
      rx.term(c, share);
      joining += share;
      added += rate * share;
    }
    const i = r * g.owners.length + o;
    if (here + added > 0) s.readiness[i] = (s.readiness[i] * here + readiness * added) / (here + added);
  }
  if (working <= 0 || joining <= 0) return;
  for (let r = 0; r < g.regions.length; r++) {
    if (s.holder[r] !== o || g.homeOwner[r] !== o) continue;
    const from = (joining * s.amount[cell(r, KIND.working)]) / working;
    if (from <= 0) continue;
    rx.term(cell(r, KIND.working), -from);
    carryBeliefs(rx, s, r, from);
  }
}
