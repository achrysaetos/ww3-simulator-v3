import { type Params } from '../rules';
import { KIND, SETTINGS, STANCE, equipCell, forceCell, peopleIn, shareOf, type Geography, type State } from '../world';
import { EQUIP_LIST, KIT } from '../kit';

export const people = peopleIn;
/**
 * Share of its work a region still does while protests and strikes spread against its government:
 * all of it while at least protestLine back the government, down to 1 - protestWork when no one
 * does. People under a foreign holder do not strike against their own government.
 */
export function workFactor(g: Geography, s: State, P: Params, r: number): number {
  if (s.holder[r] !== g.homeOwner[r]) return 1;
  return 1 - (P.protestWork * Math.max(0, P.protestLine - shareOf(s, r, KIND.backing))) / P.protestLine;
}

/** Share of the call-up that reports, given the share of the nation backing the war (-1 where it has no people). */
export const willingToServe = (P: Params, war: number) => (war < 0 ? 1 : Math.min(1, war / P.draftLine));
export const setting = (s: State, o: number, k: number) => s.setting[o * SETTINGS + k];
export const atWar = (s: State, O: number, a: number, b: number) => s.stance[a * O + b] === STANCE.war;
/** Trade stops between nations at war, and where either has stopped trading with the other. */
export const tradeCut = (s: State, O: number, a: number, b: number) =>
  s.stance[a * O + b] === STANCE.war || s.embargo[a * O + b] === 1 || s.embargo[b * O + a] === 1;
export const friendly = (s: State, O: number, a: number, b: number) => a === b || s.stance[a * O + b] === STANCE.ally;

export function inNationAtWar(s: State, O: number, o: number): boolean {
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) return true;
  return false;
}

export function forceTotal(g: Geography, s: State, r: number, o: number) {
  const c = forceCell(g, r, o, 0);
  return s.amount[c] + s.amount[c + 1] + s.amount[c + 2];
}

/**
 * Fighting strength one owner can bring to bear in a region, attacking or defending its own side's
 * ground. Only so many can fight at once: the front across a region is about as wide as the region,
 * and forces beyond what it holds wait their turn, so a bigger stack fights longer, not harder. On
 * land the troops fight with their kit, each weighed by the ground: defending infantry gains in
 * mountains and cities, armour loses in both, and a defender's artillery fires on ground it knows.
 * Kit fights only as far as the troops there can man it, and is fielded in the same share as they are.
 */
export function strengthOf(g: Geography, s: State, P: Params, r: number, o: number, defending = false): number {
  const c = forceCell(g, r, o, 0);
  const raw = fightingWeight(g, P, r, s.amount[c], s.amount[c + 1], s.amount[c + 2]);
  if (raw <= 0) return 0;
  const front = Math.min(raw, P.frontDensity * frontKm(g, r));
  const morale = g.quality[o] * s.readiness[r * g.owners.length + o];
  if (g.regions[r].kind === 'sea') return front * morale;
  const rugged = g.regions[r].rugged;
  const k0 = equipCell(g, r, o, 0);
  const hasKit = s.amount[k0] > 0 || s.amount[k0 + 1] > 0 || s.amount[k0 + 2] > 0;
  if (!hasKit && !defending) return front * morale;
  const urban = urbanFactor(g, P, r);
  let crews = 0, kit = 0;
  for (const e of EQUIP_LIST) {
    const n = s.amount[k0 + e];
    if (n <= 0) continue;
    const K = KIT[e];
    crews += n * K.crew.value;
    kit += n * K.firepower.value * (1 + (K.mountains.value - 1) * rugged) * urban ** K.urban.value * (defending ? K.defend.value : 1);
  }
  const manned = crews > raw ? raw / crews : 1;
  const troops = defending ? front * P.defenderBonus * urban * (1 + P.ruggedDefence * rugged) : front;
  return (troops + (front / raw) * manned * kit) * morale;
}

/** How much a region's buildings favour a defender street by street: 1 in open country, more in a dense city. */
export function urbanFactor(g: Geography, P: Params, r: number): number {
  const density = g.regions[r].people0 / Math.max(g.regions[r].areaKm2, 1);
  return 1 + P.urbanBonus * Math.max(0, Math.log10(density / P.urbanDensity));
}

/**
 * What a group of forces counts for in a fight in a region. Ground is held by troops; ships in port
 * and planes on the ground do not fight for it, and planes join a land battle only by striking. At
 * sea, ships and the planes over them fight.
 */
export function fightingWeight(g: Geography, P: Params, r: number, troops: number, ships: number, planes: number): number {
  return g.regions[r].kind === 'sea' ? P.shipWeight * ships + P.planeWeight * planes : troops;
}

/** Width of the front across a region, in km. */
export const frontKm = (g: Geography, r: number) => Math.sqrt(g.regions[r].areaKm2);

export function enemyStrength(g: Geography, s: State, P: Params, r: number, o: number): number {
  const O = g.owners.length;
  let e = 0;
  for (let b = 0; b < O; b++) if (b !== o && atWar(s, O, o, b)) e += strengthOf(g, s, P, r, b);
  return e;
}

export function enemyForcesAt(g: Geography, s: State, r: number, o: number): number {
  const O = g.owners.length;
  let e = 0;
  for (let b = 0; b < O; b++) if (atWar(s, O, o, b)) e += forceTotal(g, s, r, b);
  return e;
}

export function distanceKm(g: Geography, a: number, b: number): number {
  const ra = g.regions[a], rb = g.regions[b];
  return Math.hypot((ra.lon - rb.lon) * Math.cos((((ra.lat + rb.lat) / 2) * Math.PI) / 180), ra.lat - rb.lat) * 111;
}

export function linkBetween(g: Geography, a: number, b: number): number {
  for (let k = g.adjStart[a]; k < g.adjStart[a + 1]; k++) {
    const id = g.adjLink[k];
    const l = g.links[id];
    if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) return id;
  }
  return -1;
}

/** Held by someone other than the nation whose people live there. */
export function isOccupied(g: Geography, s: State, r: number): boolean {
  return g.homeOwner[r] >= 0 && s.holder[r] !== g.homeOwner[r];
}
