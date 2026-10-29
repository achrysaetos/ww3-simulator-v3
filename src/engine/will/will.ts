// The will of every nation the player does not inhabit: what it does at its review (the AGENDA, at
// the end of this file), from what it has seen (read.ts), in the same orders the player gives.
//
// Pressing a claim: how a nation at peace comes to start a war of choice. It needs a motive (its
// constitution claims a rival's land), a public that backs a war, and an opening: the sea and air
// weight it sees in the theatre over the rival's and that of every nation it predicts would fight for
// the rival (stakes.ts opening). It then sets its aim and gathers its troops where the rival can see
// them. At each review it reads the opening again. It strikes once it has prepared, the land odds and
// the sea are its own and the crossing window is open; it stands down when the opening closes or the
// press drags on, and then lets a year pass before it presses again. No dice: runs differ by what the
// world does to polls and forces.

import { BATTALION, NAMING, TALLY, aircraftCarried, byPlace, flies, holds, isSalvo, peopleOf, pickForms, whiteHulls, type FormRef, type Tally } from '../formations';
import { STREAM, noise } from '../noise';
import { AIM, LANDING_KM, claims, type AimVerb } from '../aims';
import { seedOf } from '../beliefs';
import { answer, quarantined } from '../statecraft';
import { INVADERS, distanceKm, intrudes, linkBetween, watersOf } from '../laws/shared';
import { turnedBack } from '../laws/sea';
import { ENERGY } from '../goods';
import type { Params } from '../rules';
import type { DayReport, Step, Word } from '../report';
import { raiseRefusal, refuges, restingOf, type Arm, type Intent, type Order } from '../orders';
import { COMMIT, FOOTING, FOOTING_NAMES, FORCE, FORM, GOODS, KIND, MAX_FORMATIONS, SETTING, SETTINGS, STANCE, commitment, debtYears, peopleIn, type Commit, type Footing, type State, type World } from '../world';
import { POSTURES, canFlyFrom, postureOf, type PostureName } from '../postures';
import { RAID_DAYS, read, type Reading, type RivalSeen } from './read';
import { BLOCKADE_SHUT, CONSENT_WAR, SUE_FORCES, THEATRE_KM, forcesLost, opening, seen, siege, stake, theatre, type Opening } from './stakes';
import { ATTACK_ODDS, aimAgainst, campaign, offCoast, salvos, seaOff } from './campaign';
import { build } from './build';

const pick = (rd: Reading, r: number, arm: Arm, share = 1) => pickForms(rd.w, rd.intents, rd.o, r, arm, share);

/** Days between one nation's reviews; nations review on different days. A guess. */
export const REVIEW_DAYS = 7;
/** Sea and air odds in the theatre, against the rival and its predicted backers, at which a claimant presses: control of the sea and air wants a clear edge. A guess. */
const OPEN_ODDS = 2;
/** Odds under which a pressing claimant stands down: below OPEN_ODDS, so one reading's wobble does not start and stop a crisis. A guess. */
const BACKDOWN_ODDS = 1.4;
/** Odds, under BACKDOWN_ODDS, down to which a deterred claimant quarantines its rival's energy instead of standing down. A guess, tuned by tools/crises.ts (designs/ladder.md 3). */
const QUARANTINE_ODDS = 1.2;
/** Share of the rival's energy shipping a quarantine turns back under which, two reviews in, escorts have broken it. A guess. */
const QUARANTINE_HOLDS = 0.5;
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

/** Why a press did what it did: it saw an opening, gathered, quarantined, struck, or dropped the aim because the place is already its own or for one of the stand-down whys (report.ts Step). */
export type PressWhy = 'opening' | 'gather' | 'quarantine' | 'strike' | 'held' | Step['why'];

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

/**
 * A claimant holding its aim: gathers on its first review, then strikes, waits, or steps down. A press
 * whose opening closes quarantines the rival's energy instead of standing down while the odds hold at
 * QUARANTINE_ODDS and the backers it reads would not fight a quarantine. A quarantine climbs to war once
 * the openings for a landing and for the blockade that begins it are back, its escorts weighed as
 * attacked (stakes.ts ownRow); it is lifted once escorts break it, a backer would fight it, its people
 * stop backing a war or the press drags on. Every step down lands on the floor and starts the cooldown.
 */
function pressing(rd: Reading): Press | null {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  const at = s.aimAt[o], e = s.holder[at], held = s.day - s.aimDay[o];
  const drop: Order = { owner: o, origin: 'habit', act: { verb: 'aim', aim: null, at: -1 } };
  if (e < 0 || e === o) return { why: 'held', against: e, at, opening: { odds: Infinity, backers: [] }, orders: [drop] };
  const op = theOpening(rd, e, QUARANTINE_ODDS), rung = s.footing[o * O + e] === FOOTING.quarantine ? 'quarantine' : 'press';
  const go = (why: PressWhy, orders: readonly Order[]): Press => ({ why, against: e, at, opening: op, orders });
  const floor: Order = { owner: o, origin: 'habit', act: { verb: 'footing', toward: e, footing: g.floor[o * O + e] as Footing, why: WHY.ladder } };
  const ladder = (to: Step['to'], why: Step['why'], backers: Step['backers']): Step => ({ rung, to, why, toward: e, at, from: staging(rd, at), days: held, backers });
  const down = (why: Step['why'], backers: Step['backers'] = []) =>
    go(why, [{ ...drop, act: { verb: 'aim', aim: null, at: -1, step: ladder('floor', why, backers) } }, ...(rung === 'quarantine' ? [floor] : []), ...homeward(rd)]);
  if (rd.poll(o, KIND.war) < CONSENT_WAR) return down('home');
  if (rung === 'quarantine') {
    const deterring = quarantineBackers(rd, e, false).filter((x) => x.level >= COMMIT.limited);
    if (deterring.length) return down('deterred', deterring);
    if (s.day - s.footingDay[o * O + e] >= 2 * REVIEW_DAYS && turnedBack(g, s, rd.report, e) < QUARANTINE_HOLDS) return down('escorted', escorts(rd, e));
  } else if (op.odds < BACKDOWN_ODDS) {
    const backers = op.odds >= QUARANTINE_ODDS && byEnergySea(g, e) ? quarantineBackers(rd, e, true) : null;
    const forms = coastGuard(rd);
    if (!backers || backers.some((x) => x.level >= COMMIT.limited) || !forms.length) return down('deterred', deterredBy(op));
    return go('quarantine', [
      { owner: o, origin: 'habit', act: { verb: 'footing', toward: e, footing: FOOTING.quarantine, why: WHY.ladder, step: ladder('quarantine', 'unbacked', backers) } },
      { owner: o, origin: 'habit', act: { verb: 'blockade', forms, coast: g.capital[e], quarantine: true } },
    ]);
  }
  if (held > PRESS_DAYS) return down('window');
  const from = staging(rd, at);
  if (from < 0) return null;
  if (held <= REVIEW_DAYS) {
    return go('gather', rd.reserves(from).map((r) => ({ owner: o, origin: 'habit', act: { verb: 'move', forms: parts(rd, r, BUILDUP_SHARE), to: from } })));
  }
  if (held < PREP_DAYS || op.odds < OPEN_ODDS || odds(rd, at) < ATTACK_ODDS) return null;
  if (rung === 'quarantine' && opening(rd, e, g.capital[e], 'blockade', OPEN_ODDS).odds < OPEN_ODDS) return null;
  for (const x of rd.obstacles({ verb: 'take', at })) {
    if (x.key === 'warships' && x.against < x.value) return null;
    if (x.key === 'weather' && !x.open) return null;
  }
  const take: Order = { owner: o, origin: 'habit', act: { verb: 'take', forms: pick(rd, from, linkBetween(g, from, at) >= 0 ? 'army' : 'all'), to: at } };
  return go('strike', rung === 'quarantine' ? [floor, take] : [take]);
}

/** The nations a closed opening reads as fighting for the rival, at their level. */
const deterredBy = (op: Opening): Step['backers'] => op.backers.map((x) => ({ b: x.b, level: x.stake.level === COMMIT.full ? COMMIT.full : COMMIT.limited }));

/** Each ally and partner of e, with what it has at stake against o over a quarantine of e as o reads it: supposed, or as it stands. */
function quarantineBackers(rd: Reading, e: number, supposed: boolean): Step['backers'] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length, out: { b: number; level: Commit }[] = [];
  const suppose = supposed ? { act: 'quarantine' as const, by: o, on: e, place: g.capital[e], days: CROSSING_DAYS } : undefined;
  for (let b = 0; b < O; b++) {
    if (b === o || b === e || s.stance[o * O + b] === STANCE.ally || !(s.stance[e * O + b] === STANCE.ally || g.partners[b * O + e])) continue;
    out.push({ b, level: stake(rd, b, o, suppose).level });
  }
  return out;
}

/** e and its friends whose ships o sees in the zones of e's waters where o's own ships stand: the escorts through its cordon. */
function escorts(rd: Reading, e: number): Step['backers'] {
  const cordon = watersOf(rd.w.geo)[e].filter((z) => rd.own(z, TALLY.sailors) > 0);
  return rd.w.geo.owners.map((_, x) => x).filter((x) => x !== rd.o && (x === e || friends(rd, x, e)) && cordon.some((z) => rd.forces(x, z, TALLY.sailors) > 0))
    .map((b) => ({ b, level: COMMIT.none }));
}

/** Whether e buys energy by sea: an import lane to its land carries crude, fuel, gas or coal. */
function byEnergySea(g: World['geo'], e: number): boolean {
  return g.lanes.some((l) => l.purpose === 'import' && g.homeOwner[l.to] === e && ENERGY.some((x, k) => x > 0 && g.goods.laneShare[l.id * GOODS + k] > 0));
}

/** SEND_SHARE of each of o's coast guard commands not already under way: the ships a quarantine sends. */
function coastGuard(rd: Reading): FormRef[] {
  const { w, o } = rd, g = w.geo, s = w.state, f = s.forms, busy = new Set(rd.intents.filter((it) => it.status === 'moving').flatMap((it) => it.forms));
  const out: FormRef[] = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (f.alive[i] && f.owner[i] === o && f.naming[i] === NAMING.def && whiteHulls(g, s, i) >= 2 * PATROL_HULLS && !busy.has(i)) out.push({ slot: i, gen: f.gen[i], people: SEND_SHARE * peopleOf(g, s, i) });
  }
  return out;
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
  const { w, o } = rd, g = w.geo, s = w.state;
  let from = -1, most = 0;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'land' || s.holder[r] !== o) continue;
    const next = linkBetween(g, r, at) >= 0;
    if (!next && (!g.regions[r].ports || distanceKm(g, r, at) > LANDING_KM)) continue;
    const troops = rd.own(r, TALLY.troops);
    const can = next ? troops : Math.min(troops, rd.lift(r, at));
    if (can > most) { most = can; from = r; }
  }
  return from;
}

/** `share` of each of o's army formations at r not already on the way: each part is a detachment that knows the formation it came from. */
function parts(rd: Reading, r: number, share: number): FormRef[] {
  const { w, o } = rd, f = w.state.forms, busy = new Set(rd.intents.filter((it) => it.status === 'moving').flatMap((it) => it.forms));
  const out: FormRef[] = [];
  for (let i = 0; i < f.alive.length; i++) {
    if (f.alive[i] && f.owner[i] === o && f.region[i] === r && f.arm[i] === FORCE.troops && !busy.has(i)) out.push({ slot: i, gen: f.gen[i], people: share * peopleOf(w.geo, w.state, i) });
  }
  return out;
}

/**
 * o's idle detachments sent back to the formations they came from, and garrison troops back to the
 * place they were raised, where o still holds it: a stood-down gathering goes home, and each part
 * rejoins its formation there (formations.ts regroupLaws).
 */
function homeward(rd: Reading): Order[] {
  const { w, o } = rd, s = w.state, f = s.forms, busy = new Set(rd.intents.filter((it) => it.status === 'moving').flatMap((it) => it.forms));
  const parentAt = new Map<number, number>();
  for (let j = 0; j < f.alive.length; j++) if (f.alive[j] && f.owner[j] === o && f.naming[j] === NAMING.def && f.arm[j] === FORCE.troops) parentAt.set(f.nameOf[j], f.region[j]);
  const trips = new Map<string, { to: number; forms: FormRef[] }>();
  for (let i = 0; i < f.alive.length; i++) {
    if (!f.alive[i] || f.owner[i] !== o || f.arm[i] !== FORCE.troops || f.naming[i] === NAMING.def || busy.has(i)) continue;
    const to = byPlace(f, i) ? f.nameOf[i] : parentAt.get(f.nameOf[i]) ?? -1;
    if (to < 0 || to === f.region[i] || s.holder[to] !== o) continue;
    const key = `${f.region[i]}:${to}`;
    const trip = trips.get(key) ?? { to, forms: [] };
    trip.forms.push({ slot: i, gen: f.gen[i] });
    trips.set(key, trip);
  }
  return [...trips.values()].map((x) => ({ owner: o, origin: 'habit', act: { verb: 'move', forms: x.forms, to: x.to } }));
}

function atWarWithAnyone(s: State, O: number, o: number): boolean {
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) return true;
  return false;
}

// ---------------------------------------------------------------------------------------------
// Pressure: a nation standing at pressure toward another keeps its coast guard on patrol in that
// nation's waters (designs/ladder.md 2.1). The patrol is an ordinary move, and its aircraft an
// ordinary cover mission over the same waters; the presence law makes both bite.

/** Coast guard hulls in one patrol: Taiwan's coast guard drove four Chinese coast guard ships out of Kinmen's waters (sourced, RFA, 24 March 2025). */
const PATROL_HULLS = 4;
/**
 * Patrols a nation at pressure keeps in the rival's waters, each sailed to a fresh zone at every weekly
 * review: one, near Taiwan's count of 52 Chinese coast guard incursions into Kinmen's waters in 2024,
 * about four a month (sourced, Taiwan Coast Guard Administration via the Taipei Times, 1 June 2026);
 * that a patrol stays the week rather than hours is a guess at a zone-day grain. Two while it presses a
 * claim on the rival (guess).
 */
const PATROLS = { standing: 1, pressing: 2 } as const;
/**
 * Aircraft a day over each zone a patrol keeps: Taiwan's defence ministry counted 3,070 PLA aircraft in
 * its air defence zone in 2024, about 8.4 a day (sourced, Taiwan National Security Bureau, January 2025).
 */
const AIR_PATROL = 8.4;

/**
 * Orders that bring o's coast guard patrols in each nation's waters to what its footing calls for: at
 * pressure, PATROLS zones of b's waters, chosen afresh each week by the run's noise, each held by one
 * detachment of PATROL_HULLS hulls (one already out sails on to a new zone, else the nearest coast
 * guard command sends one); otherwise none, and those out go home to the command they came from.
 */
function patrol(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, f = s.forms, O = g.owners.length;
  if (!g.formations.some((d) => d.owner === o && d.perHull > 0)) return [];
  const commands: number[] = [], out: number[] = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== o || !whiteHulls(g, s, i)) continue;
    (f.naming[i] === NAMING.def ? commands : out).push(i);
  }
  if (!commands.length) return [];
  const bound = new Map<number, number>();
  for (const it of rd.intents) if (it.status === 'moving') for (const i of it.forms) bound.set(i, it.path[it.path.length - 1]);
  const place = (i: number) => bound.get(i) ?? f.region[i];
  const move = (forms: FormRef[], to: number): Order => ({ owner: o, origin: 'habit', act: { verb: 'move', forms, to } });
  const orders: Order[] = [], week = Math.floor(s.day / REVIEW_DAYS);
  for (let b = 0; b < O; b++) {
    if (b === o || s.stance[o * O + b] !== STANCE.peace) continue;
    // A quarantine's ships stand where its order spread them: the patrols neither move nor recall them.
    if (s.footing[o * O + b] === FOOTING.quarantine) continue;
    const waters = watersOf(g)[b].filter((z) => intrudes(g, s, o, b, z));
    if (!waters.length) continue;
    const n = s.footing[o * O + b] !== FOOTING.pressure ? 0 : s.aim[o] === AIM.take && s.holder[s.aimAt[o]] === b ? PATROLS.pressing : PATROLS.standing;
    const roll = (z: number) => noise(s.seed, o * O + b, z, STREAM.patrol, week);
    const want = waters.sort((x, y) => roll(x) - roll(y)).slice(0, n);
    const there = out.filter((i) => waters.includes(place(i)));
    const free = there.filter((i) => !want.includes(place(i)));
    for (const z of want) {
      if (there.some((i) => place(i) === z)) continue;
      const next = free.shift();
      if (next !== undefined) { orders.push(move([{ slot: next, gen: f.gen[next] }], z)); continue; }
      const from = commands.filter((i) => !bound.has(i) && whiteHulls(g, s, i) >= 2 * PATROL_HULLS)
        .sort((x, y) => distanceKm(g, f.region[x], z) - distanceKm(g, f.region[y], z))[0];
      if (from !== undefined) orders.push(move([{ slot: from, gen: f.gen[from], people: PATROL_HULLS * g.formations[f.nameOf[from]].perHull }], z));
    }
    for (const i of free) {
      const home = commands.find((j) => f.nameOf[j] === f.nameOf[i]);
      if (home !== undefined) orders.push(move([{ slot: i, gen: f.gen[i] }], f.region[home]));
    }
    orders.push(...airPatrol(rd, want, waters));
  }
  return orders;
}

/**
 * Over each zone its patrols keep in b's waters, AIR_PATROL aircraft of its nearest wing in reach fly a
 * cover mission; a mission over a zone no longer kept comes home.
 */
function airPatrol(rd: Reading, want: readonly number[], waters: readonly number[]): Order[] {
  const { w, o, P } = rd, g = w.geo, s = w.state, f = s.forms, out: Order[] = [];
  const kept = new Set<number>(), flying = new Set<number>();
  for (const it of rd.intents) {
    if (it.verb !== 'fly' || it.status !== 'flying') continue;
    for (const i of it.forms) flying.add(i);
    if (it.origin !== 'habit' || !waters.includes(it.path[1])) continue;
    if (want.includes(it.path[1]) && !kept.has(it.path[1])) kept.add(it.path[1]);
    else out.push({ owner: o, origin: 'habit', act: { verb: 'hold', forms: it.forms.map((i) => ({ slot: i, gen: f.gen[i] })) } });
  }
  for (const z of want) {
    if (kept.has(z)) continue;
    let wing = -1;
    for (let i = 0; i < MAX_FORMATIONS; i++) {
      if (!f.alive[i] || f.owner[i] !== o || !flies(s, i) || flying.has(i) || !canFlyFrom(g, s, o, f.region[i])) continue;
      if (holds(g, s, i, FORM.aircraft) < AIR_PATROL || distanceKm(g, f.region[i], z) > P.airRangeKm) continue;
      if (wing < 0 || distanceKm(g, f.region[i], z) < distanceKm(g, f.region[wing], z)) wing = i;
    }
    if (wing < 0) continue;
    flying.add(wing);
    const people = (AIR_PATROL / holds(g, s, wing, FORM.aircraft)) * peopleOf(g, s, wing);
    out.push({ owner: o, origin: 'habit', act: { verb: 'fly', forms: [{ slot: wing, gen: f.gen[wing], people }], to: z } });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Footing: how a nation at peace stands toward each other nation, from the gatherings it has seen
// near its land and the land it protects, and what each rung does. Every act is an ordinary order.

/**
 * Why a nation stands where it does toward another (State.why): the gathering behind its footing, or
 * the branch of peace by which it offered or accepted peace (peace below; fallen is a new government's
 * offer); ladder is a claimant's own step to a quarantine or back to its floor, said by its step word;
 * nuclear is a nuclear power's threat or its withdrawal.
 */
export const WHY = { none: 0, buildup: 1, suing: 2, quiet: 3, done: 4, reach: 5, stalled: 6, fallen: 7, pressure: 8, quarantine: 9, ladder: 10, nuclear: 11 } as const;

/** Days a footing holds after it last changed before it may fall: one gathering's ebb does not stand a nation down at once. A guess. */
export const COOL_DAYS = 30;
/** Military budget, as a multiple of the peacetime one, of a nation ready toward a rival: enough to call up reservists. A guess. */
const READY_BUDGET = 1.25;
/** The same for a nation at war in full. A guess. */
const WAR_BUDGET = 2;
/** Share of a garrison or fleet sent to a threat; the rest stays where it is. A guess. */
const SEND_SHARE = 0.5;
/**
 * Share of consent for war (its war support over CONSENT_WAR) at which a nation escorts a friend's
 * tankers through a quarantine. Escorting risks no war, so half the consent suffices: the US reflagged
 * and escorted Kuwaiti tankers in 1987-88 without a war (Operation Earnest Will, recalled). A guess.
 */
const ESCORT_WILL = 0.5;
/** Fewest troops or sailors worth sending. A guess. */
const MIN_SEND = 2000;
/** Days of arrivals a nation counts when it weighs what it would have at stake were a gathering to cross. A guess, as stakes.ts HORIZON. */
const CROSSING_DAYS = 30;

/** Where o stands toward b, in one word: at war (limited or full), pressing a claim on b, or its footing. */
export type Level = (typeof FOOTING_NAMES)[number] | 'pressing' | 'limited' | 'full';

export function level(s: State, O: number, o: number, b: number): Level {
  if (s.stance[o * O + b] === STANCE.war) return s.commit[o * O + b] === COMMIT.full ? 'full' : 'limited';
  if (s.footing[o * O + b] !== FOOTING.quarantine && s.aim[o] === AIM.take && s.aimAt[o] >= 0 && s.holder[s.aimAt[o]] === b) return 'pressing';
  return FOOTING_NAMES[s.footing[o * O + b]];
}

/**
 * An AI nation's reactions at its review: its footing toward each nation at peace with it, as the
 * gatherings it has seen set it, the acts of a ready footing (reinforcements toward a gathering against
 * its own land, or a surge of its forces at home off the map toward the land it protects), the same
 * surge toward the land it fights for once at war in full (or, its reasons spent, toward a friend still
 * fighting that enemy), and its military budget for its footing or its war.
 */
export function react(rd: Reading): Order[] {
  const { w, o } = rd, s = w.state, O = w.geo.owners.length;
  const out: Order[] = [];
  let ready = false, tense = false, eased = false;
  for (let b = 0; b < O; b++) {
    const i = o * O + b;
    if (b === o || s.stance[i] !== STANCE.peace || sameCamp(rd, b)) continue;
    let now = s.footing[i] as Footing;
    // A rung above ready is the nation's own pressure on b, which only its will leaves.
    if (now > FOOTING.ready) { tense = true; continue; }
    // Once above calm, a footing holds while a smaller rise is still there: one count's wobble does not stand it down.
    const q = escorting(rd, b), answer = q < 0 && answering(rd, b), seen = q >= 0 || answer ? null : rd.gathering(b);
    const rising = rd.gathering(b, now === FOOTING.calm ? 'watch' : 'still'), pressed = q < 0 && !seen && !rising && inWaters(rd, b);
    const want: Footing = q >= 0 || seen ? FOOTING.ready : pressed ? FOOTING.watchful : answer ? FOOTING.calm
      : rising ? Math.max(now, FOOTING.watchful) as Footing : FOOTING.calm;
    if (want > now || (want < now && s.day - s.footingDay[i] >= COOL_DAYS)) {
      out.push({ owner: o, origin: 'habit', act: { verb: 'footing', toward: b, footing: want, why: want === FOOTING.calm ? WHY.none : q >= 0 ? WHY.quarantine : pressed ? WHY.pressure : WHY.buildup } });
      eased ||= want === FOOTING.calm;
      now = want;
    }
    tense ||= now !== FOOTING.calm;
    if (now !== FOOTING.ready) continue;
    ready = true;
    if (q >= 0) {
      out.push(...escort(rd, q, b));
      continue;
    }
    if (!seen) continue;
    if (seen.for === o) out.push(...reinforce(rd, seen));
    else if (stake(rd, o, b, { act: 'take', by: b, on: seen.for, place: seen.at, days: CROSSING_DAYS }).level >= COMMIT.limited) out.push(...surge(rd, seen.at, seen.from));
  }
  for (let e = 0; e < O; e++) {
    if (s.stance[o * O + e] !== STANCE.war || s.commit[o * O + e] !== COMMIT.full) continue;
    const at = stake(rd, o, e).reasons[0]?.place ?? friendFighting(rd, e);
    if (at >= 0) out.push(...surge(rd, at, w.geo.capital[e] >= 0 ? w.geo.capital[e] : at));
  }
  // Calm again toward everyone, and pressing nothing, it sends the troops it moved home.
  if (eased && !tense && s.aim[o] === AIM.none && !atWarWithAnyone(s, O, o)) out.push(...homeward(rd));
  return [...out, ...escortsHome(rd), ...budget(rd, ready)];
}

/**
 * The nation b quarantines that o escorts for: o itself, or o's ally or partner while o's will (war
 * support over consent, at most 1) is at least ESCORT_WILL; -1 if none.
 */
function escorting(rd: Reading, b: number): number {
  const { w, o } = rd, q = quarantined(w.geo, w.state, o, b);
  if (q < 0 || q === o) return q;
  const war = rd.poll(o, KIND.war);
  return war < 0 || Math.min(1, war / CONSENT_WAR) >= ESCORT_WILL ? q : -1;
}

/**
 * Escorts through b's quarantine of v: each idle fleet of o's on the map with no part already out
 * sends SEND_SHARE to a zone of v's waters where o has seen b's ships and has none of its own, the
 * zones on lanes turning back the most energy first, one fleet a zone, the nearest fleet to each.
 */
function escort(rd: Reading, v: number, b: number): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, f = s.forms;
  const turned = new Map<number, number>();
  for (const lane of g.lanes) {
    if (lane.purpose !== 'import' || s.holder[lane.to] !== v || !(rd.report.laneInspected[lane.id] > 0)) continue;
    let energy = 0;
    for (let k = 0; k < GOODS; k++) if (ENERGY[k]) energy += g.goods.laneShare[lane.id * GOODS + k];
    for (const z of lane.via) turned.set(z, (turned.get(z) ?? 0) + energy * rd.report.laneInspected[lane.id]);
  }
  const zones = watersOf(g)[v].filter((z) => (turned.get(z) ?? 0) > 0 && rd.forces(b, z, TALLY.sailors) > 0 && rd.own(z, TALLY.sailors) <= 0 && !sending(rd, z))
    .sort((x, y) => turned.get(y)! - turned.get(x)!);
  if (!zones.length) return [];
  const busy = new Set(rd.intents.filter((it) => it.status === 'moving').flatMap((it) => it.forms));
  const out = new Set<number>();
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === o && f.naming[i] !== NAMING.def) out.add(f.nameOf[i]);
  const fleets: number[] = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== o || f.arm[i] !== FORCE.ships || f.naming[i] !== NAMING.def || busy.has(i) || out.has(f.nameOf[i])) continue;
    if (g.regions[f.region[i]].kind !== 'home' && !whiteHulls(g, s, i)) fleets.push(i);
  }
  const orders: Order[] = [];
  for (const z of zones) {
    if (!fleets.length) break;
    fleets.sort((x, y) => distanceKm(g, f.region[x], z) - distanceKm(g, f.region[y], z));
    const i = fleets.shift()!;
    orders.push({ owner: o, origin: 'habit', act: { verb: 'move', forms: [{ slot: i, gen: f.gen[i], people: SEND_SHARE * peopleOf(g, s, i) }], to: z } });
  }
  return orders;
}

/**
 * At peace, o's idle fleet detachments standing in the waters of o or a friend that nobody quarantines
 * sail back to the formation they came from: escorts go home once the quarantine is lifted.
 */
function escortsHome(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, f = s.forms, O = g.owners.length;
  if (atWarWithAnyone(s, O, o)) return [];
  const busy = new Set(rd.intents.filter((it) => it.status === 'moving').flatMap((it) => it.forms));
  const parentAt = new Map<number, number>();
  for (let j = 0; j < MAX_FORMATIONS; j++) if (f.alive[j] && f.owner[j] === o && f.naming[j] === NAMING.def && f.arm[j] === FORCE.ships) parentAt.set(f.nameOf[j], f.region[j]);
  const lifted = (v: number) => (v === o || friends(rd, o, v)) && !g.owners.some((_, b) => s.footing[b * O + v] === FOOTING.quarantine);
  const orders: Order[] = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== o || f.arm[i] !== FORCE.ships || f.naming[i] === NAMING.def || busy.has(i) || whiteHulls(g, s, i)) continue;
    const z = f.region[i], home = parentAt.get(f.nameOf[i]);
    if (home === undefined || g.regions[z].kind !== 'sea' || !watersOf(g).some((zs, v) => zs.includes(z) && lifted(v))) continue;
    orders.push({ owner: o, origin: 'habit', act: { verb: 'move', forms: [{ slot: i, gen: f.gen[i] }], to: home } });
  }
  return orders;
}

/**
 * Whether b's forces near o are an answer to o: b stands watchful or ready toward o or a friend of o,
 * or stood down from it within COOL_DAYS and is sending its forces home. Pressure is no answer. Footings
 * are public: their warnings and budgets are.
 */
function answering(rd: Reading, b: number): boolean {
  const { w, o } = rd, s = w.state, O = w.geo.owners.length;
  for (let x = 0; x < O; x++) {
    if (x !== o && !friends(rd, o, x)) continue;
    const i = b * O + x;
    if (s.footing[i] === FOOTING.watchful || s.footing[i] === FOOTING.ready || (s.footing[i] === FOOTING.calm && s.footingDay[i] >= 0 && s.day - s.footingDay[i] < COOL_DAYS)) return true;
  }
  return false;
}

/** Whether o sees b's forces in its waters today: its coast radar and patrols watch them live. */
function inWaters(rd: Reading, b: number): boolean {
  const { w, o } = rd, g = w.geo;
  for (const z of watersOf(g)[o]) {
    if (!intrudes(g, w.state, b, o, z)) continue;
    if (rd.forces(b, z, TALLY.sailors) + rd.forces(b, z, TALLY.aircraft) > 0) return true;
  }
  return false;
}

/** The capital of a friend of o at war with e, or -1. */
function friendFighting(rd: Reading, e: number): number {
  const { w, o } = rd, g = w.geo, O = g.owners.length;
  for (let v = 0; v < O; v++) if (v !== o && friends(rd, o, v) && w.state.stance[v * O + e] === STANCE.war && g.capital[v] >= 0) return g.capital[v];
  return -1;
}

const friends = (rd: Reading, x: number, y: number) => rd.w.state.stance[x * rd.w.geo.owners.length + y] === STANCE.ally || rd.w.geo.partners[x * rd.w.geo.owners.length + y] === 1;

/** Whether b is o's ally or partner, or theirs: a nation does not read its friends' friends' forces as a threat. */
function sameCamp(rd: Reading, b: number): boolean {
  const { o } = rd, O = rd.w.geo.owners.length;
  if (friends(rd, o, b)) return true;
  for (let v = 0; v < O; v++) if (v !== o && v !== b && friends(rd, o, v) && friends(rd, v, b)) return true;
  return false;
}

/** Whether o already has a live order of its own sending forces to r. */
const sending = (rd: Reading, r: number) => rd.intents.some((it) => it.status === 'moving' && it.origin === 'habit' && it.path[it.path.length - 1] === r);

/**
 * Troops toward a gathering against o's own land: to o's land nearest it that a garrison farther off
 * can march to, from the nearest such garrison, half of each of its formations, one garrison a
 * review, until as many troops stand there as o has seen gather.
 */
function reinforce(rd: Reading, seen: RivalSeen): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state;
  if (seen.for !== o) return [];
  const km = (r: number) => distanceKm(g, r, seen.from);
  const mine = g.regions.filter((x) => x.kind === 'land' && s.holder[x.id] === o).map((x) => x.id).sort((a, b) => km(a) - km(b));
  for (const to of mine) {
    if (sending(rd, to)) return [];
    if (rd.own(to, TALLY.troops) >= seen.troops) return [];
    const from = mine.filter((r) => km(r) > km(to) && rd.own(r, TALLY.troops) * SEND_SHARE >= MIN_SEND)
      .sort((a, b) => distanceKm(g, a, to) - distanceKm(g, b, to)).find((r) => rd.safePath(r, to, 'army'));
    if (from !== undefined) return [{ owner: o, origin: 'habit', act: { verb: 'move', forms: parts(rd, from, SEND_SHARE), to } }];
  }
  return [];
}

/**
 * A nation's fleets and air wings at its homes off the map set out toward land it protects or fights
 * for, along their routes, once each: the fleets to the sea off that nation's coast farthest from
 * where the threat comes from, the wings to the air base it runs nearest the land.
 */
function surge(rd: Reading, land: number, from: number): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state;
  const homes = g.regions.filter((r) => r.kind === 'home' && s.holder[r.id] === o).map((r) => r.id);
  if (!homes.length) return [];
  const coast = g.homeOwner[land];
  let sea = -1, base = -1;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.homeOwner[r] !== coast || g.regions[r].kind !== 'land') continue;
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], z = l.a === r ? l.b : l.a;
      if (l.kind === 'coast' && g.regions[z].kind === 'sea' && (sea < 0 || distanceKm(g, z, from) > distanceKm(g, sea, from))) sea = z;
    }
  }
  for (const site of g.sites) {
    if (site.kind !== 'airbase' || (site.operator !== o && s.holder[site.region] !== o)) continue;
    if (base < 0 || distanceKm(g, site.region, land) < distanceKm(g, base, land)) base = site.region;
  }
  const out: Order[] = [];
  for (const r of homes) {
    if (sea >= 0 && rd.own(r, TALLY.sailors) > 0 && !sending(rd, sea)) out.push({ owner: o, origin: 'habit', act: { verb: 'move', forms: pick(rd, r, 'fleet'), to: sea } });
    if (base >= 0 && rd.own(r, TALLY.aircraft) > 0 && !sending(rd, base)) out.push({ owner: o, origin: 'habit', act: { verb: 'move', forms: pick(rd, r, 'air'), to: base } });
  }
  return out;
}

/**
 * The military budget a nation's footing or war calls for: twice peacetime at war in full, a quarter
 * more when ready toward anyone, peacetime otherwise. Once lenders balk the nation pays only for its
 * peacetime forces, until its debt is well down.
 */
function budget(rd: Reading, ready: boolean): Order[] {
  const { w, o, P } = rd, g = w.geo, s = w.state;
  const base = (g.owners[o].facts.militaryUsd?.value ?? 0) / 365, now = s.setting[o * SETTINGS + SETTING.militaryBudget];
  const debt = debtYears(g, s, o), raised = now > base * 1.01;
  const times = commitment(s, g.owners.length, o) === COMMIT.full ? WAR_BUDGET : ready ? READY_BUDGET : 1;
  const want = debt > P.debtTolerance || (!raised && debt > P.debtTolerance / 2) ? base : base * times;
  return base > 0 && Math.abs(now - want) > 0.01 * want ? [{ owner: o, origin: 'habit', act: { verb: 'change', setting: SETTING.militaryBudget, value: want } }] : [];
}

/** What each nation whose footing changed today said: its warning, naming the gathering it saw, or its stand-down. */
export function sayFootings(w: World, t: Tally, yesterday: DayReport, intents: readonly Intent[], P: Params, words: Word[]) {
  const s = w.state, O = w.geo.owners.length;
  for (let o = 0; o < O; o++) {
    let rd: Reading | null = null;
    for (let b = 0; b < O; b++) {
      const i = o * O + b;
      if (s.footingDay[i] !== s.day) continue;
      const footing = s.footing[i] as Footing;
      rd ??= read(w, t, o, yesterday, intents, P);
      words.push({ kind: 'footing', owner: o, toward: b, footing, why: s.why[i], seen: footing === FOOTING.calm || s.why[i] === WHY.nuclear ? null : rd.gathering(b, footing === FOOTING.watchful ? 'watch' : 'gather') });
    }
  }
}

/** Days a nuclear power keeps its threat after the last enemy troops leave its home land. A guess. */
const THREAT_DAYS = 30;

/**
 * The top of the ladder. A nuclear power threatens nuclear use only to defend its home land: against
 * each enemy whose troops it sees standing there at its review, and it withdraws once THREAT_DAYS have
 * passed since the last of them left. It never threatens to cover its own attack (designs/ladder.md 2.4).
 */
function threaten(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length, out: Order[] = [];
  if (!(g.warheads[o] > 0)) return out;
  const home = g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === o).map((r) => r.id);
  for (let b = 0; b < O; b++) {
    if (b === o) continue;
    const i = o * O + b, on = s.footing[i] === FOOTING.threat;
    const ashore = s.stance[i] === STANCE.war && home.some((r) => rd.forces(b, r, TALLY.troops) >= INVADERS);
    if (ashore && !on) out.push({ owner: o, origin: 'habit', act: { verb: 'footing', toward: b, footing: FOOTING.threat, why: WHY.nuclear } });
    else if (on && !ashore && s.day - s.invaded[o] >= THREAT_DAYS) out.push({ owner: o, origin: 'habit', act: { verb: 'footing', toward: b, footing: g.floor[i] as Footing, why: WHY.nuclear } });
  }
  return out;
}

/**
 * A nation at war whose home land enemy troops stand on raises a battalion of its reservists at each
 * review, as the player does by dragging them onto a town: in the district of its own beside the most
 * enemy troops it sees on its land, or where they stand if it still holds it.
 */
function raise(rd: Reading): Order[] {
  const { w, o, P } = rd, g = w.geo, s = w.state, O = g.owners.length;
  let at = -1, most = INVADERS;
  for (const reg of g.regions) {
    if (reg.kind !== 'land' || g.homeOwner[reg.id] !== o) continue;
    let enemy = 0;
    for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) enemy += rd.forces(b, reg.id, TALLY.troops);
    if (enemy < most) continue;
    let town = -1;
    const near = [reg.id];
    for (let k = g.adjStart[reg.id]; k < g.adjStart[reg.id + 1]; k++) { const l = g.links[g.adjLink[k]]; near.push(l.a === reg.id ? l.b : l.a); }
    for (const r of near) if (!raiseRefusal(g, s, P, o, r, BATTALION) && (town < 0 || rd.own(r, TALLY.troops) < rd.own(town, TALLY.troops))) town = r;
    if (town < 0) continue;
    most = enemy;
    at = town;
  }
  return at < 0 ? [] : [{ owner: o, origin: 'habit', act: { verb: 'raise', at, people: BATTALION } }];
}

// ---------------------------------------------------------------------------------------------
// Postures: an AI nation's formations take up what its footing and its wars call for where they
// stand (will.md 4.9), by the same posture order the player gives. The postures then act as they do
// for the player's formations (postures.ts standing).

/** Per arm (FORCE order), the posture each situation calls for. A limited war is air strikes and nothing more. */
const STAND = {
  calm: ['hold', 'port', 'defend'],
  threat: ['counter', 'patrol', 'defend'],
  limited: ['hold', 'port', 'support'],
  war: ['counter', 'patrol', 'support'],
} as const satisfies Record<string, readonly [PostureName, PostureName, PostureName]>;

/** Where a situation holds: within `km` of any of `near`, and inside `bound` when the nation fights there only for its treaty. */
interface Ground { readonly row: keyof typeof STAND; readonly near: readonly number[]; readonly km: number; readonly bound: Uint8Array | null }

/**
 * The posture orders that bring o's formations to what each one's place calls for: at war, in the
 * theatre of the war (within reach of the land the enemy holds or the places it fights for), counter,
 * patrol and support, or for a limited war support alone; near land of its side where it has seen a
 * rival gather, counter and patrol; elsewhere hold, port and defend.
 */
export function stand(rd: Reading): Order[] {
  const { w, o, P } = rd, g = w.geo, s = w.state, f = s.forms, O = g.owners.length;
  const grounds: Ground[] = [];
  for (let b = 0; b < O; b++) {
    const i = o * O + b;
    if (b === o) continue;
    if (s.stance[i] === STANCE.war) {
      const near = stake(rd, o, b).reasons.map((x) => x.place);
      for (let r = 0; r < g.regions.length; r++) if (s.holder[r] === b && g.regions[r].kind === 'land') near.push(r);
      const bound = theatre(rd, b), full = s.commit[i] === COMMIT.full;
      grounds.push({ row: 'limited', near, km: P.airRangeKm, bound });
      if (full) grounds.push({ row: 'war', near, km: THEATRE_KM, bound });
    } else if (s.footing[i] !== FOOTING.calm) {
      const seen = rd.gathering(b);
      if (seen) grounds.push({ row: 'threat', near: [seen.at], km: THEATRE_KM, bound: null });
    }
  }
  const wants = new Map<number, readonly PostureName[]>();
  const want = (r: number) => {
    let out = wants.get(r);
    if (out) return out;
    const rows = grounds.filter((x) => (!x.bound || x.bound[r]) && x.near.some((v) => distanceKm(g, r, v) <= x.km)).map((x) => STAND[x.row]);
    out = POSTURES.map((two, arm) => (rows.some((row) => row[arm] === two[1]) ? two[1] : two[0]));
    wants.set(r, out);
    return out;
  };
  const changes = new Map<PostureName, FormRef[]>();
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== o) continue;
    const to = want(f.region[i])[f.arm[i]];
    if (to === postureOf(f, i)) continue;
    const list = changes.get(to) ?? [];
    list.push({ slot: i, gen: f.gen[i] });
    changes.set(to, list);
  }
  const out: Order[] = [...changes].map(([posture, forms]) => ({ owner: o, origin: 'habit', act: { verb: 'posture', forms, posture } }));
  // Patrols flown at peace come home once a war begins: the wings are wanted for it.
  for (const it of rd.intents) {
    if (it.verb === 'fly' && it.status === 'flying' && it.origin === 'habit' && s.warStart[o] >= 0 && it.issuedDay < s.warStart[o]) {
      out.push({ owner: o, origin: 'habit', act: { verb: 'hold', forms: it.forms.map((i) => ({ slot: i, gen: f.gen[i] })) } });
    }
  }
  return out.concat(coverCoast(rd));
}

/** guess: share of each wing in reach that covers a threatened coast; the rest stays over its base. */
const COVER_SHARE = 0.5;

/**
 * At war, where o sees an enemy gather across the sea from land of its side (its own, an ally's or a
 * partner's: knowledge.ts gathering), its wings in reach that fly no mission, carriers' included, send
 * COVER_SHARE of their aircraft to cover the sea the crossing starts on (the zones off the gathering
 * that touch the threatened land; else those off that land), and the seas off that land where it sees
 * the enemy's troops at sea, a crossing under way; each base onto the zone with the least sent so far
 * where its side would hold at least half the sky with them, as seen. Any sea it covers by habit
 * comes home from a sky it sees lost. A nation in a limited war covers too: it is air war.
 */
function coverCoast(rd: Reading): Order[] {
  const { w, o, P } = rd, g = w.geo, s = w.state, O = g.owners.length, out: Order[] = [];
  const zones = new Set<number>(), side = (x: number) => x === o || (x >= 0 && (s.stance[o * O + x] === STANCE.ally || g.partners[o * O + x] === 1));
  for (let b = 0; b < O; b++) {
    if (s.stance[o * O + b] !== STANCE.war) continue;
    // A crossing under way: the enemy's troops seen at sea off land of its side.
    for (const z of g.regions) if (z.kind === 'sea' && rd.forces(b, z.id, TALLY.troops) >= 1 && offCoast(g, s, z.id, side)) zones.add(z.id);
    const seen = rd.gathering(b);
    if (!seen || overland(w, seen.from)) continue;
    const between = seaOff(g, seen.from).filter((z) => offCoast(g, s, z, (x) => x === seen.for));
    for (const z of between.length ? between : seaOff(g, seen.at)) zones.add(z);
  }
  const flying = new Set<number>(), sent = new Map([...zones].map((z) => [z, 0]));
  for (const it of rd.intents) {
    if (it.verb !== 'fly' || it.status !== 'flying') continue;
    flying.add(it.path[0]);
    // A sky it sees lost is not fed more aircraft: the wings covering a sea there come home.
    const covers = it.site < 0 && g.regions[it.path[1]].kind === 'sea' && !isSalvo(s, it);
    if (it.origin === 'habit' && covers && rd.sky(it.path[1]) < 1 / 2) out.push({ owner: o, origin: 'habit', act: { verb: 'hold', forms: it.forms.map((i) => ({ slot: i, gen: s.forms.gen[i] })) } });
    else if (sent.has(it.path[1])) sent.set(it.path[1], sent.get(it.path[1])! + aircraftCarried(g, s, it));
  }
  if (!zones.size) return out;
  for (let r = 0; r < g.regions.length; r++) {
    const planes = rd.own(r, TALLY.aircraft);
    if (planes < 1 || flying.has(r) || !canFlyFrom(g, s, o, r)) continue;
    const extra = COVER_SHARE * planes * g.quality[o];
    const reach = [...zones].filter((z) => distanceKm(g, r, z) <= P.airRangeKm && rd.sky(z, extra) >= 1 / 2);
    if (!reach.length) continue;
    const z = reach.reduce((a, c) => (sent.get(c)! < sent.get(a)! ? c : a));
    const forms = pickForms(w, rd.intents, o, r, 'flying', COVER_SHARE);
    if (!forms.length) continue;
    out.push({ owner: o, origin: 'habit', act: { verb: 'fly', forms, to: z } });
    sent.set(z, sent.get(z)! + COVER_SHARE * planes);
  }
  return out;
}

/** Whether land joins r to land of another holder: a gathering there can march, and needs no cover of the sea. */
function overland(w: World, r: number): boolean {
  const g = w.geo, s = w.state;
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.links[g.adjLink[k]], n = l.a === r ? l.b : l.a;
    if (l.kind === 'land' && s.holder[n] !== s.holder[r]) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// The agenda: what an AI nation does at its review, in order, one row per thing it attends to. Each
// row reads the nation's picture (read.ts) and gives ordinary orders. A government that has fallen
// over its crisis sues: rows that would widen or press the war are skipped, and peace is offered.

/** Most orders a campaign or a round of gifts may give at one review, so a nation shifts its forces over weeks, not at once. A guess. */
const MAX_ORDERS = 8;

/** One thing a nation attends to at its review: whether it runs at peace, at war or both, whether a suing government still does it, and what it orders. */
interface AgendaRow {
  readonly at: 'any' | 'peace' | 'war';
  readonly suing: boolean;
  act(rd: Reading, suing: boolean): readonly Order[];
}

const AGENDA: Readonly<Record<string, AgendaRow>> = {
  aim: { at: 'any', suing: true, act: (rd) => declareAim(rd) },
  press: { at: 'any', suing: true, act: (rd) => press(rd)?.orders ?? [] },
  patrol: { at: 'any', suing: false, act: (rd) => patrol(rd) },
  answer: { at: 'any', suing: true, act: (rd) => answer(rd.w, rd.o) },
  enter: { at: 'any', suing: false, act: (rd) => enterWars(rd) },
  react: { at: 'any', suing: false, act: (rd) => react(rd) },
  threaten: { at: 'any', suing: true, act: (rd) => threaten(rd) },
  postures: { at: 'any', suing: true, act: (rd) => stand(rd) },
  build: { at: 'any', suing: true, act: (rd) => build(rd) },
  raise: { at: 'war', suing: false, act: (rd) => raise(rd) },
  aid: { at: 'peace', suing: true, act: (rd) => aid(rd).slice(0, MAX_ORDERS) },
  peace: { at: 'war', suing: true, act: (rd, suing) => peace(rd, suing) },
  evacuate: { at: 'war', suing: true, act: (rd) => evacuate(rd).slice(0, MAX_ORDERS) },
  rest: { at: 'war', suing: true, act: (rd) => rest(rd).slice(0, MAX_ORDERS) },
  salvos: { at: 'war', suing: false, act: (rd) => salvos(rd) },
  campaign: { at: 'war', suing: false, act: (rd) => campaign(rd).slice(0, MAX_ORDERS) },
};

/** The enemy troops o sees at r, of every nation it is at war with. */
function enemyTroops(rd: Reading, r: number): number {
  const s = rd.w.state, O = rd.w.geo.owners.length;
  let x = 0;
  for (let b = 0; b < O; b++) if (s.stance[rd.o * O + b] === STANCE.war) x += rd.forces(b, r, TALLY.troops);
  return x;
}

/**
 * At war, a nation evacuates each district of its own home land about to be fought over: where the
 * enemy troops it sees in it or on the land next to it outnumber its own troops there, while its
 * people have a road out (orders.ts refuges). Once ordered it stands. Judged daily at war, as postures
 * are: a landing takes a district in days, inside one review.
 */
function evacuate(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, out: Order[] = [];
  for (const x of g.regions) {
    const r = x.id;
    if (x.kind !== 'land' || s.holder[r] !== o || g.homeOwner[r] !== o || s.evacuating[r] === o || !refuges(g, s, r).length) continue;
    let enemy = enemyTroops(rd, r);
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
      if (g.regions[v].kind === 'land') enemy += enemyTroops(rd, v);
    }
    if (enemy >= INVADERS && enemy > rd.own(r, TALLY.troops)) out.push({ owner: o, origin: 'habit', act: { verb: 'evacuate', at: r, on: true } });
  }
  return out;
}

/**
 * At war, a nation rests its worn army formations where they stand, those under REST_LOW readiness
 * on its side's ground with no enemy seen there or on the land next to it: behind the line, so the
 * line keeps its troops.
 */
function rest(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, f = s.forms, out: Order[] = [];
  const resting = restingOf(s, rd.intents), busy = new Set<number>();
  for (const it of rd.intents) if (it.status === 'moving') for (const i of it.forms) busy.add(i);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== o || f.arm[i] !== FORCE.troops || f.readiness[i] >= REST_LOW || busy.has(i) || resting.has(i) || f.aboard[i] >= 0) continue;
    const r = f.region[i], h = s.holder[r];
    if (g.regions[r].kind !== 'land' || h < 0 || (h !== o && s.stance[o * g.owners.length + h] !== STANCE.ally)) continue;
    let near = enemyTroops(rd, r);
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
      near += enemyTroops(rd, v);
    }
    if (near <= 0) out.push({ owner: o, origin: 'habit', act: { verb: 'move', forms: [{ slot: i, gen: f.gen[i] }], to: r, rest: true } });
  }
  return out;
}

/** guess: the readiness under which a nation at war rests a formation behind the line: a force that has lost about a fifth of its strength in a day sits near it (rules.ts shock). */
const REST_LOW = 0.5;

/**
 * Every nation's orders for the day. A nation that has just lost its government offers every enemy
 * peace, the player's included: the will outlives its governments, not their first acts. Each AI
 * nation runs its agenda at its review, and while at war sets its postures and evacuations daily, so
 * a war begun yesterday is fought today. The player's nation gets nothing else: its formations act only on the
 * player's orders and their postures (postures.ts).
 */
export function decide(w: World, t: Tally, intents: readonly Intent[], report: DayReport, P: Params, player: number): Order[] {
  const s = w.state, O = w.geo.owners.length;
  const orders: Order[] = [];
  for (const ev of report.politics) if (ev.kind === 'lost' || ev.kind === 'toppled' || ev.kind === 'coup') orders.push(...newGovernment(w, ev.owner, player));
  for (let o = 0; o < O; o++) {
    if (o === player) continue;
    const war = atWarWithAnyone(s, O, o);
    if ((s.day + o) % REVIEW_DAYS !== 0) {
      if (!war) continue;
      const rd = read(w, t, o, report, intents, P);
      orders.push(...stand(rd), ...evacuate(rd).slice(0, MAX_ORDERS));
      // A war begun yesterday opens with the nation's salvo today, not at its next review.
      if (s.day === s.warStart[o] + 1 && s.fellDay[o] < 0) orders.push(...salvos(rd));
      continue;
    }
    const rd = read(w, t, o, report, intents, P), suing = s.fellDay[o] >= 0;
    for (const row of Object.values(AGENDA)) {
      if ((row.at === 'peace' && war) || (row.at === 'war' && !war) || (suing && !row.suing)) continue;
      orders.push(...row.act(rd, suing));
    }
  }
  return orders;
}

/**
 * The aim a nation holds, in the shape the player's will sets: at war in full, to take the capital of
 * the first enemy whose land it claims, else to protect its own capital; at peace, none but a claim
 * being pressed. Only a change is ordered.
 */
function declareAim(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  let verb: AimVerb | null = null, at = -1;
  for (let e = 0; e < O && verb !== 'take'; e++) {
    if (s.stance[o * O + e] !== STANCE.war || s.commit[o * O + e] !== COMMIT.full) continue;
    if (aimAgainst(w, o, e) === 'take' && g.capital[e] >= 0 && s.holder[g.capital[e]] === e) { verb = 'take'; at = g.capital[e]; }
    else if (g.capital[o] >= 0 && s.holder[g.capital[o]] === o) { verb = 'protect'; at = g.capital[o]; }
  }
  // At peace a take aim is a claim being pressed, which keeps or drops it itself.
  if (verb === null && s.aim[o] === AIM.take && !atWarWithAnyone(s, O, o)) return [];
  if ((verb ? AIM[verb] : AIM.none) === s.aim[o] && (verb === null || s.aimAt[o] === at)) return [];
  return [{ owner: o, origin: 'habit', act: { verb: 'aim', aim: verb, at } }];
}

/**
 * A new government offers every enemy peace on current lines. An AI nation's offer also accepts one
 * already standing; the player's nation only offers, so the player still decides whether to accept.
 */
function newGovernment(w: World, o: number, player: number): Order[] {
  const s = w.state, O = w.geo.owners.length, out: Order[] = [];
  for (let b = 0; b < O; b++) {
    if (s.stance[o * O + b] !== STANCE.war || s.offers[o * O + b] || (o === player && s.offers[b * O + o])) continue;
    out.push({ owner: o, origin: 'habit', act: { verb: 'peace', with: b, why: WHY.fallen } });
  }
  return out;
}

/**
 * The entry rule, the same for every AI nation: against each nation it is not allied with, what it has
 * at stake (stakes.ts) brings a limited war (air strikes, and fleets to break a blockade) or a full
 * one, beside the nation its weightiest reasons are for, and the order names them. Short of a limited
 * war, it arms a partner (aid).
 */
function enterWars(rd: Reading): Order[] {
  const { w, o } = rd, s = w.state, O = w.geo.owners.length;
  const out: Order[] = [];
  for (let a = 0; a < O; a++) {
    if (a === o || s.stance[o * O + a] === STANCE.ally || !atWarWithAnyone(s, O, a)) continue;
    const st = stake(rd, o, a), fighting = s.stance[o * O + a] === STANCE.war;
    if (st.level <= (fighting ? s.commit[o * O + a] : COMMIT.none)) continue;
    const weight = new Float64Array(O);
    for (const x of st.reasons) if (x.for !== o && s.stance[o * O + x.for] !== STANCE.war) weight[x.for] += x.value;
    let beside = -1;
    for (let v = 0; v < O; v++) if (weight[v] > 0 && (beside < 0 || weight[v] > weight[beside])) beside = v;
    if (beside < 0 && !fighting) continue;
    const level = st.level as Exclude<Commit, 0>;
    out.push({ owner: o, origin: 'habit', act: beside >= 0 ? { verb: 'enter', against: a, level, beside, reasons: st.reasons } : { verb: 'enter', against: a, level, reasons: st.reasons } });
  }
  return out;
}

/** Share of a base's planes given to a partner at war at each review. A guess. */
const AID_SHARE = 0.1;
/** Fewest planes at a base worth sending as a gift. A guess. */
const MIN_GIFT = 20;
/** Share of its snapshot air force a nation keeps whatever its partners need. A guess. */
const AID_KEEP = 0.7;

/**
 * A partner at war gets a share of the planes at the giver's nearest base, flown to the partner's
 * home airfield with the most planes, as the giver has seen them, and no enemy on it: one gift in the
 * air at a time, and never below the share of its own air force the giver keeps.
 */
function aid(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length, R = g.regions.length;
  const out: Order[] = [];
  const planes = (r: number, x: number) => rd.forces(x, r, TALLY.aircraft);
  let needed = false;
  for (let b = 0; b < O && !needed; b++) needed = g.partners[o * O + b] !== 0 && atWarWithAnyone(s, O, b);
  if (!needed) return out;
  let own = 0;
  for (let r = 0; r < R; r++) own += planes(r, o);
  if (own < AID_KEEP * g.planes0[o]) return out;
  for (let b = 0; b < O; b++) {
    if (!g.partners[o * O + b] || !atWarWithAnyone(s, O, b)) continue;
    if (rd.intents.some((it) => it.verb === 'give' && it.recipient === b && it.status === 'moving')) continue;
    let field = -1;
    for (let r = 0; r < R; r++) {
      if (s.holder[r] !== b || g.homeOwner[r] !== b) continue;
      let hostile = false;
      for (let e = 0; e < O && !hostile; e++) hostile = s.stance[b * O + e] === STANCE.war && seen(rd, e, r) > 0;
      if (!hostile && (field < 0 || planes(r, b) > planes(field, b))) field = r;
    }
    if (field < 0) continue;
    // Gifts come from air bases ashore, not from a carrier's deck.
    let base = -1;
    for (let r = 0; r < R; r++) {
      if (g.regions[r].kind !== 'land' || planes(r, o) < MIN_GIFT) continue;
      if (base < 0 || distanceKm(g, r, field) < distanceKm(g, base, field)) base = r;
    }
    if (base >= 0) out.push({ owner: o, origin: 'habit', act: { verb: 'give', forms: pick(rd, base, 'air', AID_SHARE), to: field } });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Peace: offered or accepted on current lines (the same act), by the first branch that holds. The
// branch is the peace's why (State.why), so the panel and the tests can say why a war ended.

/** Share of its home people under enemy rule at which a nation sues for peace. A guess. */
const SUE_LOST = 0.25;
/** Share of its people backing the war below which a nation sues for peace. A guess. */
const SUE_WAR = 0.35;
/**
 * Days without land changing hands after which a nation the war gains nothing offers or accepts peace
 * on current lines. In Korea the sides opened talks in July 1951, weeks after the front settled; a
 * season is a guess.
 */
const IDLE_PATIENCE = 120;
/** The same for a nation holding enemy land, starving the enemy by blockade, or with land to win back: Korea's talks ran two more years. A guess. */
const HOLD_PATIENCE = 360;
/** Share of food and energy (added) a blockaded people must go without for the blockade to bite. A guess. */
const SIEGE_BITES = 0.1;

/**
 * Peace with each enemy, by the first branch that holds. It sues when it has lost a quarter of its
 * people to enemy rule, its people have turned against the war, or its government has fallen over
 * it. The war is quiet when neither side holds the other's land and neither is on the way to or
 * striking the other. It is done when the nation entered for others and none of them fights on. Its
 * aim is out of reach when it holds a standing offer, fights to take the enemy's land, and the sea and
 * air odds it reads in the theatre, counting every nation now fighting it at its commitment, have
 * fallen under those at which a pressing claimant stands down. It is stalled when no land has changed
 * hands between them for longer than its patience.
 */
function peace(rd: Reading, fallen: boolean): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  let home = 0, lost = 0;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.homeOwner[r] !== o) continue;
    const people = peopleIn(s, r);
    home += people;
    if (s.holder[r] !== o) lost += people;
  }
  const war = warSupport(rd);
  const suing = fallen || (home > 0 ? lost / home > SUE_LOST || (war >= 0 && war < SUE_WAR) : forcesLost(rd) > SUE_FORCES);
  const out: Order[] = [];
  for (let b = 0; b < O; b++) {
    if (s.stance[o * O + b] !== STANCE.war || s.offers[o * O + b]) continue;
    const why = suing ? WHY.suing : quiet(rd, b, lost) ? WHY.quiet : done(rd, b) ? WHY.done : outOfReach(rd, b) ? WHY.reach : stalled(rd, b) ? WHY.stalled : WHY.none;
    if (why !== WHY.none) out.push({ owner: o, origin: 'habit', act: { verb: 'peace', with: b, why } });
  }
  return out;
}

/**
 * The war is over in all but name when neither side holds the other's land, no enemy stands on
 * ground of this nation, its allies or the nations it fights beside, or in the seas off it, and no
 * attack between them is under way: none of its own, and none it has seen raid or fight its side
 * since the war began or land last changed hands, RAID_DAYS ago or more.
 */
function quiet(rd: Reading, b: number, lost: number): boolean {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  const beside = (x: number) => side(s, O, o, x) || (x >= 0 && s.stance[o * O + x] === STANCE.peace && s.stance[x * O + b] === STANCE.war);
  if (lost > 0 || s.day - s.front[o * O + b] < RAID_DAYS || rd.intents.some((it) => attacking(w, it, (x) => side(s, O, b, x))) ||
    rd.raids.some((x) => x.by === b && beside(s.holder[x.onto])) || rd.report.battles.some((x) => x.sides.includes(b) && x.sides.some(beside))) return false;
  for (let r = 0; r < g.regions.length; r++) {
    const h = s.holder[r], home = g.homeOwner[r];
    if (home === b && h === o) return false;
    if (beside(home) && (h !== home || seen(rd, b, r) > 0)) return false;
    if (g.regions[r].kind === 'sea' && seen(rd, b, r) > 0 && offCoast(g, s, r, beside)) return false;
    // Its own fleet on station off the enemy's coast is a blockade still at work.
    if (g.regions[r].kind === 'sea' && rd.own(r, TALLY.sailors) > 0 && offCoast(g, s, r, (x) => x === b)) return false;
  }
  return true;
}

/**
 * Whether x is in its war with b in its own right: one of them started it, or b entered it beside an
 * ally that x fights in its own right (China beside North Korea against the South that attacked it).
 */
function principal(s: State, O: number, x: number, b: number): boolean {
  if (s.started[x * O + b] === 1 || s.started[b * O + x] === 1) return true;
  for (let v = 0; v < O; v++) {
    if (v !== b && v !== x && s.stance[b * O + v] === STANCE.ally && s.stance[v * O + x] === STANCE.war && (s.started[v * O + x] === 1 || s.started[x * O + v] === 1)) return true;
  }
  return false;
}

/**
 * Whether o, which entered the war for an ally or partner, is done with it: nobody it entered for
 * fights on in a war it started or was attacked in, and o has no reason of its own left. Two that both
 * only entered do not hold each other in it.
 */
function done(rd: Reading, b: number): boolean {
  const { w, o } = rd, s = w.state, O = w.geo.owners.length;
  return !principal(s, O, o, b) && !standsBy(rd, b) && stake(rd, o, b).level === COMMIT.none;
}

/** Whether o fights b beside an ally or partner that fights b in its own right. */
function standsBy(rd: Reading, b: number): boolean {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  if (principal(s, O, o, b)) return false;
  for (let v = 0; v < O; v++) if (v !== o && s.stance[v * O + b] === STANCE.war && principal(s, O, v, b) && (side(s, O, o, v) || g.partners[o * O + v] === 1)) return true;
  return false;
}

/**
 * Whether the land o fights b for is out of reach: b has offered peace, o's aim is to take b's land,
 * and its sea and air odds in the theatre of b's capital, as it reads them now, are under those at
 * which a pressing claimant stands down.
 */
function outOfReach(rd: Reading, b: number): boolean {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  if (!s.offers[b * O + o] || aimAgainst(w, o, b) !== 'take' || g.capital[b] < 0) return false;
  return opening(rd, b, g.capital[b], 'take', BACKDOWN_ODDS).odds < BACKDOWN_ODDS;
}

/** Whether no land has changed hands between o and b for longer than o's patience, with nobody it stands by still fighting. */
function stalled(rd: Reading, b: number): boolean {
  const s = rd.w.state, O = rd.w.geo.owners.length;
  return !standsBy(rd, b) && s.day - s.front[rd.o * O + b] >= patience(rd, b);
}

/**
 * How long a nation fights on while no land changes hands with an enemy. One the war gains nothing
 * tires first; one holding the enemy's land, starving it by blockade, or with its own land still to
 * win back holds out longer. Falling backing for the war at home, or for a distant power its losses,
 * shortens either.
 */
function patience(rd: Reading, b: number): number {
  const { w, o } = rd, g = w.geo, s = w.state;
  let stake = false;
  for (let r = 0; r < g.regions.length && !stake; r++) {
    if (g.regions[r].kind !== 'land') continue;
    stake = (g.homeOwner[r] === b && s.holder[r] === o) || (g.homeOwner[r] === o && s.holder[r] === b);
  }
  const days = stake || starving(rd, b) ? HOLD_PATIENCE : IDLE_PATIENCE;
  const war = warSupport(rd), seed = seedOf(g, s, o, KIND.war);
  const will = war >= 0 ? (seed > 0 ? Math.min(1, war / seed) : 1) : Math.max(0, 1 - forcesLost(rd) / SUE_FORCES);
  return days * will;
}

/** Whether the nation's fleets close most of b's sea lanes and b's people go hungry or dark: a blockade that bites. */
function starving(rd: Reading, b: number): boolean {
  const { closed, hunger, dark } = siege(rd, rd.o, b);
  return closed >= BLOCKADE_SHUT && hunger + dark > SIEGE_BITES;
}

/** Share backing the war over the home land the reader still holds, or -1 where it has no people on the map. */
const warSupport = (rd: Reading) => rd.poll(rd.o, KIND.war);

/** Whether a nation is this one or its ally. */
function side(s: State, O: number, o: number, x: number): boolean {
  return x >= 0 && (x === o || s.stance[o * O + x] === STANCE.ally);
}

/** Whether a live intent of the reader's is an attack on a side: a take, a strike, or a fleet bound for its seas. */
function attacking(w: World, it: Intent, onSide: (x: number) => boolean): boolean {
  const { geo: g, state: s } = w;
  if ((it.status !== 'moving' && it.status !== 'flying') || it.verb === 'give') return false;
  const to = it.path[it.path.length - 1];
  if (it.verb === 'move') return g.regions[to].kind === 'sea' && offCoast(g, s, to, onSide);
  return onSide(s.holder[to]);
}
