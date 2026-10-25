import { type Params } from '../rules';
import { EQUIP, EQUIP_KINDS, FORCE, FORCE_KINDS, KIND, cell, equipCell, forceCell, type Geography, type State } from '../world';
import { EQUIP_LIST, KIT } from '../kit';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import { enemyForcesAt, friendly } from './shared';
import { effectivePorts } from '../sites';

/**
 * Where each nation's forces in each region get their food and fuel today, and how much of it they got.
 * Indexed by region * owners + owner. A force on friendly ground draws on that ground; on enemy ground,
 * on the friendly region behind it; at sea, on a friendly port along the coast. Whatever reaches those
 * regions arrives through the supply network, so a blockade, a famine or a cut road reaches the army.
 */
export interface ArmySupply {
  /** The region drawn on, or -1 for a force out of reach of friendly ground. */
  readonly source: Int32Array;
  readonly food: Float64Array;
  readonly fuel: Float64Array;
  /** The part of `fuel` its armour, artillery and air defence burn. */
  readonly kitFuel: Float64Array;
  /** Per region: what all the forces drawing on it need today, so the network sends it there. */
  readonly foodAt: Float64Array;
  readonly fuelAt: Float64Array;
  /** The reaction drawing each force's supplies today, -1 if none. */
  readonly reaction: Int32Array;
}

export function createArmySupply(g: Geography): ArmySupply {
  const R = g.regions.length, n = R * g.owners.length;
  return {
    source: new Int32Array(n), food: new Float64Array(n), fuel: new Float64Array(n), kitFuel: new Float64Array(n),
    foodAt: new Float64Array(R), fuelAt: new Float64Array(R),
    reaction: new Int32Array(n),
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

/** Work out today's needs and where each force draws them from. Runs before the network moves stocks. */
export function planSupply(g: Geography, s: State, P: Params, sup: ArmySupply) {
  const O = g.owners.length, amount = s.amount;
  const forces = forceCell(g, 0, 0, FORCE.troops), kit0 = equipCell(g, 0, 0, EQUIP.armour);
  sup.foodAt.fill(0);
  sup.fuelAt.fill(0);
  sup.reaction.fill(-1);
  sup.source.fill(-1);
  sup.food.fill(0);
  sup.fuel.fill(0);
  sup.kitFuel.fill(0);
  for (let r = 0; r < g.regions.length; r++) {
    for (let o = 0; o < O; o++) {
      const i = r * O + o, c = forces + i * FORCE_KINDS;
      const troops = amount[c + FORCE.troops], ships = amount[c + FORCE.ships], planes = amount[c + FORCE.planes];
      const members = troops + ships + planes;
      if (members <= 0) continue;
      const tempo = enemyForcesAt(g, s, r, o) > 0 ? 1 : P.idleFuel;
      let kitFuel = 0;
      for (const e of EQUIP_LIST) kitFuel += amount[kit0 + i * EQUIP_KINDS + e] * KIT[e].fuel.value;
      sup.food[i] = members * P.foodPerMember;
      sup.kitFuel[i] = tempo * kitFuel;
      sup.fuel[i] = tempo * (troops * P.fuelPerSoldier + ships * P.fuelPerSailor + planes * P.fuelPerAirman) + sup.kitFuel[i];
      const src = sourceOf(g, s, r, o);
      sup.source[i] = src;
      if (src >= 0) { sup.foodAt[src] += sup.food[i]; sup.fuelAt[src] += sup.fuel[i]; }
    }
  }
}

/** Each supplied force draws its food and fuel from its source; when both run short, the scarcer binds. */
export function supplyLaws(g: Geography, sup: ArmySupply, rx: Reactions) {
  const O = g.owners.length;
  for (let i = 0; i < sup.source.length; i++) {
    const src = sup.source[i];
    if (src < 0) continue;
    sup.reaction[i] = rx.begin(LAW.supply, src, 1, packLimit(LIMIT.army, i % O));
    rx.term(cell(src, KIND.food), -sup.food[i]);
    rx.term(cell(src, KIND.fuel), -sup.fuel[i]);
  }
}

/**
 * After rationing: the share of its needs each force got, into `supplied`. A force short of supplies
 * still finds some: on land by living off the country, at sea from its replenishment ships. The
 * country feeds men and their trucks far better than it fuels heavy kit, so an armoured force cut
 * off runs dry first: the scarcer of food and fuel binds, as in its supply.
 */
export function readSupply(g: Geography, P: Params, sup: ArmySupply, rx: Reactions, supplied: Float64Array) {
  const O = g.owners.length;
  for (let i = 0; i < supplied.length; i++) {
    if (sup.food[i] <= 0) { supplied[i] = 1; continue; }
    const k = sup.reaction[i];
    const fuelFound = sup.fuel[i] > 0 ? P.forage + ((P.forageFuel - P.forage) * sup.kitFuel[i]) / sup.fuel[i] : P.forage;
    const floor = g.regions[Math.floor(i / O)].kind === 'sea' ? P.seaEndurance : Math.min(P.forage, fuelFound);
    supplied[i] = Math.max(floor, k >= 0 ? rx.rate[k] : 0);
  }
}
