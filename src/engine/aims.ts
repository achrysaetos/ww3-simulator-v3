// What a nation wants, and what stands in its way. A nation's will sets one aim (take a district, or
// protect one); the obstacles are counted from what the nation has seen, never from the truth, so the
// player reads its own picture. One function per aim, in a table.

import { LOOK, believed, lastLook } from './knowledge';
import { seaStateIn } from './season';
import { distanceKm } from './laws/shared';
import { national } from './beliefs';
import { EQUIP, KIND, STANCE, type World } from './world';
import { TALLY, forcesAt, kitAt, type Tally } from './formations';
import type { Params } from './rules';
import type { Geography } from './world';

export const AIM = { none: 0, take: 1, protect: 2 } as const;
export type AimVerb = Exclude<keyof typeof AIM, 'none'>;
export const AIM_VERBS: readonly AimVerb[] = ['take', 'protect'];

/** Farthest a landing sails from its port, about the Taiwan Strait and its approaches. A guess. */
export const LANDING_KM = 450;
/** The season's share of a calm day's sea lift at or above which a landing sails: the crossing window (season.ts). */
export const LANDING_SEASON = 0.85;
/** How far ahead the weather is read for the next change of the crossing window, in days. */
const WEATHER_DAYS = 366;

/**
 * One thing between a nation and its aim, as it believes it to be: a count of the other side's, with
 * what the nation has to answer it (`against`, -1 where nothing answers it) and the age of the look it
 * rests on in days (-1 never seen); for the weather the days to the window's next change
 * and whether it is open now; and how many of its people back the government.
 */
export type Obstacle =
  | { readonly key: 'defenders'; readonly value: number; readonly against: number; readonly age: number; readonly overland: boolean }
  | { readonly key: 'warships' | 'airDefence' | 'threat'; readonly value: number; readonly against: number; readonly age: number }
  | { readonly key: 'weather'; readonly value: number; readonly open: boolean }
  | { readonly key: 'backing'; readonly value: number };

export interface Aim { readonly verb: AimVerb; readonly at: number }

/** A nation's aim, or null while it has none. */
export function aimOf(w: World, o: number): Aim | null {
  const v = w.state.aim[o];
  return v === AIM.none ? null : { verb: AIM_VERBS[v - 1], at: w.state.aimAt[o] };
}

/** Why an aim cannot be set there, or null where it can. */
export function aimRefusal(w: World, o: number, verb: AimVerb, at: number): string | null {
  const g = w.geo, s = w.state, r = g.regions[at];
  if (!r || r.kind !== 'land') return 'aims are set on land';
  if (verb === 'take' && s.holder[at] === o) return 'already yours';
  if (verb === 'take' && s.holder[at] >= 0 && s.stance[o * g.owners.length + s.holder[at]] === STANCE.ally) return 'held by an ally';
  if (verb === 'protect' && s.holder[at] !== o) return 'not yours to protect';
  return null;
}

/** What stands between the nation and its aim, at most four, in the order they are read. */
export function obstacles(w: World, t: Tally, P: Params, o: number, aim: Aim): Obstacle[] {
  return OBSTACLES[aim.verb](w, t, P, o, aim.at);
}

const OBSTACLES: Record<AimVerb, (w: World, t: Tally, P: Params, o: number, at: number) => Obstacle[]> = {
  /**
   * Taking ground: the troops holding it and beside it against what the nation can bring (its troops
   * next door, or what its ships in reach land at a time), the enemy's warships off it against its own,
   * the air defence there and beside it, and for a crossing the weather window.
   */
  take(w, tally, P, o, t) {
    const g = w.geo, s = w.state, e = s.holder[t], O = g.owners.length;
    const look = lastLook(w, o, t), age = look.how === LOOK.none ? -1 : s.day - look.day;
    const land = around(w, t).filter((n) => g.regions[n].kind === 'land');
    // Its approaches from the sea: the waters off it and off the enemy's ground beside it.
    const seas = [...new Set([t, ...land.filter((r) => s.holder[r] === e)].flatMap((r) => around(w, r).filter((z) => g.regions[z].kind === 'sea')))];
    const held = (r: number) => (e >= 0 ? believed(w, tally, o, r, e, TALLY.troops) : 0);
    const defenders = held(t) + land.filter((r) => s.holder[r] === e).reduce((a, r) => a + held(r), 0);
    const beside = land.filter((r) => s.holder[r] === o);
    // What answers the defenders: the nation's troops next door, else what its ships in reach land at a time.
    let against = beside.reduce((a, r) => a + forcesAt(tally, O, r, o, TALLY.troops), 0);
    if (!beside.length) {
      for (let r = 0; r < g.regions.length; r++) {
        if (g.regions[r].kind !== 'land' || s.holder[r] !== o || !g.regions[r].ports || distanceKm(g, r, t) > LANDING_KM) continue;
        against += Math.min(forcesAt(tally, O, r, o, TALLY.troops), forcesAt(tally, O, r, o, TALLY.sailors) * P.liftPerShip);
      }
    }
    const out: Obstacle[] = [{ key: 'defenders', value: defenders, against, age, overland: beside.length > 0 }];
    if (seas.length) {
      const theirs = e >= 0 ? seas.reduce((a, z) => a + believed(w, tally, o, z, e, TALLY.sailors), 0) : 0;
      out.push({ key: 'warships', value: theirs, against: seas.reduce((a, z) => a + forcesAt(tally, O, z, o, TALLY.sailors), 0), age });
    }
    const ad = e >= 0 ? [t, ...land.filter((r) => s.holder[r] === e)].reduce((a, r) => a + believed(w, tally, o, r, e, TALLY.airDefence), 0) : 0;
    out.push({ key: 'airDefence', value: ad, against: -1, age });
    if (!beside.length && seas.length) out.push(weather(w, seas));
    return out;
  },
  /**
   * Holding ground: foreign troops, not allies, within two links of it (across a strait, one sea zone
   * away), against the nation's own there, its air defence there, and how many of its people back the
   * government.
   */
  protect(w, tally, P, o, t) {
    const g = w.geo, s = w.state, O = g.owners.length;
    // Two links out: a district across a strait is one sea zone away.
    const near = [...new Set([t, ...around(w, t).flatMap((r) => [r, ...around(w, r)])])];
    let threat = 0, mine = 0, ad = 0, age = -1;
    for (const r of near) {
      const look = lastLook(w, o, r);
      if (s.holder[r] !== o && look.how !== LOOK.none) age = age < 0 ? s.day - look.day : Math.min(age, s.day - look.day);
      if (s.holder[r] === o) mine += forcesAt(tally, O, r, o, TALLY.troops);
      if (s.holder[r] === o) ad += kitAt(tally, O, r, o, EQUIP.airDefence);
      for (let b = 0; b < O; b++) {
        if (b === o || s.stance[o * O + b] === STANCE.ally) continue;
        threat += believed(w, tally, o, r, b, TALLY.troops) + (g.regions[r].kind === 'sea' ? believed(w, tally, o, r, b, TALLY.sailors) * P.liftPerShip : 0);
      }
    }
    return [{ key: 'threat', value: threat, against: mine, age }, { key: 'airDefence', value: ad, against: -1, age: 0 }, { key: 'backing', value: Math.max(0, national(g, s, o, KIND.backing)) }];
  },
};

/** The regions linked to r. */
function around(w: World, r: number): number[] {
  const g = w.geo, out: number[] = [];
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.links[g.adjLink[k]];
    out.push(l.a === r ? l.b : l.a);
  }
  return out;
}

/** Days until the crossing window over these seas next opens or closes, and whether it is open now. */
function weather(w: World, seas: readonly number[]): Obstacle {
  const g = w.geo, day = w.state.day;
  const share = (d: number) => Math.min(...seas.map((z) => seaStateIn(g, z, d).share));
  const open = share(day) >= LANDING_SEASON;
  let d = 1;
  while (d < WEATHER_DAYS && share(day + d) >= LANDING_SEASON === open) d++;
  return { key: 'weather', value: d, open };
}

/** How sure a nation can be of another's aim, from how fresh and how close its looks are. */
export type Confidence = 'high' | 'moderate' | 'low';

/** What one nation can read of another's aim from the forces it has seen gathered around the target; null when it has seen no sign. */
export interface AimSeen {
  readonly aim: Aim;
  readonly troops: number;
  readonly sailors: number;
  /** Days since the freshest look at those forces. */
  readonly age: number;
  readonly confidence: Confidence;
}

/** guess: looks this fresh, by patrol, radar or better, make a nation sure; up to a month, fairly sure. */
const SURE_DAYS = 7, FAIR_DAYS = 30;

/**
 * Another nation's aim as `watcher` can read it: only through the troops and warships of that nation
 * it has seen in and around the target, and for a take in the ports in reach of it. A nation whose aim leaves no forces in sight shows no sign.
 */
export function aimSeen(w: World, tally: Tally, watcher: number, o: number): AimSeen | null {
  const aim = aimOf(w, o);
  if (!aim) return null;
  const g = w.geo, s = w.state;
  // For a take, the ports in reach of it where a landing would gather count too.
  const staging = aim.verb === 'take' ? g.regions.filter((r) => r.kind === 'land' && s.holder[r.id] === o && r.ports && distanceKm(g, r.id, aim.at) <= LANDING_KM).map((r) => r.id) : [];
  let troops = 0, sailors = 0, age = Infinity, how: number = LOOK.none;
  for (const r of new Set([aim.at, ...around(w, aim.at), ...staging])) {
    const t = believed(w, tally, watcher, r, o, TALLY.troops), sh = believed(w, tally, watcher, r, o, TALLY.sailors);
    if (t + sh <= 0) continue;
    troops += t;
    sailors += sh;
    const look = lastLook(w, watcher, r);
    if (s.day - look.day < age) { age = s.day - look.day; how = look.how; }
  }
  if (troops + sailors <= 0) return null;
  const confidence: Confidence = age <= SURE_DAYS && how >= LOOK.watched ? 'high' : age <= FAIR_DAYS ? 'moderate' : 'low';
  return { aim, troops, sailors, age, confidence };
}

/**
 * Land a nation's constitution claims from another, which it fights to take once at war: the PRC
 * constitution's preamble claims Taiwan, and the ROK (Article 3) and DPRK constitutions each claim the
 * whole peninsula. Sourced.
 */
const CLAIMS: Readonly<Record<string, readonly string[]>> = { CHN: ['TWN'], KOR: ['PRK'], PRK: ['KOR'] };

/** Whether o's constitution claims land e holds as its own. */
export const claims = (g: Geography, o: number, e: number) => CLAIMS[g.owners[o].iso]?.includes(g.owners[e].iso) ?? false;

/** Whether o claims another's land or another claims o's: both sides of a claim watch each other in peace as well as war. */
export const inClaim = (g: Geography, o: number) => g.owners.some((_, e) => claims(g, o, e) || claims(g, e, o));
