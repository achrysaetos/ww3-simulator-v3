import { type Params } from '../rules';
import {
  COMMIT, EQUIP_KINDS, FORCE, FORCE_KINDS, FORM, FORM_KINDS, GOOD, GOODS, KIND, MAX_FORMATIONS, ROUNDS, SETTING, cell, commitment, debtYears, formCell, gdp0, goodKind, kitForm, seatHolder,
  type EquipKind, type FormKind, type Geography, type State,
} from '../world';
import { NAMING, addFormation, isForming, kitOf, mixIn, peopleOf } from '../formations';
import { KIT } from '../kit';
import { DEPENDENCE, MUNITION_CHIPS, shortageLoss } from '../goods';
import { LAW, LIMIT, packLimit, type Law, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { friendly, people, setting, willingToServe, workFactor, type GoodsDay } from './shared';
import { carryBeliefs } from '../beliefs';
import { condition, gridShares, powerLoss, isBuilt, regionShare, restOf, restPower, siteSize, sizeIn, slotOf, standing, worstIn } from '../sites';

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
    if (reg.kind !== 'land' || o < 0 || (!g.books[o] && reg.people0 === 0)) continue;
    const pp = people(s, r);
    const labour = reg.working0 > 0 ? Math.min(1.2, s.amount[cell(r, KIND.working)] / reg.working0) : 0;
    // Workers on building sites are not at their usual jobs.
    const atWork = reg.working0 > 0 ? Math.min(1.2, Math.max(0, s.amount[cell(r, KIND.working)] - prev.builders[r]) / reg.working0) : 0;
    const strikes = workFactor(g, s, P, r);
    const exportFactor = 1 - g.exportShare[o] * (1 - report.exportAccess[o]); // the value added in exports lost
    const occupied = reg.people0 > 0 && g.books[o] ? 1 : 0.5; // a foreign holder runs it at half
    const cap = s.amount[cell(r, KIND.capacity)];
    const net = prev.network[r] >= 0 ? prev.network[r] : r;
    const power = 1 - powerLoss(P, grid[net]);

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
      // A shortage costs at most the good's dependence, so a good that cannot bind is skipped.
      if (1 - DEPENDENCE[k] >= supply) continue;
      // A good dearer than normal is used as if that much shorter: firms buy normal / price of it.
      const met = prev.met[r * G + k], bought = gd.price0[k] / prev.price[r * G + k];
      const f = 1 - shortageLoss(DEPENDENCE[k], Math.min(met, bought));
      if (f >= supply) continue;
      supply = f;
      if (f < worst) { worst = f; limit = bought < met ? packLimit(LIMIT.price, r * G + k) : packLimit(LIMIT.input, cell(r, goodKind(k))); }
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
    const newPlant = slotOf(g, r, 'power'), newPlantGood = newPlant >= 0 && isBuilt(g, s, g.sites[newPlant]) ? g.sites[newPlant].good : -1;
    // The economy's fuel, gas, coal and chips go to the output still sold: makers idled by lost exports draw none.
    const economy = cap * atWork * strikes * occupied * exportFactor;
    for (let k = GOOD.fuel; k < G; k++) {
      const use = gd.perDollar[o * G + k] * economy + gd.perPerson[o * G + k] * pp;
      if (use > 0) {
        day.useRx[r * G + k] = rx.begin(LAW.use, r, use, packLimit(LIMIT.capacity, r));
        rx.term(cell(r, goodKind(k)), -1);
        day.need[r * G + k] += use;
      }
      const burn = gd.burn[r * G + k] > 0 || newPlantGood === k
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
    const relief = (setting(s, o, SETTING.relief) * gdp0(g, o) * day.trend[o]) / 365;
    if (relief > 0) {
      rx.begin(LAW.spend, seatHolder(g, o), relief, packLimit(LIMIT.relief, o));
      rx.term(cell(seatHolder(g, o), KIND.money), -1);
    }
    // Arms works make munitions at their peacetime pace for each of the snapshot's works standing with
    // power, so works lost make less and works built make more; the peacetime budget pays for the
    // snapshot's share. A nation whose works lie outside the map makes its share.
    const works = gd.arms0[o] > 0 ? armsLive[o] / gd.arms0[o] : 1;
    if (gd.armed[o]) makeMunitions(g, s, o, gd.munitionsMade[o] * works, 0, works < 0.999 ? packLimit(LIMIT.arms, o) : packLimit(LIMIT.trend, o), rx);
    if (extra > 0) raiseForces(g, s, P, o, extra, willingToServe(P, war[o * 3 + 1]), works, armsLive[o], rx, report);
    requisition(g, s, P, o, rx, report);
    raiseBattalions(g, s, P, o, rx);
    const debt = debtYears(g, s, o);
    if (debt > 0) {
      rx.begin(LAW.interest, seatHolder(g, o), (debt * gdp0(g, o) * (P.interestRate + P.riskPremium * debt)) / 365, packLimit(LIMIT.debt, o));
      rx.term(cell(seatHolder(g, o), KIND.money), -1);
    }
  }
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
 * US$ of munitions made today, paying `usd` a dollar beyond the peacetime budget. The rounds, at the
 * nation's peacetime mix, rearm its formations standing on ground its side holds: those below their
 * establishment of each kind, by how far below, or once none is, all of them by their establishment.
 * Their chips come from the regions where the nation's arms works stand, in proportion to them.
 */
function makeMunitions(g: Geography, s: State, o: number, rate: number, usd: number, limit: number, rx: Reactions) {
  if (!(rate > 0)) return;
  rx.begin(LAW.arms, seatHolder(g, o), rate, limit);
  const f = s.forms, O = g.owners.length, N = ROUNDS.length, forms: number[] = [];
  const short = new Float64Array(N), full = new Float64Array(N);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    const h = s.holder[f.region[i]];
    if (!f.alive[i] || f.owner[i] !== o || h < 0 || !friendly(s, O, o, h)) continue;
    forms.push(i);
    for (let n = 0; n < N; n++) { short[n] += shortOf(g, s, i, ROUNDS[n]); full[n] += f.kitFull[i * FORM_KINDS + ROUNDS[n]]; }
  }
  for (let n = 0; n < N; n++) {
    const k = ROUNDS[n], per = g.goods.roundsPerUsd[o * N + n], byShort = short[n] > 0, sum = byShort ? short[n] : full[n];
    if (!(per > 0) || sum <= 0) continue;
    for (const i of forms) {
      const w = byShort ? shortOf(g, s, i, k) : f.kitFull[i * FORM_KINDS + k];
      if (w > 0) rx.term(formCell(g, i, k), (per * w) / sum);
    }
  }
  if (usd > 0) rx.term(cell(seatHolder(g, o), KIND.money), -usd);
  const chips = MUNITION_CHIPS.value / g.goods.price0[GOOD.chips];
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
 * Battalions being raised (the raise order). Each day one still forming takes in a day's share of its
 * establishment from the nation's reservists while it stands in the town that raised it: they are that
 * town's working-age people, each called up, equipped and moved at the treasury's cost. It ends short
 * when the reservists run out.
 */
function raiseBattalions(g: Geography, s: State, P: Params, o: number, rx: Reactions) {
  const f = s.forms, seat = seatHolder(g, o);
  let left = reservistsLeft(g, s, P, o);
  for (let i = 0; i < MAX_FORMATIONS && left > 0; i++) {
    if (!f.alive[i] || f.owner[i] !== o || !isForming(s, i) || f.region[i] !== f.nameOf[i]) continue;
    const r = f.region[i], pace = f.full[i] / P.raiseDays, rate = Math.min(pace, left);
    left -= rate;
    rx.begin(LAW.raise, r, rate, rate < pace ? packLimit(LIMIT.reserves, o) : 0);
    rx.term(cell(seat, KIND.reservists), -1);
    rx.term(cell(seat, KIND.money), -P.reservistCostUsd);
    rx.term(formCell(g, i, FORM.people), 1);
    rx.term(cell(r, KIND.working), -1);
    carryBeliefs(rx, s, r, 1);
    mixIn(g, s, i, rate, P.reserveReadiness);
  }
}

/**
 * A nation at full war requisitions its civilian ships once (FormationDef atWar): each group joins its
 * forces where it lies, its crews and troop berths, as one reaction, and the day's words say so.
 */
function requisition(g: Geography, s: State, P: Params, o: number, rx: Reactions, report: DayReport) {
  if (s.requisitioned[o] >= 0 || commitment(s, g.owners.length, o) !== COMMIT.full) return;
  s.requisitioned[o] = s.day;
  g.formations.forEach((d, k) => {
    if (d.owner !== o || !d.atWar) return;
    const i = addFormation(g, s, o, d.atWar.region, d.arm, NAMING.def, k, P.reserveReadiness);
    s.forms.full[i] = d.atWar.people;
    s.forms.kitFull[i * FORM_KINDS + FORM.lift] = d.atWar.lift;
    rx.begin(LAW.requisition, d.atWar.region, 1, 0);
    rx.term(formCell(g, i, FORM.people), d.atWar.people);
    rx.term(formCell(g, i, FORM.lift), d.atWar.lift);
    report.words.push({ kind: 'requisition', owner: o, toward: o, def: k, at: d.atWar.region, berths: d.atWar.lift });
  });
}

/**
 * Military spending above the snapshot's budget raises forces. It calls up trained reservists
 * first, which is fast and cheap, then pays for new recruits in the services' current proportions.
 * Both join where each service already stands at home. Recruits are capped per day: soldiers take
 * months to train and ships and aircraft years to build, whatever the budget. What is left buys
 * munitions beyond the peacetime pace, then heavy equipment.
 */
function raiseForces(g: Geography, s: State, P: Params, o: number, extra: number, willing: number, works: number, armsLive: number, rx: Reactions, report: DayReport) {
  const cost = [P.troopCostUsd, P.shipCostUsd, P.planeCostUsd];
  const home = atHome(g, s, o), total = [0, 0, 0];
  for (const i of home) total[s.forms.arm[i]] += peopleOf(g, s, i);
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
    join(g, s, o, home, [1, 0, 0], callUp, P.reserveReadiness, rx);
    extra -= callUp * P.reservistCostUsd;
  }
  if (extra <= 0) return;

  // Dollars per new person, at the current mix of services.
  const perPerson = (total[0] * cost[0] + total[1] * cost[1] + total[2] * cost[2]) / personnel;
  const rate = Math.min(extra, willing * P.mobilisePerDay * g.personnel0[o] * perPerson);
  rx.begin(LAW.build, seatHolder(g, o), rate, rate < extra ? packLimit(willing < 1 ? LIMIT.draft : LIMIT.training, o) : packLimit(LIMIT.budget, o));
  rx.term(cell(seatHolder(g, o), KIND.money), -1);
  join(g, s, o, home, total.map((x) => x / personnel / perPerson), rate, P.recruitReadiness, rx);
  const left = surgeMunitions(g, s, P, o, extra - rate, works, rx);
  makeKit(g, s, o, home, left, armsLive, rx, report);
}

/** War money buys munitions beyond the peacetime pace, up to what the arms works can surge to. Returns the money left. */
function surgeMunitions(g: Geography, s: State, P: Params, o: number, money: number, works: number, rx: Reactions): number {
  if (money <= 0 || !g.goods.armed[o]) return money;
  const rate = Math.min(money, (P.munitionSurge - 1) * g.goods.munitionsMade[o] * works);
  makeMunitions(g, s, o, rate, 1, rate < money ? packLimit(LIMIT.arms, o) : packLimit(LIMIT.budget, o), rx);
  return money - Math.max(0, rate);
}

/**
 * War money left buys heavy equipment from the arms works in the nation's hands, up to what they can
 * make in a day with the power they have. The works make the kind the nation's will has set, else the
 * kind the army is furthest short of against its doctrine (KIT perThousand). The new kit goes to the
 * army formations at home furthest below their establishment of it, or, once none is, to all of them
 * by their people. At the peacetime budget nothing is made: upkeep and replacement are already in that budget.
 */
function makeKit(g: Geography, s: State, o: number, home: readonly number[], money: number, works: number, rx: Reactions, report: DayReport) {
  if (money <= 0 || works <= 0) return;
  const f = s.forms, kit = [0, 0, 0];
  let troops = 0;
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== o) continue;
    if (f.arm[i] === FORCE.troops) troops += peopleOf(g, s, i);
    for (let e = 0; e < EQUIP_KINDS; e++) kit[e] += kitOf(g, s, i, e as EquipKind);
  }
  const army = home.filter((i) => f.arm[i] === FORCE.troops && peopleOf(g, s, i) > 0);
  if (!army.length) return;
  let short: EquipKind = 0, least = Infinity;
  for (let e = 0; e < EQUIP_KINDS; e++) {
    const ratio = kit[e] / (troops * KIT[e as EquipKind].perThousand.value);
    if (ratio < least) { least = ratio; short = e as EquipKind; }
  }
  // The nation's will may set what the works make instead.
  if (s.makes[o] >= 0) short = s.makes[o] as EquipKind;
  const rate = Math.min(money, works);
  report.made[o * EQUIP_KINDS + short] += rate / KIT[short].cost.value;
  rx.begin(LAW.equip, seatHolder(g, o), rate, rate < money ? packLimit(LIMIT.arms, o) : packLimit(LIMIT.budget, o));
  rx.term(cell(seatHolder(g, o), KIND.money), -1);
  const k = kitForm(short), want = army.map((i) => shortOf(g, s, i, k));
  const weights = want.some((x) => x > 0) ? want : army.map((i) => peopleOf(g, s, i));
  const sum = weights.reduce((a, x) => a + x, 0);
  army.forEach((i, n) => { if (weights[n] > 0) rx.term(formCell(g, i, k), weights[n] / sum / KIT[short].cost.value); });
}

/** How far formation i is below its establishment of one kind. */
const shortOf = (g: Geography, s: State, i: number, k: FormKind) => Math.max(0, s.forms.kitFull[i * FORM_KINDS + k] - s.amount[formCell(g, i, k)]);

/** The nation's formations standing on home ground it holds, but for battalions still forming, which take in only their own reservists. */
function atHome(g: Geography, s: State, o: number): number[] {
  const f = s.forms, out: number[] = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    const r = f.region[i];
    if (f.alive[i] && f.owner[i] === o && s.holder[r] === o && g.homeOwner[r] === o && !isForming(s, i)) out.push(i);
  }
  return out;
}

/**
 * Terms adding `perUnit[arm]` people of each arm per unit of the reaction to the formations at home:
 * to those below their establishment, by how far below, or once none is, to all of the arm by their
 * people. The newcomers are working-age civilians drawn from every home region by its share of the
 * working-age people, and they pull their formations' readiness down.
 */
function join(g: Geography, s: State, o: number, home: readonly number[], perUnit: number[], rate: number, readiness: number, rx: Reactions) {
  const f = s.forms;
  let joining = 0;
  for (let arm = 0; arm < FORCE_KINDS; arm++) {
    if (!(perUnit[arm] > 0)) continue;
    const forms = home.filter((i) => f.arm[i] === arm && peopleOf(g, s, i) > 0);
    const want = forms.map((i) => Math.max(0, f.full[i] - peopleOf(g, s, i)));
    const weights = want.some((x) => x > 0) ? want : forms.map((i) => peopleOf(g, s, i));
    const sum = weights.reduce((a, x) => a + x, 0);
    if (sum <= 0) continue;
    forms.forEach((i, n) => {
      const share = (weights[n] / sum) * perUnit[arm];
      if (share <= 0) return;
      rx.term(formCell(g, i, FORM.people), share);
      mixIn(g, s, i, rate * share, readiness);
      joining += share;
    });
  }
  let working = 0;
  for (let r = 0; r < g.regions.length; r++) if (s.holder[r] === o && g.homeOwner[r] === o) working += s.amount[cell(r, KIND.working)];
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
