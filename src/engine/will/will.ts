// Pressing a claim: how a nation at peace comes to start a war of choice. It needs a motive (its
// constitution claims a rival's land), a public that backs a war, and an opening: the sea and air
// weight it sees in the theatre over the rival's and that of every nation it predicts would fight for
// the rival (stakes.ts opening). It then sets its aim and gathers its troops where the rival can see
// them. At each review it reads the opening again. It strikes once it has prepared, the land odds and
// the sea are its own and the crossing window is open; it stands down when the opening closes or the
// press drags on, and then lets a year pass before it presses again. No dice: runs differ by what the
// world does to polls and forces.

import { NAMING, TALLY, peopleOf, pickForms, type FormRef, type Tally } from '../formations';
import { AIM, LANDING_KM, claims } from '../aims';
import { distanceKm, linkBetween } from '../laws/shared';
import type { Params } from '../rules';
import type { DayReport, Word } from '../report';
import type { Arm, Intent, Order } from '../orders';
import { COMMIT, FOOTING, FORCE, KIND, MAX_FORMATIONS, SETTING, SETTINGS, STANCE, commitment, debtYears, type Footing, type State, type World } from '../world';
import { POSTURES, postureOf, type PostureName } from '../postures';
import { read, type Reading, type RivalSeen } from './read';
import { CONSENT_WAR, THEATRE_KM, opening, stake, theatre, type Opening } from './stakes';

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
  const down = (why: PressWhy) => step(why, [drop, ...homeward(rd)]);
  if (rd.poll(o, KIND.war) < CONSENT_WAR) return down('home');
  if (op.odds < BACKDOWN_ODDS) return down('deterred');
  if (held > PRESS_DAYS) return down('window');
  const from = staging(rd, at);
  if (from < 0) return null;
  if (held <= REVIEW_DAYS) {
    return step('gather', rd.reserves(from).map((r) => ({ owner: o, origin: 'habit', act: { verb: 'move', forms: parts(rd, r, BUILDUP_SHARE), to: from } })));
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
    const to = f.naming[i] === NAMING.garrison ? f.nameOf[i] : parentAt.get(f.nameOf[i]) ?? -1;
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
// Footing: how a nation at peace stands toward each other nation, from the gatherings it has seen
// near its land and the land it protects, and what each rung does. Every act is an ordinary order.

/** Why a nation stands where it does toward another (State.why). */
export const WHY = { none: 0, buildup: 1 } as const;

/** Days a footing holds after it last changed before it may fall: one gathering's ebb does not stand a nation down at once. A guess. */
export const COOL_DAYS = 30;
/** Military budget, as a multiple of the peacetime one, of a nation ready toward a rival: enough to call up reservists. A guess. */
const READY_BUDGET = 1.25;
/** The same for a nation at war in full. A guess. */
const WAR_BUDGET = 2;
/** Share of a garrison or fleet sent to a threat; the rest stays where it is. A guess. */
const SEND_SHARE = 0.5;
/** Fewest troops or sailors worth sending. A guess. */
const MIN_SEND = 2000;
/** Days of arrivals a nation counts when it weighs what it would have at stake were a gathering to cross. A guess, as stakes.ts HORIZON. */
const CROSSING_DAYS = 30;

/** Where o stands toward b, in one word: at war (limited or full), pressing a claim on b, or its footing. */
export type Level = 'calm' | 'watchful' | 'ready' | 'pressing' | 'limited' | 'full';

export function level(s: State, O: number, o: number, b: number): Level {
  if (s.stance[o * O + b] === STANCE.war) return s.commit[o * O + b] === COMMIT.full ? 'full' : 'limited';
  if (s.aim[o] === AIM.take && s.aimAt[o] >= 0 && s.holder[s.aimAt[o]] === b) return 'pressing';
  return (['calm', 'watchful', 'ready'] as const)[s.footing[o * O + b]];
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
    // Once above calm, a footing holds while a smaller rise is still there: one count's wobble does not stand it down.
    let now = s.footing[i] as Footing;
    const answer = answering(rd, b), seen = answer ? null : rd.gathering(b);
    const want: Footing = seen ? FOOTING.ready : answer ? FOOTING.calm
      : rd.gathering(b, now === FOOTING.calm ? 'watch' : 'still') ? Math.max(now, FOOTING.watchful) as Footing : FOOTING.calm;
    if (want > now || (want < now && s.day - s.footingDay[i] >= COOL_DAYS)) {
      out.push({ owner: o, origin: 'habit', act: { verb: 'footing', toward: b, footing: want, why: want === FOOTING.calm ? WHY.none : WHY.buildup } });
      eased ||= want === FOOTING.calm;
      now = want;
    }
    tense ||= now !== FOOTING.calm;
    if (now !== FOOTING.ready) continue;
    ready = true;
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
  return [...out, ...budget(rd, ready)];
}

/**
 * Whether b's forces near o are an answer to o: b stands above calm toward o or a friend of o, or
 * stood down from it within COOL_DAYS and is sending its forces home. Footings are public: their
 * warnings and budgets are.
 */
function answering(rd: Reading, b: number): boolean {
  const { w, o } = rd, s = w.state, O = w.geo.owners.length;
  for (let x = 0; x < O; x++) {
    if (x !== o && !friends(rd, o, x)) continue;
    const i = b * O + x;
    if (s.footing[i] !== FOOTING.calm || (s.footingDay[i] >= 0 && s.day - s.footingDay[i] < COOL_DAYS)) return true;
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
    if (base >= 0 && rd.own(r, TALLY.airmen) > 0 && !sending(rd, base)) out.push({ owner: o, origin: 'habit', act: { verb: 'move', forms: pick(rd, r, 'air'), to: base } });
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
      words.push({ owner: o, toward: b, footing, why: s.why[i], seen: footing === FOOTING.calm ? null : rd.gathering(b, footing === FOOTING.watchful ? 'watch' : 'gather') });
    }
  }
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
      const seen = rd.gathering(b, 'still');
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
  return [...changes].map(([posture, forms]) => ({ owner: o, origin: 'habit', act: { verb: 'posture', forms, posture } }));
}
