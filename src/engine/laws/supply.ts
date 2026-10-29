import { type Params } from '../rules';
import { EQUIP_KINDS, FORM, KIND, MAX_FORMATIONS, cell, formCell, kitForm, type EquipKind, type Geography, type State } from '../world';
import { DEAD, peopleOf, type Tally } from '../formations';
import { KIT } from '../kit';
import { LAW, LIMIT, packLimit, unasked, type Reactions } from '../reactions';
import { enemyForcesAt, friendly, unrestIn } from './shared';
import { effectivePorts } from '../sites';

/**
 * Each formation carries its own food and fuel (world.ts FORM): it eats and burns from them every
 * day, and tops them up to `storeDays` of its needs from the friendly region it draws on. On friendly
 * ground that is the ground it stands on; on enemy ground, the friendly region behind it; at sea, a
 * friendly port along the coast. Whatever reaches those regions arrives through the supply network,
 * so a blockade, a famine or a cut road reaches the army once its stores run down. A formation out of
 * reach of friendly ground lives on its stores until they are gone. One standing where the map holds
 * no economy, an outside region or an off-map home, is supplied by its nation unseen and draws nothing.
 * Indexed by formation slot.
 */
export interface ArmySupply {
  /** The region its stores refill from today, or -1 out of reach of friendly ground. */
  readonly source: Int32Array;
  /** What it eats and burns today. */
  readonly food: Float64Array;
  readonly fuel: Float64Array;
  /** The part of `fuel` its armour, artillery and air defence burn. */
  readonly kitFuel: Float64Array;
  /** What its refill asks of its source today: today's use and what its stores are short of. */
  readonly foodIn: Float64Array;
  readonly fuelIn: Float64Array;
  /** Per region: what all the formations drawing on it ask today, so the network sends it there. */
  readonly foodAt: Float64Array;
  readonly fuelAt: Float64Array;
  /** The share of today's use its stores held, -1 where it uses nothing. */
  readonly fed: Float64Array;
  /** Per (region, owner), scratch: what its formations eat today. */
  readonly eaten: Float64Array;
}

export function createArmySupply(g: Geography): ArmySupply {
  const R = g.regions.length, M = MAX_FORMATIONS;
  return {
    source: new Int32Array(M), food: new Float64Array(M), fuel: new Float64Array(M), kitFuel: new Float64Array(M),
    foodIn: new Float64Array(M), fuelIn: new Float64Array(M), foodAt: new Float64Array(R), fuelAt: new Float64Array(R), fed: new Float64Array(M), eaten: new Float64Array(R * g.owners.length),
  };
}

/** The friendly region a force at `r` draws on: `r` itself, or the neighbour with the most fuel; -1 if none. */
export function sourceOf(g: Geography, s: State, r: number, o: number): number {
  const O = g.owners.length;
  const ours = (x: number) => g.regions[x].kind === 'land' && s.holder[x] >= 0 && friendly(s, O, o, s.holder[x]);
  if (ours(r)) return r;
  let best = -1, most = -1;
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const link = g.links[g.adjLink[k]];
    const x = link.a === r ? link.b : link.a;
    // Over land from the friendly region behind the front; from the sea, only into a port.
    const reach = g.regions[r].kind === 'sea' ? link.kind === 'coast' && effectivePorts(g, s, x) > 0 : link.kind === 'land';
    if (!reach || !ours(x)) continue;
    const fuel = s.amount[cell(x, KIND.fuel)];
    if (fuel > most) { most = fuel; best = x; }
  }
  return best;
}

/** Person-days of food formation i eats a day. */
export const foodNeed = (g: Geography, s: State, P: Params, i: number) => peopleOf(g, s, i) * P.foodPerMember;

/** Barrels a day formation i's armour, artillery and air defence burn in battle. */
function kitFuelOf(g: Geography, s: State, i: number): number {
  let x = 0;
  for (let e = 0; e < EQUIP_KINDS; e++) x += s.amount[formCell(g, i, kitForm(e as EquipKind))] * KIT[e as EquipKind].fuel.value;
  return x;
}

/** Barrels of fuel formation i burns a day in battle, its people's and its kit's. */
export function fuelNeed(g: Geography, s: State, P: Params, i: number): number {
  const perPerson = [P.fuelPerSoldier, P.fuelPerSailor, P.fuelPerAirman][s.forms.arm[i]];
  return peopleOf(g, s, i) * perPerson + kitFuelOf(g, s, i);
}

/** Formation i's stores, full: outside the step, for the snapshot and for setting up a test. */
export function fillStore(g: Geography, s: State, P: Params, i: number) {
  s.amount[formCell(g, i, FORM.food)] = P.storeDays * foodNeed(g, s, P, i);
  s.amount[formCell(g, i, FORM.fuel)] = P.storeDays * fuelNeed(g, s, P, i);
}

/** Every formation starts with its stores full: the snapshot's units are supplied and at peace. */
export function fillStores(g: Geography, s: State, P: Params) {
  for (let i = 0; i < MAX_FORMATIONS; i++) if (s.forms.alive[i]) fillStore(g, s, P, i);
}

/**
 * Work out today's use, where each formation refills from and how much. Runs before the network moves
 * stocks, after regrouping: a formation folding into another today neither eats nor refills. Drawn
 * through an occupied district, the refill is cut by the share of the garrison it needs that it lacks.
 */
export function planSupply(g: Geography, s: State, t: Tally, P: Params, rx: Reactions, sup: ArmySupply) {
  const f = s.forms, a = s.amount;
  sup.foodAt.fill(0);
  sup.fuelAt.fill(0);
  sup.source.fill(-1);
  sup.food.fill(0);
  sup.fuel.fill(0);
  sup.kitFuel.fill(0);
  sup.foodIn.fill(0);
  sup.fuelIn.fill(0);
  // Formations standing together share a source and a tempo: worked out once per (region, owner).
  const places = new Map<number, { readonly src: number; readonly fighting: boolean; readonly through: number }>();
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || unasked(a, rx, formCell(g, i, FORM.people)) < DEAD) continue;
    const r = f.region[i], o = f.owner[i], ro = r * g.owners.length + o;
    // Beyond the map's economy, in a neighbour's outside region or a home, its nation supplies it unseen.
    if (g.regions[r].kind === 'outside' || g.regions[r].kind === 'home') continue;
    let place = places.get(ro);
    if (!place) {
      const src = sourceOf(g, s, r, o);
      places.set(ro, (place = { src, fighting: enemyForcesAt(g, s, t, r, o) > 0, through: src < 0 ? 0 : 1 - (unrestIn(g, s, P, src)?.short ?? 0) }));
    }
    const src = place.src, tempo = place.fighting ? 1 : P.idleFuel;
    const food = foodNeed(g, s, P, i), fuel = fuelNeed(g, s, P, i);
    sup.food[i] = food;
    sup.fuel[i] = tempo * fuel;
    sup.kitFuel[i] = tempo * kitFuelOf(g, s, i);
    sup.source[i] = src;
    if (src < 0) continue;
    sup.foodIn[i] = place.through * Math.max(0, P.storeDays * food - a[formCell(g, i, FORM.food)] + sup.food[i]);
    sup.fuelIn[i] = place.through * Math.max(0, P.storeDays * fuel - a[formCell(g, i, FORM.fuel)] + sup.fuel[i]);
    sup.foodAt[src] += sup.foodIn[i];
    sup.fuelAt[src] += sup.fuelIn[i];
  }
}

/**
 * Each formation eats and burns from its own stores, as far as they hold after today's earlier draws,
 * and refills each from its source, which rationing shares with everyone drawing there. When its
 * stores run short the scarcer of food and fuel binds.
 */
export function supplyLaws(g: Geography, s: State, sup: ArmySupply, rx: Reactions) {
  const f = s.forms, a = s.amount;
  sup.fed.fill(-1);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!(sup.food[i] > 0)) continue;
    const why = packLimit(LIMIT.army, f.owner[i]), food = formCell(g, i, FORM.food), fuel = formCell(g, i, FORM.fuel), src = sup.source[i];
    const ate = Math.min(sup.food[i], unasked(a, rx, food)), burnt = Math.min(sup.fuel[i], unasked(a, rx, fuel));
    sup.fed[i] = Math.min(ate / sup.food[i], sup.fuel[i] > 0 ? burnt / sup.fuel[i] : 1);
    rx.begin(LAW.supply, f.region[i], 1, why);
    if (ate > 0) rx.term(food, -ate);
    if (burnt > 0) rx.term(fuel, -burnt);
    if (src < 0) continue;
    if (sup.foodIn[i] > 0) {
      rx.begin(LAW.supply, src, sup.foodIn[i], why);
      rx.term(cell(src, KIND.food), -1);
      rx.term(food, 1);
    }
    if (sup.fuelIn[i] > 0) {
      rx.begin(LAW.supply, src, sup.fuelIn[i], why);
      rx.term(cell(src, KIND.fuel), -1);
      rx.term(fuel, 1);
    }
  }
}

/**
 * The share of its needs each (region, owner)'s formations got from their stores today, weighted by
 * what they eat, into `supplied`. A formation whose stores ran short still finds some: on land by
 * living off the country, at sea from its replenishment ships. The country feeds men and their trucks
 * far better than it fuels heavy kit, so an armoured force cut off runs dry first.
 */
export function readSupply(g: Geography, s: State, P: Params, sup: ArmySupply, supplied: Float64Array) {
  const f = s.forms, O = g.owners.length, eaten = sup.eaten;
  supplied.fill(0);
  eaten.fill(0);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (sup.fed[i] < 0) continue;
    const fuelFound = sup.fuel[i] > 0 ? P.forage + ((P.forageFuel - P.forage) * sup.kitFuel[i]) / sup.fuel[i] : P.forage;
    const floor = g.regions[f.region[i]].kind === 'sea' ? P.seaEndurance : Math.min(P.forage, fuelFound);
    const ro = f.region[i] * O + f.owner[i];
    supplied[ro] += sup.food[i] * Math.max(floor, sup.fed[i]);
    eaten[ro] += sup.food[i];
  }
  for (let ro = 0; ro < supplied.length; ro++) supplied[ro] = eaten[ro] > 0 ? supplied[ro] / eaten[ro] : 1;
}
