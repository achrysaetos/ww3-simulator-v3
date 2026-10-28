// Pressing a claim: how a nation at peace comes to start a war of choice. It needs a motive (its
// constitution claims a rival's land), a public that backs a war, and an opening: the sea and air
// weight it sees in the theatre over the rival's and that of every nation it predicts would fight for
// the rival (stakes.ts opening). It then sets its aim and gathers its troops where the rival can see
// them. At each review it reads the opening again. It strikes once it has prepared, the land odds and
// the sea are its own and the crossing window is open; it stands down when the opening closes or the
// press drags on, and then lets a year pass before it presses again. No dice: runs differ by what the
// world does to polls and forces.

import { TALLY, pickForms } from '../formations';
import { AIM, LANDING_KM, claims } from '../aims';
import { distanceKm, linkBetween } from '../laws/shared';
import type { Arm, Order } from '../orders';
import { KIND, STANCE, type State, type World } from '../world';
import type { Reading } from './read';
import { CONSENT_WAR, opening, type Opening } from './stakes';

const pick = (rd: Reading, r: number, arm: Arm, share = 1) => pickForms(rd.w, rd.intents, rd.o, r, arm, share);

/** Days between one nation's reviews; nations review on different days. A guess. */
export const REVIEW_DAYS = 7;
/** Local odds a nation wants before it attacks enemy land: the 3:1 rule of thumb for an attack on a prepared defence (Mearsheimer, 1989). */
export const ATTACK_ODDS = 3;
/** Sea and air odds in the theatre, against the rival and its predicted backers, at which a claimant presses: control of the sea and air wants a clear edge. A guess. */
const OPEN_ODDS = 2;
/** Odds under which a pressing claimant stands down: below OPEN_ODDS, so one reading's wobble does not start and stop a crisis. A guess. */
const BACKDOWN_ODDS = 1.6;
/** Land odds, as a nation has seen them, at which a claimant starts preparing to take its rival's land. A guess. */
const PREPARE_ODDS = 1.5;
/** Days a claimant holds its aim, preparing, before it may strike: enough for the rival and others to see it coming. A guess. */
const PREP_DAYS = 60;
/** Days a claimant presses without striking before it stands down: two crossing windows. A guess. */
const PRESS_DAYS = 240;
/** Days after a nation drops an aim before it presses a claim again. Taiwan Strait crises came in 1954, 1958, 1995-96 and 2022, years apart; a year is a guess. */
const COOLDOWN = 365;
/** Share of the troops beside its staging ground a preparing nation gathers there. A guess. */
const BUILDUP_SHARE = 0.5;
/** Centre to centre, an island this close across one sea zone is in sight of the shore: Kinmen lies 57 km from Quanzhou, Matsu 126 km from Fuzhou, Taiwan itself 230 km and more. A guess. */
const SHORT_CROSSING_KM = 100;

/** Why a press did what it did: it saw an opening, gathered, struck, or dropped the aim because the place is already its own, the opening closed, the press dragged on or its people stopped backing a war. */
export type PressWhy = 'opening' | 'gather' | 'strike' | 'held' | 'deterred' | 'window' | 'home';

/** One review's step in pressing a claim: why, against whom, where, the opening as read, and the orders it gives. */
export interface Press {
  readonly why: PressWhy;
  readonly against: number;
  readonly at: number;
  readonly opening: Opening;
  readonly orders: readonly Order[];
}

/** What an AI nation at peace does about its claims at this review, or null when it does nothing. */
export function press(rd: Reading): Press | null {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  if (s.fellDay[o] >= 0 || atWarWithAnyone(s, O, o)) return null;
  if (s.aim[o] === AIM.take) return pressing(rd);
  if (s.aim[o] !== AIM.none || (s.aimDay[o] >= 0 && s.day - s.aimDay[o] < COOLDOWN)) return null;
  let best: Press | null = null, most = PREPARE_ODDS;
  for (let e = 0; e < O; e++) {
    if (!claims(g, o, e) || rd.poll(o, KIND.war) < CONSENT_WAR) continue;
    const op = theOpening(rd, e, OPEN_ODDS);
    if (op.odds < OPEN_ODDS) continue;
    for (const at of claimedFronts(w, o, e)) {
      const x = odds(rd, at);
      if (x < most) continue;
      most = x;
      best = { why: 'opening', against: e, at, opening: op, orders: [{ owner: o, origin: 'habit', act: { verb: 'aim', aim: 'take', at } }] };
    }
  }
  return best;
}

/** A claimant holding its aim: gathers on its first review, then strikes, stands down or waits. */
function pressing(rd: Reading): Press | null {
  const { w, o } = rd, g = w.geo, s = w.state;
  const at = s.aimAt[o], e = s.holder[at], held = s.day - s.aimDay[o];
  const drop: Order = { owner: o, origin: 'habit', act: { verb: 'aim', aim: null, at: -1 } };
  if (e < 0 || e === o) return { why: 'held', against: e, at, opening: { odds: Infinity, backers: [] }, orders: [drop] };
  const op = theOpening(rd, e, BACKDOWN_ODDS);
  const step = (why: PressWhy, orders: readonly Order[]): Press => ({ why, against: e, at, opening: op, orders });
  const down = (why: PressWhy) => step(why, [drop]);
  if (rd.poll(o, KIND.war) < CONSENT_WAR) return down('home');
  if (op.odds < BACKDOWN_ODDS) return down('deterred');
  if (held > PRESS_DAYS) return down('window');
  const from = staging(rd, at);
  if (from < 0) return null;
  if (held <= REVIEW_DAYS) {
    return step('gather', rd.reserves(from).map((r) => ({ owner: o, origin: 'habit', act: { verb: 'move', forms: pick(rd, r, 'army', BUILDUP_SHARE), to: from } })));
  }
  if (held < PREP_DAYS || op.odds < OPEN_ODDS || odds(rd, at) < ATTACK_ODDS) return null;
  for (const x of rd.obstacles({ verb: 'take', at })) {
    if (x.key === 'warships' && x.against < x.value) return null;
    if (x.key === 'weather' && !x.open) return null;
  }
  return step('strike', [{ owner: o, origin: 'habit', act: { verb: 'take', forms: pick(rd, from, linkBetween(g, from, at) >= 0 ? 'army' : 'all'), to: at } }]);
}

/**
 * The opening for taking e's land, read in the theatre of its capital: a first island taken is a step,
 * and the response that counts is the one to the landing the campaign ends in.
 */
const theOpening = (rd: Reading, e: number, floor: number) => opening(rd, e, rd.w.geo.capital[e], 'take', floor);

/** The land of e's that o could strike first: e's districts next to o's own or just across the water, and e's capital. */
function claimedFronts(w: World, o: number, e: number): number[] {
  const g = w.geo, s = w.state, out = new Set<number>();
  const rival = (v: number) => s.holder[v] === e && g.regions[v].kind === 'land';
  if (g.capital[e] >= 0 && s.holder[g.capital[e]] === e) out.add(g.capital[e]);
  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'land' || s.holder[r] !== o) continue;
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
      if (l.kind === 'land' && rival(v)) out.add(v);
      if (l.kind !== 'coast') continue;
      for (let j = g.adjStart[v]; j < g.adjStart[v + 1]; j++) {
        const m = g.links[g.adjLink[j]], u = m.a === v ? m.b : m.a;
        if (m.kind === 'coast' && rival(u) && distanceKm(g, r, u) <= SHORT_CROSSING_KM) out.add(u);
      }
    }
  }
  return [...out];
}

/** What o can bring against the defenders of the place it aims at, against them, as o has seen it; 0 where it has never looked. */
function odds(rd: Reading, at: number): number {
  const d = rd.obstacles({ verb: 'take', at }).find((x) => x.key === 'defenders');
  if (!d || d.key !== 'defenders' || d.age < 0) return 0;
  return d.value > 0 ? d.against / d.value : Infinity;
}

/** Where o would strike `at` from: its strongest ground next to it, else the port in reach with the most lift; -1 if none. */
function staging(rd: Reading, at: number): number {
  const { w, o, P } = rd, g = w.geo, s = w.state;
  let from = -1, most = 0;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'land' || s.holder[r] !== o) continue;
    const next = linkBetween(g, r, at) >= 0;
    if (!next && (!g.regions[r].ports || distanceKm(g, r, at) > LANDING_KM)) continue;
    const troops = rd.own(r, TALLY.troops);
    const can = next ? troops : Math.min(troops, rd.own(r, TALLY.sailors) * P.liftPerShip);
    if (can > most) { most = can; from = r; }
  }
  return from;
}

function atWarWithAnyone(s: State, O: number, o: number): boolean {
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) return true;
  return false;
}
