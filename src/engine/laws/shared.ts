import { type Params } from '../rules';
import { KIND, SETTINGS, STANCE, cell, forceCell, seatHolder, type Geography, type State } from '../world';

export const people = (s: State, r: number) => s.amount[cell(r, KIND.people)];
export const moodPer = (s: State, r: number) => {
  const pp = people(s, r);
  return pp > 0 ? s.amount[cell(r, KIND.mood)] / pp : 0;
};
export const setting = (s: State, o: number, k: number) => s.setting[o * SETTINGS + k];
/** A nation's yearly output in the snapshot, the yardstick for its debt. */
export const gdp0 = (g: Geography, o: number) => (g.revenueShare[o] > 0 ? (g.spend0[o] * 365) / g.revenueShare[o] : 0);
/** What a nation owes, in years of its snapshot output; 0 while its treasury is in credit. */
export function debtYears(g: Geography, s: State, o: number): number {
  const y = gdp0(g, o), money = s.amount[cell(seatHolder(g, o), KIND.money)];
  return y > 0 && money < 0 ? -money / y : 0;
}
export const atWar = (s: State, O: number, a: number, b: number) => s.stance[a * O + b] === STANCE.war;
export const friendly = (s: State, O: number, a: number, b: number) => a === b || s.stance[a * O + b] === STANCE.ally;

export function inNationAtWar(s: State, O: number, o: number): boolean {
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) return true;
  return false;
}

export function forceTotal(g: Geography, s: State, r: number, o: number) {
  const c = forceCell(g, r, o, 0);
  return s.amount[c] + s.amount[c + 1] + s.amount[c + 2];
}

export function strengthOf(g: Geography, s: State, P: Params, r: number, o: number): number {
  const c = forceCell(g, r, o, 0);
  const raw = s.amount[c] + P.shipWeight * s.amount[c + 1] + P.planeWeight * s.amount[c + 2];
  return raw * g.quality[o] * s.readiness[r * g.owners.length + o];
}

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
