import { type Params } from '../rules';
import {
  COMMIT, FORCE, FORCE_KINDS, GOOD, GOODS, KIND, MUNITIONS, SETTING, cell, commitment, debtYears, equipCell, forceCell, gdp0, goodKind, munitionKind, seatHolder,
  type EquipKind, type Geography, type State,
} from '../world';
import { EQUIP_LIST, KIT } from '../kit';
import { DEPENDENCE, EDGE_DEPENDENCE, MUNITION_DEFS } from '../goods';
import { LAW, LIMIT, packLimit, type Law, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { people, setting, willingToServe, workFactor, type GoodsDay } from './shared';
import { carryBeliefs } from '../beliefs';
import { CARRIER_OF, economyNeedShare, needShare, servedOutput } from '../users';
import { condition, exportOutputLost, gridShares, powerLoss, isBuilt, regionShare, restOf, restPower, siteSize, sizeIn, slotOf, standing, worstIn } from '../sites';

/**
 * Production and use. Each region makes output from its capacity, as far as its people, protests,
 * markets, grid and goods allow; farms, wells and mines, refineries and fabs make goods; industry,
 * homes and power plants use them up. The economy's use of a good, and a plant's fuel, are their
 * own reactions, so a shortage shows the next day as a share of need met rather than stopping
 * output outright: output then falls by each good's dependence on it, and the grid by the plants
 * left without fuel. Arms works make munitions.
 */
export function convertLaws(g: Geography, s: State, P: Params, prev: DayReport, report: DayReport, rx: Reactions, day: GoodsDay) {
  const R = g.regions.length, O = g.owners.length, G = GOODS, gd = g.goods;
  // Output needs electricity from the plants of its supply network, as yesterday drew and fuelled them.
  // Plants built since the snapshot share its demand with the rest, so each burns less.
  const grid = day.grid, gridWorst = new Int32Array(R), load = new Float64Array(R);
  gridShares(g, s, prev.network, prev.burnMet, grid, gridWorst, load);
  // Refineries built since the snapshot share the nation's refining with the rest in the same way.
  const refineries = refineLoad(g, s);
  // A nation's trend output against the snapshot's: its capacity as it would stand undamaged (what
  // investment has built, counting what strikes wrecked) times the working-age people it still holds.
  // Its spending, wells, mines, refineries and plants keep pace with it.
  // Refineries run to the nation's use of fuel yesterday against 2024's, so its fuel exports keep their
  // share; refining grows with use, as Asia's has (guess).
  const working = new Float64Array(O), working0 = new Float64Array(O), fuelUse = new Float64Array(O);
  const built = new Float64Array(O), built0 = new Float64Array(O);
  for (let r = 0; r < R; r++) {
    if (s.holder[r] >= 0) fuelUse[s.holder[r]] += prev.need[r * G + GOOD.fuel];
    const o = g.homeOwner[r];
    if (o < 0) continue;
    working0[o] += g.regions[r].working0;
    built0[o] += g.regions[r].output0;
    built[o] += s.amount[cell(r, KIND.capacity)] + s.amount[cell(r, KIND.wrecked)];
    if (s.holder[r] === o) working[o] += s.amount[cell(r, KIND.working)];
  }
  for (let o = 0; o < O; o++) fuelUse[o] = gd.use0[o * G + GOOD.fuel] > 0 ? fuelUse[o] / gd.use0[o * G + GOOD.fuel] : 1;
  const labourOf = (o: number) => (working0[o] > 0 ? working[o] / working0[o] : 1);
  for (let o = 0; o < O; o++) day.trend[o] = (built0[o] > 0 ? built[o] / built0[o] : 1) * labourOf(o);
  const armsLive = new Float64Array(O);
  const ration = rationing(g, s, prev);
  for (let r = 0; r < R; r++) {
    const reg = g.regions[r];
    const o = s.holder[r];
    if (reg.kind !== 'land' || o < 0 || g.owners[o].depth !== 'deep' && reg.people0 === 0) continue;
    const pp = people(s, r);
    const labour = reg.working0 > 0 ? Math.min(1.2, s.amount[cell(r, KIND.working)] / reg.working0) : 0;
    // Workers on building sites are not at their usual jobs.
    const atWork = reg.working0 > 0 ? Math.min(1.2, Math.max(0, s.amount[cell(r, KIND.working)] - prev.builders[r]) / reg.working0) : 0;
    const strikes = workFactor(g, s, P, r);
    const exportsLost = exportOutputLost(g, P, report, o), exportFactor = 1 - exportsLost;
    const occupied = reg.people0 > 0 && g.owners[o].depth === 'deep' ? 1 : 0.5; // a foreign holder runs it at half
    const cap = s.amount[cell(r, KIND.capacity)];
    const net = prev.network[r] >= 0 ? prev.network[r] : r;
    const power = 1 - powerLoss(P, grid[net], exportsLost, s.rationed[net]);

    let limit = packLimit(LIMIT.capacity, r), worst = 1;
    if (atWork < worst) { worst = atWork; limit = packLimit(LIMIT.labour, r); }
    if (exportFactor < worst) { worst = exportFactor; limit = packLimit(LIMIT.exports, o); }
    if (strikes < worst) { worst = strikes; limit = packLimit(LIMIT.protest, r); }
    // The scarcest supply binds: the grid, or a good that industry ran short of yesterday.
    let supply = 1;
    if (power < supply && gridWorst[net] >= 0) {
      supply = power;
      const plant = g.sites[gridWorst[net]];
      const unfuelled = plant.good >= 0 && prev.burnMet[plant.region * G + plant.good] < condition(g, s, plant.id);
      report.gridWhy[r] = unfuelled ? packLimit(LIMIT.input, cell(plant.region, goodKind(plant.good))) : packLimit(LIMIT.site, plant.id);
      if (power < worst) { worst = power; limit = report.gridWhy[r]; }
    }
    for (let k = 0; k < G; k++) {
      const c = CARRIER_OF[k], met = prev.met[r * G + k];
      const f = c ? servedOutput(c, met * needShare(c, exportsLost), met, exportsLost, goodRationed(g, prev, r, k)) : 1 - DEPENDENCE[k] * (1 - met);
      if (f >= supply) continue;
      supply = f;
      if (f < worst) { worst = f; limit = packLimit(LIMIT.input, cell(r, goodKind(k))); }
    }
    const edge = 1 - EDGE_DEPENDENCE.value * (1 - day.edgeMet[o]);
    if (edge < supply) {
      supply = edge;
      if (edge < worst) { worst = edge; limit = packLimit(LIMIT.edge, o); }
    }
    const rate = cap * atWork * strikes * exportFactor * occupied * supply;
    rx.begin(LAW.produce, r, rate, limit);
    rx.term(cell(seatHolder(g, o), KIND.money), setting(s, o, SETTING.taxRate));
    armsLive[o] += s.amount[cell(r, KIND.arms)] * power;

    // Goods made here. Farms need hands, and hungry people farm whatever they think of the government;
    // wells, mines and fabs keep pace with the nation's trend, less what the region has lost of its people.
    const nation = g.homeOwner[r] >= 0 ? g.homeOwner[r] : o;
    const hands = Math.min(1, labour / Math.max(1e-9, labourOf(nation)));
    const trend = day.trend[nation];
    const why = hands < 1 ? packLimit(LIMIT.labour, r) : packLimit(LIMIT.trend, nation);
    const farmHands = Math.min(1, labour / P.farmHands);
    farm(rx, day, ration, r, o, gd.made[r * G + GOOD.food] * farmHands * (1 + P.sowGain * s.sown[r]), farmHands < 1 ? packLimit(LIMIT.labour, r) : packLimit(LIMIT.capacity, r));
    // Wells and mines as one reaction: they draw on nothing, so nothing rations them apart.
    const dug = trend * hands;
    if (dug > 0 && (gd.made[r * G + GOOD.crude] > 0 || gd.made[r * G + GOOD.gas] > 0 || gd.made[r * G + GOOD.coal] > 0)) {
      rx.begin(LAW.mine, r, dug, why);
      for (const k of MINED) {
        const x = gd.made[r * G + k];
        if (x <= 0) continue;
        rx.term(cell(r, goodKind(k)), x);
        day.made[o * G + k] += x * dug;
      }
    }
    make(rx, day, r, o, LAW.fab, GOOD.chips, gd.made[r * G + GOOD.chips] * trend * hands * occupied * power, power < 0.999 && gridWorst[net] >= 0 ? packLimit(LIMIT.site, gridWorst[net]) : why);
    const newRefinery = slotOf(g, r, 'refinery');
    if (gd.refine[r] > 0 || (newRefinery >= 0 && isBuilt(g, s, g.sites[newRefinery]))) {
      const sized = sizeIn(g, s, r, 'refinery');
      // Refineries run their share of the nation's crude by barrels a day standing; where no source
      // sizes a nation's refineries, they run its crude by people.
      const whole = regionShare(g, s, r, 'refinery');
      const runs = fuelUse[nation] * (sized > 0 ? gd.perBpd[nation] * sized * whole * refineries[nation] : gd.refine[r]);
      if (runs > 0) {
        rx.begin(LAW.refine, r, runs, whole < 0.999 ? packLimit(LIMIT.site, worstIn(g, s, r, 'refinery')) : packLimit(LIMIT.capacity, r));
        rx.term(cell(r, KIND.crude), -1);
        rx.term(cell(r, KIND.fuel), 1);
        day.need[r * G + GOOD.crude] += runs;
        day.made[o * G + GOOD.fuel] += runs;
      }
    }

    // Goods used here: people eat; industry and homes use fuel, gas, coal and chips; plants burn fuel.
    // As food grows dear people waste less of it, down to what they eat once its price has doubled.
    if (pp > 0) {
      const dear = Math.min(1, Math.max(0, prev.price[r * G + GOOD.food] / gd.price0[GOOD.food] - 1));
      const eat = pp * (1 - P.foodWaste * dear);
      rx.begin(LAW.eat, r, eat, dear > 0.01 ? packLimit(LIMIT.price, r * G + GOOD.food) : packLimit(LIMIT.capacity, r));
      rx.term(cell(r, KIND.food), -1);
      day.need[r * G + GOOD.food] += eat;
    }
    const newPlant = slotOf(g, r, 'power');
    // The economy's fuel, gas and coal go to its users at work: those idled by lost exports draw none.
    const working = cap * atWork * strikes * occupied;
    for (let k = GOOD.fuel; k < G; k++) {
      const c = CARRIER_OF[k];
      const economy = c ? working * economyNeedShare(c, exportsLost) : prev.output[r];
      const use = gd.perDollar[o * G + k] * economy + gd.perPerson[o * G + k] * pp;
      if (use > 0) {
        day.useRx[r * G + k] = rx.begin(LAW.use, r, use, packLimit(LIMIT.capacity, r));
        rx.term(cell(r, goodKind(k)), -1);
        day.need[r * G + k] += use;
      }
      const burn = gd.burn[r * G + k] > 0 || (newPlant >= 0 && g.sites[newPlant].good === k && isBuilt(g, s, g.sites[newPlant]))
        ? gd.burnPerMW[r * G + k] * plantsStanding(g, s, r, k) * trend * load[net] : 0;
      if (burn > 0) {
        day.burnRx[r * G + k] = rx.begin(LAW.burn, r, burn, packLimit(LIMIT.capacity, r));
        rx.term(cell(r, goodKind(k)), -1);
        day.need[r * G + k] += burn;
      }
    }
  }
  const war = report.shares;
  for (let o = 0; o < O; o++) {
    const extra = setting(s, o, SETTING.militaryBudget) - (g.owners[o].facts.militaryUsd?.value ?? 0) / 365;
    // Government spending keeps its share of the nation's trend output, so a growing economy does not
    // pile up a surplus and an ageing one does not sink into debt; a war or a blockade that cuts
    // output still leaves it to be paid.
    const spend = g.spend0[o] * day.trend[o] + Math.min(0, extra);
    if (spend > 0) {
      rx.begin(LAW.spend, seatHolder(g, o), spend, packLimit(LIMIT.trend, o));
      rx.term(cell(seatHolder(g, o), KIND.money), -1);
    }
    // Arms works make munitions at their peacetime pace for each of the snapshot's works standing with
    // power, so works lost make less and works built make more; the peacetime budget pays for the
    // snapshot's share. A nation whose works lie outside the map makes its share.
    const works = gd.arms0[o] > 0 ? armsLive[o] / gd.arms0[o] : 1;
    if (gd.armed[o]) {
      for (let m = 0; m < MUNITIONS; m++) {
        makeMunition(g, s, o, m, gd.munitionsMade[o * MUNITIONS + m] * works, 0, works < 0.999 ? packLimit(LIMIT.arms, o) : packLimit(LIMIT.trend, o), rx);
      }
    }
    if (extra > 0) raiseForces(g, s, P, o, extra, willingToServe(P, war[o * 3 + 1]), works, armsLive[o], rx);
    lift(g, s, o, rx);
    const debt = debtYears(g, s, o);
    if (debt > 0) {
      rx.begin(LAW.interest, seatHolder(g, o), (debt * gdp0(g, o) * (P.interestRate + P.riskPremium * debt)) / 365, packLimit(LIMIT.debt, o));
      rx.term(cell(seatHolder(g, o), KIND.money), -1);
    }
  }
}

/**
 * How far region r has moved from cutting every user of good k by the same share to rationing it by
 * user (users.ts servedOutput): from none at its 2024 price to whole once its price has doubled, the
 * same mark at which food goes on ration cards.
 */
const goodRationed = (g: Geography, prev: DayReport, r: number, k: number) =>
  Math.max(0, Math.min(1, prev.price[r * GOODS + k] / g.goods.price0[k] - 1));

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

/** MW of a region's plants burning a good that stand, by their condition, a plant built there among them. */
function plantsStanding(g: Geography, s: State, r: number, k: number): number {
  let mw = restPower(g, r, k);
  for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) {
    const site = g.sites[i];
    if (site.kind === 'power' && site.good === k) mw += site.size * condition(g, s, i);
  }
  const b = slotOf(g, r, 'power');
  if (b >= 0 && g.sites[b].good === k) mw += siteSize(g, s, g.sites[b]) * condition(g, s, b);
  return mw;
}

/**
 * Per nation: the share of its refineries' capacity each runs at, below 1 where refineries built
 * since the snapshot add to what its snapshot refineries could already refine. A refinery counts for
 * the nation whose people live where it stands.
 */
function refineLoad(g: Geography, s: State): Float64Array {
  const O = g.owners.length, base = new Float64Array(O), now = new Float64Array(O);
  for (const id of standing(g, s, 'refinery')) {
    const site = g.sites[id];
    const n = g.homeOwner[site.region] >= 0 ? g.homeOwner[site.region] : s.holder[site.region];
    if (n < 0) continue;
    base[n] += site.size;
    now[n] += siteSize(g, s, site) * condition(g, s, site.id);
  }
  for (let r = 0; r < g.regions.length; r++) {
    const rest = restOf(g, r, 'refinery'), n = g.homeOwner[r] >= 0 ? g.homeOwner[r] : s.holder[r];
    if (rest > 0 && n >= 0) { base[n] += rest; now[n] += rest; }
  }
  for (let o = 0; o < O; o++) now[o] = now[o] > base[o] && base[o] > 0 ? base[o] / now[o] : 1;
  return now;
}

/**
 * One munition made at the seat today, paying `usd` a unit beyond the peacetime budget. Guided rounds
 * draw their chips from the regions where the nation's arms works stand, in proportion to them.
 */
function makeMunition(g: Geography, s: State, o: number, m: number, rate: number, usd: number, limit: number, rx: Reactions) {
  if (!(rate > 0)) return;
  rx.begin(LAW.arms, seatHolder(g, o), rate, limit);
  rx.term(cell(seatHolder(g, o), munitionKind(m)), 1);
  if (usd > 0) rx.term(cell(seatHolder(g, o), KIND.money), -usd);
  const chips = (MUNITION_DEFS[m].chips.value * g.goods.munitionCost[m]) / g.goods.price0[GOOD.chips];
  if (chips <= 0) return;
  let works = 0;
  for (const r of g.goods.armsAt) if (s.holder[r] === o) works += s.amount[cell(r, KIND.arms)];
  if (works <= 0) return;
  for (const r of g.goods.armsAt) {
    const a = s.holder[r] === o ? s.amount[cell(r, KIND.arms)] : 0;
    if (a > 0) rx.term(cell(r, KIND.chips), (-chips * a) / works);
  }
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
 * munitions beyond the peacetime pace, then heavy equipment.
 */
function raiseForces(g: Geography, s: State, P: Params, o: number, extra: number, willing: number, works: number, armsLive: number, rx: Reactions) {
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
  const left = surgeMunitions(g, s, P, o, extra - rate, works, rx);
  makeKit(g, s, o, left, armsLive, rx);
}

/**
 * War money buys munitions beyond the peacetime pace, up to what the arms works can surge to,
 * shared across the kinds in proportion to what each extra would cost. Returns the money left.
 */
function surgeMunitions(g: Geography, s: State, P: Params, o: number, money: number, works: number, rx: Reactions): number {
  const gd = g.goods;
  if (money <= 0 || !gd.armed[o]) return money;
  let full = 0;
  for (let m = 0; m < MUNITIONS; m++) full += (P.munitionSurge - 1) * gd.munitionsMade[o * MUNITIONS + m] * works * gd.munitionCost[m];
  if (full <= 0) return money;
  const share = Math.min(1, money / full);
  for (let m = 0; m < MUNITIONS; m++) {
    const rate = (P.munitionSurge - 1) * gd.munitionsMade[o * MUNITIONS + m] * works * share;
    makeMunition(g, s, o, m, rate, gd.munitionCost[m], share < 1 ? packLimit(LIMIT.budget, o) : packLimit(LIMIT.arms, o), rx);
  }
  return money - full * share;
}

/**
 * War money left buys heavy equipment from the arms works in the nation's hands, up to what they can
 * make in a day with the power they have. The works make the kind the army is furthest short of
 * against its doctrine (KIT perThousand), and the new kit joins the forces at home where troops
 * stand. At the peacetime budget nothing is made: upkeep and replacement are already in that budget.
 */
function makeKit(g: Geography, s: State, o: number, money: number, works: number, rx: Reactions) {
  if (money <= 0 || works <= 0) return;
  let troops = 0, homeTroops = 0;
  const kit = [0, 0, 0];
  for (let r = 0; r < g.regions.length; r++) {
    const t = s.amount[forceCell(g, r, o, FORCE.troops)];
    troops += t;
    if (s.holder[r] === o && g.homeOwner[r] === o) homeTroops += t;
    for (const e of EQUIP_LIST) kit[e] += s.amount[equipCell(g, r, o, e)];
  }
  if (homeTroops <= 0) return;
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
    const t = s.amount[forceCell(g, r, o, FORCE.troops)];
    if (t > 0 && g.homeOwner[r] === o) rx.term(equipCell(g, r, o, short), t / homeTroops / KIT[short].cost.value);
  }
}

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

const MINED = [GOOD.crude, GOOD.gas, GOOD.coal];

/**
 * Where each network's harvest goes today. Once food in a network costs twice its 2024 price, the
 * state takes in each harvest and issues it to every region of the network by its people, as ration
 * cards do; until then each farm feeds its own region and the market spreads what is left over.
 */
interface Ration {
  /** Per region: the regions its harvest is shared over, or none while its network is not rationed. */
  readonly over: (number[] | null)[];
  /** Per region: its share of its network's people. */
  readonly share: Float64Array;
}

function rationing(g: Geography, s: State, prev: DayReport): Ration {
  const R = g.regions.length, gd = g.goods;
  const over: (number[] | null)[] = new Array(R).fill(null), share = new Float64Array(R);
  const members = new Map<number, number[]>(), total = new Map<number, number>();
  for (let r = 0; r < R; r++) {
    const c = prev.network[r];
    if (c < 0 || prev.price[r * GOODS + GOOD.food] < 2 * gd.price0[GOOD.food]) continue;
    const pp = people(s, r);
    if (!members.has(c)) { members.set(c, []); total.set(c, 0); }
    members.get(c)!.push(r);
    total.set(c, total.get(c)! + pp);
    share[r] = pp;
  }
  for (const [c, list] of members) {
    if (list.length < 2) continue;
    const t = total.get(c)!;
    for (const r of list) { over[r] = list; share[r] = t > 0 ? share[r] / t : 0; }
  }
  return { over, share };
}

function farm(rx: Reactions, day: GoodsDay, ration: Ration, r: number, o: number, amount: number, limit: number) {
  const over = ration.over[r];
  if (!over) return make(rx, day, r, o, LAW.farm, GOOD.food, amount, limit);
  if (!(amount > 0)) return;
  rx.begin(LAW.farm, r, amount, packLimit(LIMIT.network, over[0]));
  for (const m of over) if (ration.share[m] > 0) rx.term(cell(m, KIND.food), ration.share[m]);
  day.made[o * GOODS + GOOD.food] += amount;
}

function make(rx: Reactions, day: GoodsDay, r: number, o: number, law: Law, k: number, amount: number, limit: number) {
  if (!(amount > 0)) return;
  rx.begin(law, r, amount, limit);
  rx.term(cell(r, goodKind(k)), 1);
  day.made[o * GOODS + k] += amount;
}
