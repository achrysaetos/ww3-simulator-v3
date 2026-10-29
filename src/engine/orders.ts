// One order type for the player and every AI nation. An order is an owner applying a verb to a
// target. It becomes an intent, and intents become reactions in the daily step, so an order takes
// as long as the world allows. Limits are consequences: an order the world can start but not finish
// stalls and says why. One it could never start, such as a landing with no ships to lift it, is
// refused with the reason, and nothing happens.

import { AIM, aimRefusal, type AimVerb } from './aims';
import { sayReasons, type Reason } from './will/stakes';
import type { Step } from './report';
import {
  BUILD, BUILDS, COMMIT, EQUIP_KINDS, FOOTING, EQUIP_NAMES, FORCE, FORM, GOOD, GOODS, SITE_BUILDS, STANCE, SETTINGS, depthKm,
  type BuildKind, type Commit, type EquipKind, type Footing, type Geography, type SiteBuildKind, type State, type World,
} from './world';
import { buildTerms } from './build';
import { effectivePorts, isBuilt, progress, siteWord, slotOf } from './sites';
import { believed, believedEnemies, strikeUnseen, strikesAt, watch } from './knowledge';
import type { Params } from './rules';
import { BANS, banAt, giveMoney } from './statecraft';
import { ARM_KINDS, MAX_FORMATIONS, NAMING, START_READINESS, TALLY, addFormation, firesSalvos, isForming, flies, forcesAt, holds, kitOf, peopleOf, refPeople, type FormRef, type Tally, type TallyKind } from './formations';
import { seaStateIn } from './season';
import { reservistsLeft } from './laws/convert';
import { POSTURE_SAYS, postureIndex, type PostureName } from './postures';
import { atWar, distanceKm, friendly, linkBetween } from './laws/shared';

export type { FormRef };

export type Verb = 'take' | 'hold' | 'fly' | 'give' | 'move' | 'change' | 'watch';

/** Which of a place's forces a pick sends: all of them, one arm, what flies missions (air wings and carriers), or troops with the ships that carry them (formations.ts ARM_KINDS). */
export type Arm = 'all' | 'fleet' | 'army' | 'air' | 'flying' | 'landing';

/** Orders that send forces name the formations they send (formations.ts pickForms turns "half of Seoul" into refs). */
export type Act =
  /**
   * With `attack`, a move at sea is an attack on that nation's ships there, at peace with it until now:
   * it means war. With `rest`, the formations rest at `to`, ground of their side's, until ready again,
   * then go back to where they set out from (restingOf).
   */
  | { readonly verb: 'move' | 'take' | 'give'; readonly forms: readonly FormRef[]; readonly to: number; readonly attack?: number; readonly rest?: true }
  /** The holder's people leave a district of its own along its links while `on` holds, ahead of a battle (laws/people). */
  | { readonly verb: 'evacuate'; readonly at: number; readonly on: boolean }
  /** The fleets spread over the seas along that coast. */
  /** With `quarantine`, a nation at peace with the coast's holder inspects its energy shipping instead: no war (designs/ladder.md 2.2). */
  | { readonly verb: 'blockade'; readonly forms: readonly FormRef[]; readonly coast: number; readonly quarantine?: true }
  /** A day's flying by these air wings over a place, or with `site` at one site in it (`to` is then the site's region): over hostile ground or enemy forces they strike, anywhere else they cover the sky. */
  /**
   * With `attack`, the wings strike that nation's forces seen at sea there, at peace with it until now: it
   * means war. With `look`, a pair of its aircraft flies one look over the place, at peace or at war, and strikes nothing.
   */
  | { readonly verb: 'fly'; readonly forms: readonly FormRef[]; readonly to: number; readonly site?: number; readonly attack?: number; readonly look?: true }
  /** These formations stop where they stand; wings on a mission stand down. */
  | { readonly verb: 'hold'; readonly forms: readonly FormRef[] }
  /** These formations take up a posture of their arm (postures.ts); the orders their old one gave end. */
  | { readonly verb: 'posture'; readonly forms: readonly FormRef[]; readonly posture: PostureName }
  /** Set the kind of heavy equipment the nation's arms works make, or -1 for whatever its army is furthest short of. */
  | { readonly verb: 'produce'; readonly kind: EquipKind | -1 }
  /** Set what the nation's will aims at, or with no aim drop it; a claimant stepping down to its floor says why in the day's words (report.words). */
  | { readonly verb: 'aim'; readonly aim: AimVerb | null; readonly at: number; readonly step?: Step }
  | { readonly verb: 'change'; readonly setting: number; readonly value: number }
  /** Offer peace on current lines, or accept one standing; `why` (will/will.ts WHY) is kept in State.why for the pair. */
  | { readonly verb: 'peace'; readonly with: number; readonly why?: number }
  | { readonly verb: 'trade'; readonly with: number; readonly open: boolean }
  /** Withhold one good from a nation, or with `good` BOYCOTT stop buying a share of its goods; `on` false lifts it (statecraft.ts). */
  | { readonly verb: 'ban'; readonly with: number; readonly good: number; readonly on: boolean }
  /** Give money from the treasury to another nation's; it lands at once. */
  | { readonly verb: 'aid'; readonly to: number; readonly usd: number }
  /**
   * Enter a war already under way against `against`, fighting beside `beside`, which `against` must be
   * at war with; or, already at war, commit further. Full commitment makes `beside` an ally. Entering
   * someone else's war starts none, so habits may do it. `reasons` are why (will/stakes.ts), named in the note.
   */
  | { readonly verb: 'enter'; readonly against: number; readonly level: Exclude<Commit, 0>; readonly beside?: number; readonly reasons: readonly Reason[] }
  /** Build something in a region the owner holds, paid from its treasury over the build time (build.ts). */
  | { readonly verb: 'build'; readonly at: number; readonly what: BuildKind }
  /** Raise a battalion of `people` from the nation's reservists in a town of its own, named for it: they report over raiseDays, each paid from the treasury. */
  | { readonly verb: 'raise'; readonly at: number; readonly people: number }
  /**
   * Stand at a footing toward a nation at peace with it, for a reason (will/will.ts WHY). A rise is a
   * public warning and a fall a stand-down, both in the day's words (report.words); a claimant whose
   * press becomes a quarantine says why with `step`. A nuclear power's threat, and its withdrawal,
   * is a footing too, toward a nation at peace or at war with it.
   */
  | { readonly verb: 'footing'; readonly toward: number; readonly footing: Footing; readonly why: number; readonly step?: Step };

export interface Order {
  readonly owner: number;
  readonly act: Act;
  /** 'will' is the player; 'habit' is the nation carrying on by itself; 'posture' a formation's standing order (postures.ts). Will overrides habit. */
  readonly origin: Origin;
}

export type Origin = 'will' | 'habit' | 'posture';

/** 'moving' and 'flying' are the live states; the rest are ends. */
export type IntentStatus = 'moving' | 'flying' | 'arrived' | 'impossible' | 'cancelled';

export interface Intent {
  readonly id: number;
  readonly owner: number;
  readonly verb: 'move' | 'take' | 'give' | 'fly';
  readonly origin: Origin;
  readonly path: readonly number[];
  /** Where its lead wave is: the index on the path of the furthest region its troops (or, with none, its forces) have reached, and km on toward the next. */
  at: number;
  progressKm: number;
  /** What holds its troops up today, or null when nothing waits. */
  stall: Stall | null;
  /** For a gift, the nation it is for; -1 otherwise. */
  readonly recipient: number;
  /** For a strike aimed at one site, the site; -1 otherwise. */
  readonly site: number;
  /** A move to rest at the end of its path: once ready again its formations go back to where it set out from (postures.ts rejoin). */
  readonly rest?: true;
  /** A one-day look over the target by a pair of aircraft, which strikes nothing (laws/contest airLaws). */
  readonly look?: true;
  /** Troops, ships and planes this group carries: what its formations hold where they stand, refreshed each day. */
  readonly carry: number[];
  /** Armour, artillery and air defence moving with the troops: the kit of the formations it carries. */
  readonly kit: number[];
  /** The formations it carries, carry and kit their sums where they stand; for a mission, the wings that fly it. */
  forms: number[];
  /** Parts of formations it sends, split off on its first day, when it forms up; then empty. */
  split: FormRef[];
  /** Where its troops come ashore, -1 if they never cross water. */
  readonly beach: number;
  /** When it was expected to arrive, as estimated when it was given (plan). */
  readonly eta: Arrival;
  status: IntentStatus;
  reason: string;
  readonly issuedDay: number;
}

export type Issued =
  | { readonly ok: true; readonly intent?: Intent; readonly note: string }
  | { readonly ok: false; readonly reason: string };

/** What a group is made of, which decides where it can go: troops need land or ships to carry them, ships need water or a port. */
interface Mover { readonly troops: boolean; readonly ships: boolean; readonly planes: boolean }

function moverAt(t: Tally, O: number, owner: number, from: number, arm: Arm): Mover {
  const has = (f: number) => ARM_KINDS[arm].includes(f) && forcesAt(t, O, from, owner, f as TallyKind) > 0;
  return { troops: has(FORCE.troops), ships: has(FORCE.ships), planes: has(FORCE.planes) };
}

/**
 * Shortest path by km that the owner's forces of an arm at `from` can travel. `afloat` lets a
 * landing's troops sail whether or not ships stand with them.
 */
export function findPath(g: Geography, s: State, t: Tally, owner: number, from: number, to: number, arm: Arm = 'all', afloat = false): number[] | null {
  return pathOf(g, s, owner, from, to, moverAt(t, g.owners.length, owner, from, arm), afloat);
}

/** A route that keeps off land held by an enemy at war, except the destination, or null. */
export function findSafePath(g: Geography, s: State, t: Tally, owner: number, from: number, to: number, arm: Arm = 'all'): number[] | null {
  return route(g, s, owner, from, to, moverAt(t, g.owners.length, owner, from, arm), true)?.path ?? null;
}

function pathOf(g: Geography, s: State, owner: number, from: number, to: number, m: Mover, afloat = false): number[] | null {
  const any = route(g, s, owner, from, to, m, false, afloat);
  if (!any) return null;
  const safe = route(g, s, owner, from, to, m, true, afloat);
  return safe && safe.km <= SAFE_DETOUR * any.km ? safe.path : any.path;
}

/** How much longer than the shortest route a way round enemy ground may be. A guess. */
const SAFE_DETOUR = 1.5;

const hasCoast = (g: Geography, r: number) => {
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) if (g.links[g.adjLink[k]].kind === 'coast') return true;
  return false;
};

/**
 * Shortest route by km. Ground forces never cross land of a nation they are at peace with, other
 * than their own, an ally's or the destination; a safe route also keeps off land held by an enemy.
 * Troops that sail come ashore where they were sent when it has a coast, and otherwise on the coast
 * nearest the way there.
 */
function route(g: Geography, s: State, owner: number, from: number, to: number, m: Mover, safe: boolean, afloat = false): { path: number[]; km: number } | null {
  const O = g.owners.length, target = s.holder[to];
  const hasTroops = m.troops;
  const hasShips = m.ships || (afloat && hasTroops);
  const flying = !hasShips && !hasTroops && m.planes;
  const beach = g.regions[to].kind === 'land' && hasCoast(g, to) ? to : -1;
  const canEnter = (r: number) => {
    const k = g.regions[r].kind;
    if (flying) return true;
    const h = s.holder[r];
    if (k === 'land' && r !== to && h >= 0 && h !== owner) {
      // The destination's holder counts as an enemy: an order to take its land starts the war.
      const stance = h === target ? STANCE.war : s.stance[owner * O + h];
      if (stance === STANCE.peace || (safe && stance === STANCE.war)) return false;
    }
    if (k === 'sea') return hasShips;
    if (!hasTroops && hasShips) return r === to; // a fleet sails into port only at the end
    return true;
  };
  const n = g.regions.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  dist[from] = 0;
  // A binary heap would be faster; paths are found once per order, so a simple frontier is enough.
  const frontier: number[] = [from];
  while (frontier.length) {
    let bi = 0;
    for (let i = 1; i < frontier.length; i++) if (dist[frontier[i]] < dist[frontier[bi]]) bi = i;
    const u = frontier[bi];
    frontier[bi] = frontier[frontier.length - 1];
    frontier.pop();
    if (done[u]) continue;
    done[u] = 1;
    if (u === to) break;
    for (let k = g.adjStart[u]; k < g.adjStart[u + 1]; k++) {
      const l = g.links[g.adjLink[k]];
      const v = l.a === u ? l.b : l.a;
      // Ships cross no land, so troops sailing with them embark where they start: once ashore they stay ashore.
      if (l.kind === 'air' && !flying) continue;
      if (done[v] || !canEnter(v) || (hasShips && u !== from && g.regions[u].kind === 'land' && g.regions[v].kind === 'sea')) continue;
      if (beach >= 0 && v !== beach && g.regions[u].kind === 'sea' && g.regions[v].kind === 'land') continue;
      const d = dist[u] + l.km;
      if (d < dist[v]) {
        dist[v] = d;
        prev[v] = u;
        frontier.push(v);
      }
    }
  }
  if (dist[to] === Infinity) return null;
  const path: number[] = [];
  for (let v = to; v >= 0; v = prev[v]) path.push(v);
  return { path: path.reverse(), km: dist[to] };
}

/** What sets the pace of a move: the march, a link's daily passage by road and rail, the beach, too few ships, or the sea state. */
export type Bound = 'march' | 'road' | 'lift' | 'beach' | 'season';

/** The days on which a move's first and last troops reach where they were sent (Infinity: never), and what sets that pace. */
export interface Arrival { readonly first: number; readonly last: number; readonly bound: Bound }

/** Why a move's troops wait today: where they wait to cross to, how many, and what a day passes there. */
export interface Stall { readonly bound: Exclude<Bound, 'march'>; readonly region: number; readonly to: number; readonly waiting: number; readonly perDay: number; readonly berths: number }

/** How formations would go somewhere: the plan the drag tag shows, the will weighs and the order then runs. */
export interface Plan {
  readonly from: number;
  readonly path: readonly number[];
  /** Where the troops put to sea and where they come ashore, -1 if they never cross water. */
  readonly port: number;
  readonly beach: number;
  /** The idle fleets at the port taken along to lift the troops. */
  readonly lift: readonly FormRef[];
  /** Troop berths of all the order's fleets, and the troops a day they land in today's seas; 0 for a move that never sails. */
  readonly berths: number;
  readonly liftPerDay: number;
  /** The screen the move would leave behind (screenFor): where, and how many troops. */
  readonly screens: readonly { readonly region: number; readonly people: number }[];
  readonly arrival: Arrival;
}

/** guess: the furthest ahead an arrival is worked out; a move that would take longer is refused. */
const PLAN_DAYS = 730;

/**
 * How these formations would go to `to`, or why they cannot. It reads only the owner's own
 * formations, the map, the ports and the seasons, never the enemy, so the player and every AI nation
 * see the same plan before they commit. Refs to formations that are gone are passed over. Ships in
 * `taken` are spoken for, as by the plan of another place's troops in the same drag.
 */
export function plan(w: World, P: Params, intents: readonly Intent[], owner: number, forms: readonly FormRef[], to: number, taken: ReadonlySet<number> = new Set()): Plan | { readonly refusal: string } {
  const g = w.geo, s = w.state, f = s.forms;
  const live = forms.filter((r) => f.alive[r.slot] && f.gen[r.slot] === r.gen && f.owner[r.slot] === owner);
  if (!live.length) return { refusal: 'no forces there to send' };
  const from = f.region[live[0].slot];
  if (live.some((r) => f.region[r.slot] !== from)) return { refusal: 'the formations stand in different places' };
  if (from === to) return { refusal: 'already there' };
  const carry = [0, 0, 0];
  for (const r of live) carry[f.arm[r.slot]] += refPeople(g, s, r);
  const m: Mover = { troops: carry[FORCE.troops] > 0, ships: carry[FORCE.ships] > 0, planes: carry[FORCE.planes] > 0 };
  let path = pathOf(g, s, owner, from, to, m) ?? (m.troops && !m.ships ? pathOf(g, s, owner, from, to, m, true) : null);
  if (!path) return { refusal: 'no route the force can travel' };
  let leg = m.troops ? seaLegOf(g, P, path) : null;
  if (m.troops && !leg && g.regions[to].kind === 'sea') return { refusal: 'troops cannot stay at sea; send the fleets' };
  let lift: FormRef[] = [];
  if (leg) {
    // The port's idle fleets carry them; from a beach on enemy ground, the fleets standing off it.
    // The ships of an order carrying these troops are theirs to sail on.
    const named = new Set(live.map((r) => r.slot)), busy = busySlots(intents.filter((it) => !it.forms.some((i) => named.has(i))), owner);
    for (const i of taken) busy.add(i);
    const idle = (at: number, held = false) => {
      const out: FormRef[] = [];
      for (let i = 0; i < MAX_FORMATIONS; i++) {
        if (f.alive[i] && f.owner[i] === owner && f.region[i] === at && f.arm[i] === FORCE.ships && !named.has(i) && busy.has(i) === held && holds(g, s, i, FORM.lift) > 0) out.push({ slot: i, gen: f.gen[i] });
      }
      return out;
    };
    lift = idle(from);
    const ships = live.some((r) => f.arm[r.slot] === FORCE.ships), enemyGround = s.holder[from] >= 0 && atWar(s, g.owners.length, owner, s.holder[from]);
    if (!lift.length && !ships && enemyGround) lift = idle(path[1]);
    // Troops with no ships where they stand march to the nearest port in reach where idle ships wait, and sail from there.
    const via = !lift.length && !ships && !enemyGround && g.regions[from].kind === 'land' ? embarkVia(g, s, owner, from, to, m, (r) => idle(r).length > 0) : null;
    if (via) {
      path = via;
      leg = seaLegOf(g, P, path)!;
      lift = idle(path[leg.port]);
    } else if (!lift.length && !ships && !enemyGround) {
      const other = embarkVia(g, s, owner, from, to, m, (r) => idle(r, true).length > 0);
      if (other) return { refusal: `no ships at ${g.regions[from].name} to carry them; those at ${g.regions[other[seaLegOf(g, P, other)!.port]].name} carry another order` };
    }
  }
  const sent = [...live, ...lift];
  const berths = leg ? sent.reduce((a, r) => a + (f.arm[r.slot] === FORCE.ships ? holds(g, s, r.slot, FORM.lift) * refPeople(g, s, r) / Math.max(peopleOf(g, s, r.slot), 1e-9) : 0), 0) : 0;
  if (leg && berths <= 0) return { refusal: noLift(g, s, owner, from) };
  const movers = sent.map((r, k): Walker => ({ arm: f.arm[r.slot], kin: k, people: refPeople(g, s, r), hop: Math.max(0, path.indexOf(f.region[r.slot])), km: 0, aboard: f.aboard[r.slot] >= 0 }));
  const arrival = estimate(g, s, P, owner, path, leg, berths, movers, s.day);
  if (!Number.isFinite(arrival.first)) return { refusal: `it would take more than ${PLAN_DAYS / 365} years to get there` };
  return {
    from, path, port: leg ? path[leg.port] : -1, beach: leg ? path[leg.land] : -1, lift, berths,
    liftPerDay: leg ? legCapacity(g, s, P, path, leg, berths, s.day).lift : 0,
    screens: screens(g, s, P, intents, owner, from, carry[FORCE.troops]), arrival,
  };
}

/** The formations an owner's live orders carry or are about to split off. */
function busySlots(intents: readonly Intent[], owner: number): Set<number> {
  const out = new Set<number>();
  for (const it of intents) {
    if (it.owner !== owner || it.status !== 'moving') continue;
    for (const i of it.forms) out.add(i);
    for (const r of it.split) out.add(r.slot);
  }
  return out;
}

/** Why troops at `from` cannot put to sea: no fleet there holds troop berths, and where the owner's fleets are instead. */
function noLift(g: Geography, s: State, owner: number, from: number): string {
  const f = s.forms;
  let afloat = false;
  for (let i = 0; i < MAX_FORMATIONS && !afloat; i++) afloat = f.alive[i] === 1 && f.owner[i] === owner && f.arm[i] === FORCE.ships && g.regions[f.region[i]].kind === 'sea';
  return `no ships at ${g.regions[from].name} to carry them${afloat ? '; your fleets are at sea' : ''}`;
}

/** guess: the farthest troops march to a port to put to sea from it, about ten days on foot. */
const EMBARK_KM = 250;

const pathKm = (g: Geography, path: readonly number[]) => path.slice(1).reduce((a, r, k) => a + hopKm(g, path[k], r), 0);

/**
 * The way to `to` for troops at `from` with no ships there: over land to the owner's port within
 * EMBARK_KM where `ready` finds ships, then across, by the port with the shortest way in all. Null when none.
 */
function embarkVia(g: Geography, s: State, owner: number, from: number, to: number, m: Mover, ready: (port: number) => boolean): number[] | null {
  let best: number[] | null = null, bestKm = Infinity;
  for (const r of g.regions) {
    if (r.kind !== 'land' || !r.ports || s.holder[r.id] !== owner || distanceKm(g, from, r.id) > EMBARK_KM || !ready(r.id)) continue;
    const march = r.id === from ? [from] : pathOf(g, s, owner, from, r.id, { troops: true, ships: false, planes: false });
    if (!march || pathKm(g, march) > EMBARK_KM) continue;
    const sail = pathOf(g, s, owner, r.id, to, m, true);
    if (!sail || !sail.some((x) => g.regions[x].kind === 'sea')) continue;
    const km = pathKm(g, march) + pathKm(g, sail);
    if (km < bestKm) { best = [...march, ...sail.slice(1)]; bestKm = km; }
  }
  return best;
}

/** The screen the move would leave in the district it sets out from, if it needs one, with what other orders take from there gone too. */
function screens(g: Geography, s: State, P: Params, intents: readonly Intent[], owner: number, from: number, sent: number): Plan['screens'] {
  const f = s.forms, O = g.owners.length, busy = busySlots(intents, owner);
  let here = 0;
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.region[i] === from && f.arm[i] === FORCE.troops && friendly(s, O, owner, f.owner[i]) && !busy.has(i)) here += peopleOf(g, s, i);
  const people = screenFor(g, s, P, owner, from, here - sent, sent);
  return people > 0 ? [{ region: from, people }] : [];
}

/**
 * The troops a move leaves behind as a screen when it takes its side below a screen's strength in a
 * district the side holds next to enemy ground or enemy push: max(screenFloor, screenPerKm per km of
 * depth), at most screenShare of those leaving. 0 when it needs none. The plan and the move law both ask it.
 */
export function screenFor(g: Geography, s: State, P: Params, owner: number, from: number, staying: number, leaving: number): number {
  const O = g.owners.length, h = s.holder[from];
  if (leaving <= 0 || g.regions[from].kind !== 'land' || h < 0 || !friendly(s, O, owner, h)) return 0;
  const size = Math.max(P.screenFloor, P.screenPerKm * depthKm(g, from));
  if (staying >= size) return 0;
  let faces = false;
  for (let b = 0; b < O && !faces; b++) faces = atWar(s, O, owner, b) && s.push[from * O + b] > 0;
  for (let k = g.adjStart[from]; k < g.adjStart[from + 1] && !faces; k++) {
    const l = g.links[g.adjLink[k]], n = l.a === from ? l.b : l.a, hn = s.holder[n];
    faces = l.kind === 'land' && hn >= 0 && atWar(s, O, owner, hn);
  }
  return faces ? Math.min(size, P.screenShare * leaving) : 0;
}

/**
 * The move law's own day (moveDay) run forward from `start` with nobody in the way: no enemy forces,
 * only enemy-held ground stops a column for the day, and no other order shares a road or a beach.
 * First and last are the days its first and last troops (or, with none, its ships or planes) get
 * there; the bound is what held them up on most days.
 */
function estimate(g: Geography, s: State, P: Params, owner: number, path: readonly number[], leg: SeaLeg | null, berths: number, movers: Walker[], start: number): Arrival {
  const O = g.owners.length, troops = movers.some((m) => m.arm === FORCE.troops);
  const counted = movers.filter((m) => !troops || m.arm === FORCE.troops);
  const days: Record<Stall['bound'], number> = { lift: 0, beach: 0, season: 0, road: 0 };
  const there = (m: Walker) => m.people <= 0 || (m.hop >= stopOf(m, path, leg) && !m.aboard);
  let first = Infinity;
  for (let day = start; day - start <= PLAN_DAYS; day++) {
    const ground: Ground = {
      day, left: new Map(), enemyAt: () => false, assault: () => false, pinned: () => false,
      barred: (r) => s.holder[r] >= 0 && atWar(s, O, owner, s.holder[r]),
      split: (m, _, into) => {
        if (into) return into;
        const x: Walker = { arm: m.arm, kin: m.kin, people: 0, hop: m.hop, km: m.km, aboard: m.aboard };
        movers.push(x);
        if (!troops || m.arm === FORCE.troops) counted.push(x);
        return x;
      },
    };
    const stall = moveDay(g, s, P, path, leg, -1, berths, movers, ground);
    if (stall) days[stall.bound]++;
    if (first === Infinity && counted.some((m) => m.people > 0 && there(m))) first = day + 1;
    if (counted.every(there)) {
      const bound = (['lift', 'beach', 'season', 'road'] as const).reduce<Bound>((b, k) => (days[k] > (b === 'march' ? 0 : days[b as Stall['bound']]) ? k : b), 'march');
      return { first: Math.min(first, day + 1), last: day + 1, bound };
    }
  }
  return { first: Infinity, last: Infinity, bound: 'march' };
}

/**
 * A troop move's crossing: they board at path[port] (the start, or the port they march to) and come
 * ashore at path[land], over `link`, after `km` at sea; the fleets stand off the beach at path[land - 1].
 */
export interface SeaLeg { readonly port: number; readonly land: number; readonly km: number; readonly link: number }

/** A path's crossing for troops, or null when it never puts to sea. A path puts to sea once (route, embarkVia). */
export function seaLegOf(g: Geography, P: Params, path: readonly number[]): SeaLeg | null {
  const sea = (r: number) => g.regions[r].kind === 'sea';
  const first = path.findIndex(sea);
  if (first < 0) return null;
  const port = Math.max(0, first - 1);
  let land = first;
  while (land < path.length && sea(path[land])) land++;
  if (land >= path.length) return null;
  return { port, land, km: P.seaDetour * distanceKm(g, path[port], path[land]), link: linkBetween(g, path[land - 1], path[land]) };
}

/**
 * Troops a day `berths` land across a crossing of `km`, the ships shuttling: each round trip sails
 * there and back and spends turnDays loading and unloading, at most maxTrips a day; `share` is the
 * season's share of a calm day's lift.
 */
export function liftPerDay(P: Params, berths: number, km: number, share: number): number {
  return berths * Math.min(P.maxTrips, 1 / ((2 * km) / P.sailKmPerDay + P.turnDays)) * share;
}

/**
 * What a crossing passes on `day`: what the berths land, what the beach or port at the far end takes,
 * and the season's share both get, which a short inshore crossing does not feel.
 */
export function legCapacity(g: Geography, s: State, P: Params, path: readonly number[], leg: SeaLeg, berths: number, day: number): { lift: number; beach: number; share: number } {
  const zone = g.regions[path[leg.port]].kind === 'sea' ? path[leg.port] : path[leg.port + 1];
  const share = leg.km < P.seaDetour * P.shortCrossingKm ? 1 : seaStateIn(g, zone, day).share;
  return { lift: liftPerDay(P, berths, leg.km, share), beach: hopCapacity(g, s, P, leg.link, day, share), share };
}

/** One formation, or in a plan one ref, as the move rules step it: where it is on the path and whether it is aboard. */
export interface Walker {
  readonly arm: number;
  /** Waves of one formation share it, so a later wave can catch up with the one before. */
  readonly kin: number;
  people: number;
  hop: number;
  km: number;
  aboard: boolean;
}

/** What the move rules read of the world on one day: the law gives the truth, the plan nobody in the way. */
export interface Ground {
  readonly day: number;
  /** Troops each crossing can still pass today, shared by every order: links by id, an order's lift by -1 - its id. */
  readonly left: Map<number, number>;
  /** Enemy forces stand there, so the fighting starts at its border. */
  enemyAt(r: number): boolean;
  /** The order's troops go into r together, as an assault: a take, and enemy forces stand there. */
  assault(r: number): boolean;
  /** Enemy forces stand there or the enemy holds it: a column stops there for the day. */
  barred(r: number): boolean;
  /** Forces standing there fight where they stand. */
  pinned(r: number): boolean;
  /** `people` of m cross as a wave: into `into`, an earlier wave of it just across, or else into a new walker at m's place, which it returns. */
  split(m: Walker, people: number, into: Walker | null): Walker;
}

/** Where a walker's move ends: ships carrying troops stand off the beach, everything else goes to the end. */
export const stopOf = (m: Walker, path: readonly number[], leg: SeaLeg | null) => (m.arm === FORCE.ships && leg ? leg.land - 1 : path.length - 1);

/**
 * One day of a move, for the law and the plan alike. Each walker goes at its own pace (march, sail or
 * flight) and crosses as much of a link as the link has left today, in the order walkers are given.
 * A formation too big for what is left sends a wave of what is left, if that is at least minWave or
 * the link's whole day, and waits with the rest: nobody waits for the tail. Troops sailing board at
 * the port up to the day's lift and the beach's passage; on a crossing under half a day's sail they
 * land the same day, on a longer one they stay aboard until they have sailed it and a fleet of the
 * order stands off the beach. An assault (Ground.assault) is the exception: its troops cross into the
 * fight together, deployed across the border rather than in a column, once all of the order's are on
 * the start line. Returns the worst wait today, or null.
 */
export function moveDay(g: Geography, s: State, P: Params, path: readonly number[], leg: SeaLeg | null, id: number, berths: number, walkers: Walker[], ground: Ground): Stall | null {
  const sea = (r: number) => g.regions[r].kind === 'sea', n = walkers.length;
  let stall: Stall | null = null;
  // Walkers held at the same crossing add up; of different crossings the one holding most is told.
  const held = new Map<string, Stall>();
  const wait = (st: Stall) => {
    const key = `${st.bound} ${st.region} ${st.to}`, was = held.get(key), now = was ? { ...was, waiting: was.waiting + st.waiting } : st;
    held.set(key, now);
    if (!stall || now.waiting > stall.waiting) stall = now;
  };
  const left = (key: number, full: number) => ground.left.get(key) ?? full;
  const kinAt = (m: Walker, hop: number) => walkers.find((x) => x !== m && x.kin === m.kin && x.arm === m.arm && x.hop === hop && !x.aboard && x.people > 0) ?? null;
  const wave = (m: Walker, go: number, hop: number, km: number, aboard: boolean) => {
    if (go >= m.people) { m.hop = hop; m.km = km; m.aboard = aboard; return; }
    const into = aboard ? null : kinAt(m, hop), x = ground.split(m, go, into);
    m.people -= go;
    x.people += go;
    if (x !== into) { x.hop = hop; x.km = km; x.aboard = aboard; }
  };
  const board = (m: Walker, off: boolean) => {
    if (!leg) return;
    if (m.aboard) {
      if (m.km >= leg.km && off) { m.aboard = false; m.hop = leg.land; m.km = 0; } else m.km += P.sailKmPerDay;
      return;
    }
    if (ground.pinned(path[leg.port])) return;
    const c = legCapacity(g, s, P, path, leg, berths, ground.day), full = Math.min(c.lift, c.beach);
    const lift = left(-1 - id, c.lift), beach = left(leg.link, c.beach), cap = Math.min(lift, beach);
    const go = m.people <= cap ? m.people : cap > 0 && cap >= Math.min(P.minWave, full) ? cap : 0;
    if (go < m.people) wait({ bound: c.share < 0.9 ? 'season' : c.lift <= c.beach ? 'lift' : 'beach', region: path[leg.port], to: path[leg.land], waiting: m.people - go, perDay: full, berths });
    if (go <= 0) return;
    ground.left.set(-1 - id, lift - go);
    ground.left.set(leg.link, beach - go);
    if (leg.km <= P.sailKmPerDay / 2) wave(m, go, leg.land, 0, false);
    else wave(m, go, 0, P.sailKmPerDay, true);
  };
  // Troops go into a fight together: an assault waits on its start line, the district next to the
  // enemy, for the order's troops still behind, then all of them go in at once across the border.
  const assaults = new Map<number, boolean>();
  for (const m of walkers) {
    if (m.arm !== FORCE.troops || m.people <= 0 || m.aboard || assaults.has(m.hop) || m.hop + 1 >= path.length) continue;
    const l = linkBetween(g, path[m.hop], path[m.hop + 1]);
    if (l < 0 || g.links[l].kind !== 'land' || !ground.assault(path[m.hop + 1])) continue;
    assaults.set(m.hop, !walkers.some((x) => x.arm === FORCE.troops && x.people > 0 && (x.aboard || x.hop < m.hop)));
  }
  const overWater = (from: number, stop: number) => {
    let km = 0;
    for (let j = from; j < stop; j++) {
      km += hopKm(g, path[j], path[j + 1]);
      if (!sea(path[j + 1])) break;
    }
    return km;
  };
  const walk = (m: Walker) => {
    const troops = m.arm === FORCE.troops, stop = troops && leg && m.hop < leg.port ? leg.port : stopOf(m, path, leg);
    if (m.hop >= stop || ground.pinned(path[m.hop])) return;
    m.km += m.arm === FORCE.planes ? P.flyKmPerDay : m.arm === FORCE.ships ? P.sailKmPerDay : P.marchKmPerDay;
    const ready = troops && !m.aboard ? assaults.get(m.hop) : undefined;
    if (ready !== undefined) {
      m.km = 0;
      if (ready) m.hop++;
      return;
    }
    for (let first = true; m.hop < stop; first = false) {
      const a = path[m.hop], b = path[m.hop + 1];
      // Enemies on the way stop troops and ships for the day; a wing flies over them, and does not spend
      // the night over the sea: it sets out over water only on a day it reaches land beyond it.
      if (m.arm === FORCE.planes ? sea(b) && m.km < overWater(m.hop, stop) : !first && (ground.barred(a) || ground.barred(b) || sea(a) !== sea(b))) break;
      // Links run centre to centre; against enemies on land the fighting starts at the border, half way.
      const need = hopKm(g, a, b) * (troops && first && !sea(b) && ground.enemyAt(b) ? 0.5 : 1);
      if (m.km < need) break;
      const l = linkBetween(g, a, b);
      if (troops && l >= 0 && g.links[l].kind === 'land') {
        const full = hopCapacity(g, s, P, l, ground.day), cap = left(l, full);
        const go = m.people <= cap ? m.people : first && cap > 0 && cap >= Math.min(P.minWave, full) ? cap : 0;
        if (go < m.people && first) wait({ bound: 'road', region: a, to: b, waiting: m.people - go, perDay: full, berths: 0 });
        if (go <= 0) { m.km = Math.min(m.km, need); break; }
        ground.left.set(l, cap - go);
        if (go < m.people) {
          wave(m, go, m.hop + 1, m.km - need, false);
          m.km = need;
          break;
        }
      }
      m.km -= need;
      m.hop++;
    }
  };
  for (let k = 0; k < n; k++) if (walkers[k].arm === FORCE.ships && walkers[k].people > 0) walk(walkers[k]);
  const off = !!leg && walkers.some((m) => m.arm === FORCE.ships && m.people > 0 && m.hop >= leg.land - 1);
  for (let k = 0; k < n; k++) {
    const m = walkers[k];
    if (m.arm === FORCE.ships || m.people <= 0) continue;
    if (leg && m.arm === FORCE.troops && (m.aboard || m.hop === leg.port)) board(m, off);
    else walk(m);
  }
  return stall;
}

/** A stall in a line for the order's card and its end: "waiting on lift at Quanzhou: it carries 8k a day; 40k wait". */
export function stallText(g: Geography, st: Stall): string {
  const at = g.regions[st.region].name, to = g.regions[st.to].name;
  if (st.bound === 'lift') return `waiting on lift at ${at}: it carries ${inK(st.perDay)} a day; ${inK(st.waiting)} wait`;
  if (st.bound === 'beach') return `the beach at ${to} passes ${inK(st.perDay)} a day; ${inK(st.waiting)} wait at ${at}`;
  if (st.bound === 'season') return `the seas let ${inK(st.perDay)} a day across to ${to}; ${inK(st.waiting)} wait at ${at}`;
  return `the roads from ${at} to ${to} pass ${inK(st.perDay)} a day; ${inK(st.waiting)} wait`;
}

/** A landing beaten off its beach while troops still waited to cross, in words: what the crossing passed held the rest back. */
export function beatenOffText(g: Geography, beach: number, st: Stall | null): string {
  const beaten = `beaten off the beach at ${g.regions[beach].name}`;
  if (!st || st.bound === 'road' || st.to !== beach) return beaten;
  const pace = st.bound === 'season' ? `the seas let ${inK(st.perDay)} a day across` : st.bound === 'lift' ? `${inK(st.berths)} berths carried ${inK(st.perDay)} a day` : `the beach passed ${inK(st.perDay)} a day`;
  return `${beaten} while ${inK(st.waiting)} still waited at ${g.regions[st.region].name}: ${pace}`;
}

const inK = (x: number) => (x >= 9500 ? `${Math.round(x / 1000)}k` : x >= 1000 ? `${(x / 1000).toFixed(1)}k` : `${Math.round(x)}`);

/**
 * Troops a day that can cross a link on `day`: roads, rail and open country over land, ports and the
 * beaches over a coast, as the sea state there allows (or `share` of a calm day, when given); Infinity at sea.
 */
export function hopCapacity(g: Geography, s: State, P: Params, l: number, day = s.day, share = -1): number {
  const link = g.links[l];
  if (link.kind === 'land') return P.roadPerDay * link.roads + P.railPerDay * link.rails + P.offRoadPerKm * link.borderKm;
  if (link.kind === 'coast') {
    const land = g.regions[link.a].kind === 'sea' ? link.b : link.a;
    const sea = land === link.a ? link.b : link.a;
    return P.portPerDay * effectivePorts(g, s, land) + P.beachPerKm * link.borderKm * (share >= 0 ? share : seaStateIn(g, sea, day).share);
  }
  return Infinity;
}

/** Km of one hop along a path, centre to centre. */
export function hopKm(g: Geography, a: number, b: number): number {
  const link = linkBetween(g, a, b);
  return link >= 0 ? g.links[link].km : 100;
}

/**
 * Apply an order. Moves and attacks become intents; settings and stances change at once (their
 * effects still take real time through the world). Taking land from a nation at peace starts a war,
 * and the defender's allies join it.
 */
export function issue(w: World, t: Tally, P: Params, intents: Intent[], order: Order, nextId: () => number): Issued {
  const { geo: g, state: s } = w;
  const O = g.owners.length;
  const act = order.act;
  // Habits keep the peace except on the aim a nation has declared: a war of choice starts only with a
  // take of the ground it said it wants, so the rival had the chance to see it coming.
  const onAim = act.verb === 'take' && s.aim[order.owner] === AIM.take && s.aimAt[order.owner] === act.to;
  if (order.origin === 'habit' && !onAim && wouldStartWar(g, s, order)) return { ok: false, reason: 'habits start a war only on their aim' };
  if (order.origin === 'posture' && wouldStartWar(g, s, order)) return { ok: false, reason: 'a posture starts no war' };
  switch (act.verb) {
    case 'move':
    case 'take':
    case 'give': {
      // Planes take no ground: a take sends troops and the ships to carry them, and planes strike.
      const forms = act.verb === 'take' ? act.forms.filter((r) => s.forms.arm[r.slot] !== FORCE.planes) : act.forms;
      if (act.verb === 'take' && !forms.length && act.forms.length) return { ok: false, reason: 'planes cannot take ground; strike instead' };
      const recipient = s.holder[act.to];
      if (act.verb === 'give' && (recipient < 0 || recipient === order.owner)) return { ok: false, reason: 'nobody there to give to' };
      if (act.verb === 'give' && s.stance[order.owner * O + recipient] === STANCE.war) return { ok: false, reason: 'at war with them' };
      if (act.verb === 'take' && g.regions[act.to].kind === 'outside') return { ok: false, reason: 'beyond the map' };
      if (act.verb === 'take' && recipient >= 0 && s.stance[order.owner * O + recipient] === STANCE.ally) return { ok: false, reason: `${g.owners[recipient].the} is an ally; move there instead` };
      const attacked = act.verb === 'move' ? attackRefusal(w, t, order.owner, act.to, act.attack) : null;
      if (attacked) return { ok: false, reason: attacked };
      const rest = act.verb === 'move' && act.rest === true;
      if (rest) {
        const why = restRefusal(w, t, order.owner, act.to);
        if (why) return { ok: false, reason: why };
        const live = forms.filter((r) => s.forms.alive[r.slot] && s.forms.gen[r.slot] === r.gen && s.forms.owner[r.slot] === order.owner);
        if (live.length && live.every((r) => s.forms.region[r.slot] === act.to)) {
          leave(intents, takenOver(g, s, intents, order, live), live);
          const { carry, kit } = loadOf(g, s, live);
          const intent: Intent = {
            id: nextId(), owner: order.owner, verb: 'move', origin: order.origin, path: [act.to], at: 0, progressKm: 0, stall: null, recipient: -1, site: -1, rest: true,
            carry, kit, forms: live.map((r) => r.slot), split: [], beach: -1, eta: { first: s.day, last: s.day, bound: 'march' }, status: 'arrived', reason: '', issuedDay: s.day,
          };
          intents.push(intent);
          return { ok: true, intent, note: `resting at ${g.regions[act.to].name}` };
        }
      }
      const over = takenOver(g, s, intents, order, forms);
      const p = plan(w, P, intents.filter((it) => !over.has(it)), order.owner, forms, act.to);
      if ('refusal' in p) return { ok: false, reason: p.refusal };
      const sent = [...forms, ...p.lift].filter((r) => s.forms.alive[r.slot] && s.forms.gen[r.slot] === r.gen && s.forms.owner[r.slot] === order.owner);
      const redirected = leave(intents, p.lift.length ? takenOver(g, s, intents, order, sent) : over, sent);
      let note = rest ? `back to ${g.regions[p.from].name} once ready` : act.verb === 'give' ? `${g.owners[recipient].the} takes them on arrival`
        : redirected ? redirected.verb === act.verb ? `redirected from ${g.regions[redirected.to].name}` : `took the forces on their way to ${g.regions[redirected.to].name}` : '';
      if (act.verb === 'move' && act.attack !== undefined && s.stance[order.owner * O + act.attack] === STANCE.peace) {
        declareWar(s, O, order.owner, act.attack);
        note = `war with ${g.owners[act.attack].the}`;
      }
      if (act.verb === 'take') {
        const target = s.holder[act.to];
        if (target >= 0 && target !== order.owner && s.stance[order.owner * O + target] !== STANCE.war) {
          declareWar(s, O, order.owner, target);
          note = `war with ${g.owners[target].the}`;
        }
      }
      const { carry, kit } = loadOf(g, s, sent);
      const intent: Intent = {
        id: nextId(), owner: order.owner, verb: act.verb, origin: order.origin, path: p.path, at: 0, progressKm: 0, stall: null, recipient: act.verb === 'give' ? recipient : -1, site: -1, ...(rest && { rest: true as const }),
        carry, kit, forms: sent.filter((r) => r.people === undefined).map((r) => r.slot), split: sent.filter((r) => r.people !== undefined),
        beach: p.beach, eta: p.arrival, status: 'moving', reason: '', issuedDay: s.day,
      };
      for (const i of intent.forms) { s.forms.hop[i] = Math.max(0, p.path.indexOf(s.forms.region[i])); s.forms.km[i] = 0; }
      intents.push(intent);
      return { ok: true, intent, note };
    }
    case 'blockade': {
      // The fleet spreads over the seas along that stretch of coast. Shipping to the coast's holder
      // through any zone the fleet holds is denied once they are at war; at peace, a quarantine
      // inspects its energy shipping there instead, and turns it back.
      const target = s.holder[act.coast];
      if (target < 0 || target === order.owner) return { ok: false, reason: 'not a foreign coast' };
      if (s.stance[order.owner * O + target] === STANCE.ally) return { ok: false, reason: `${g.owners[target].the} is an ally` };
      const zones = blockadeZones(g, s, act.coast, target);
      const sent: Intent[] = [];
      let reason = zones.length ? 'no forces there to send' : 'no sea the fleet can reach along that coast';
      for (const [z, forms] of blockadeParts(g, s, t, intents, order.owner, act.forms, zones)) {
        const res = issue(w, t, P, intents, { owner: order.owner, origin: order.origin, act: { verb: 'move', forms, to: z } }, nextId);
        if (res.ok && res.intent) sent.push(res.intent); else if (!res.ok) reason = res.reason;
      }
      if (!sent.length) return { ok: false, reason };
      const zoned = new Set(sent.map((it) => it.path[it.path.length - 1])).size, peace = s.stance[order.owner * O + target] !== STANCE.war;
      if (act.quarantine && peace) {
        const i = order.owner * O + target;
        if (s.footing[i] !== FOOTING.quarantine) issue(w, t, P, intents, { owner: order.owner, origin: order.origin, act: { verb: 'footing', toward: target, footing: FOOTING.quarantine, why: s.why[i] } }, nextId);
        return { ok: true, intent: sent[0], note: `quarantining from ${zoned} sea zones, not war` };
      }
      let note = `${act.quarantine ? 'at war already, so a blockade: ' : ''}blockading from ${zoned} sea zones`;
      if (peace) {
        declareWar(s, O, order.owner, target);
        note += `, war with ${g.owners[target].the}`;
      }
      return { ok: true, intent: sent[0], note };
    }
    case 'fly': {
      // Air wings stay at their base, a carrier's in its fleet's sea, and fly to the target every day until told otherwise: over hostile
      // ground or enemy forces they strike, over their own side's ground or empty sea they cover the sky.
      // On an ally's ground they strike only the enemies standing there. Rocket forces, sent with no
      // wing, fire their own salvo at it each day from where they stand, and only ever strike.
      const f = s.forms, mine = act.forms.filter((r) => f.alive[r.slot] && f.gen[r.slot] === r.gen && f.owner[r.slot] === order.owner);
      const planes = mine.filter((r) => flies(s, r.slot)), salvo = !planes.length;
      const wings = salvo ? mine.filter((r) => firesSalvos(s, r.slot)) : planes;
      if (!wings.length) return { ok: false, reason: 'no air wing or rocket force there' };
      const from = f.region[wings[0].slot];
      if (wings.some((r) => f.region[r.slot] !== from)) return { ok: false, reason: 'the formations stand in different places' };
      const people = wings.reduce((a, r) => a + refPeople(g, s, r), 0);
      watch(w, t, order.owner);
      const target = s.holder[act.to];
      if (act.look) {
        if (salvo) return { ok: false, reason: 'rocket forces have no aircraft to look with' };
        if (target === order.owner || (target >= 0 && s.stance[order.owner * O + target] === STANCE.ally)) return { ok: false, reason: 'your nation sees its own side\'s ground already' };
        const crews = wings.reduce((a, r) => a + peopleOf(g, s, r.slot), 0), aircraft = wings.reduce((a, r) => a + holds(g, s, r.slot, FORM.aircraft), 0);
        const flown = aircraft > 0 ? Math.min(people, (LOOK_AIRCRAFT * crews) / aircraft) : 0;
        const intent: Intent = {
          id: nextId(), owner: order.owner, verb: 'fly', origin: order.origin, path: [from, act.to], at: 0, progressKm: 0, stall: null, recipient: -1, site: -1, look: true,
          carry: [0, 0, flown], kit: [0, 0, 0], forms: wings.map((r) => r.slot), split: [], beach: -1, eta: { first: s.day, last: s.day, bound: 'march' }, status: 'flying', reason: '', issuedDay: s.day,
        };
        intents.push(intent);
        return { ok: true, intent, note: `a pair of aircraft looks over ${g.regions[act.to].name} today${target >= 0 && target !== order.owner ? `, under ${g.owners[target].whose} air defence` : ''}` };
      }
      const attacked = attackRefusal(w, t, order.owner, act.to, act.attack);
      if (attacked) return { ok: false, reason: attacked };
      const opens = act.attack !== undefined && s.stance[order.owner * O + act.attack] === STANCE.peace;
      const foreign = target >= 0 && target !== order.owner && s.stance[order.owner * O + target] !== STANCE.ally;
      const covers = act.site === undefined && !foreign && !opens && !strikesAt(w, t, order.owner, act.to);
      if (salvo && covers) return { ok: false, reason: 'rocket forces fire only at the enemy' };
      const blind = act.site === undefined && !covers ? strikeUnseen(w, order.owner, act.to) : null;
      if (blind) return { ok: false, reason: blind };
      if (act.site !== undefined && progress(g, s, g.sites[act.site]) <= 0) return { ok: false, reason: 'nothing has been built there yet' };
      if (act.site !== undefined && (target === order.owner || (target >= 0 && s.stance[order.owner * O + target] === STANCE.ally))) {
        return { ok: false, reason: target === order.owner ? 'it is your own' : `it belongs to ${g.owners[target].the}, an ally` };
      }
      // A base another nation runs is that nation's too: striking it is an attack on both.
      const operator = act.site === undefined ? -1 : g.sites[act.site].operator;
      if (operator >= 0 && (operator === order.owner || s.stance[order.owner * O + operator] === STANCE.ally)) {
        return { ok: false, reason: operator === order.owner ? 'you run it' : `${g.owners[operator].the}, an ally, runs it` };
      }
      const wars: string[] = [];
      if (opens) {
        declareWar(s, O, order.owner, act.attack!);
        wars.push(g.owners[act.attack!].the);
      }
      if (target >= 0 && target !== order.owner && s.stance[order.owner * O + target] === STANCE.peace) {
        declareWar(s, O, order.owner, target);
        wars.push(g.owners[target].the);
      }
      if (operator >= 0 && s.stance[order.owner * O + operator] === STANCE.peace) {
        declareWar(s, O, order.owner, operator);
        wars.push(g.owners[operator].the);
      }
      // A wing flies one strike at a time: sent whole, it leaves the strikes it flew, and says so; sent in
      // part, that part comes out of them.
      const notes = wars.length ? [`war with ${wars.join(' and ')}`] : [];
      for (const r of wings) {
        let part = r.people;
        for (const it of intents) {
          if (it.owner !== order.owner || it.verb !== 'fly' || it.status !== 'flying' || !it.forms.includes(r.slot)) continue;
          if (part !== undefined) {
            const taken = Math.min(part, it.carry[FORCE.planes]);
            it.carry[FORCE.planes] -= taken;
            part -= taken;
            if (it.carry[FORCE.planes] > 0) continue;
          }
          it.status = 'cancelled';
          it.reason = 'replaced by a new target';
          const was = it.site >= 0 ? g.sites[it.site].name : g.regions[it.path[1]].name;
          if (part === undefined && it.origin === 'will' && !notes.includes(`redirected from ${was}`)) notes.push(`redirected from ${was}`);
        }
      }
      if (covers) notes.unshift(`covering ${g.regions[act.to].name}`);
      const note = notes.join(', ');
      const intent: Intent = {
        id: nextId(), owner: order.owner, verb: 'fly', origin: order.origin, path: [from, act.to], at: 0, progressKm: 0, stall: null, recipient: -1, site: act.site ?? -1,
        carry: [0, 0, people], kit: [0, 0, 0], forms: wings.map((r) => r.slot), split: [], beach: -1, eta: { first: s.day, last: s.day, bound: 'march' }, status: 'flying', reason: '', issuedDay: s.day,
      };
      intents.push(intent);
      return { ok: true, intent, note };
    }
    case 'hold': {
      const slots = new Set(act.forms.filter((r) => s.forms.gen[r.slot] === r.gen).map((r) => r.slot));
      let n = 0, down = 0;
      for (const it of intents) {
        if (it.owner !== order.owner) continue;
        // Wings on a mission stand down and go back to their posture.
        if (it.status === 'flying' && it.forms.some((i) => slots.has(i))) {
          it.status = 'cancelled';
          it.reason = 'stood down';
          down++;
          continue;
        }
        if (it.status !== 'moving' || !dropForms(it, slots)) continue;
        if (it.forms.length || it.split.length) continue;
        it.status = 'cancelled';
        it.reason = 'ordered to hold';
        n++;
      }
      const said = [n ? `${n} movement stopped` : '', down ? 'stood down' : ''].filter(Boolean).join(', ');
      return { ok: true, note: said || 'holding' };
    }
    case 'posture': {
      const f = s.forms, slots = new Set<number>();
      for (const r of act.forms) {
        if (!f.alive[r.slot] || f.gen[r.slot] !== r.gen || f.owner[r.slot] !== order.owner) continue;
        const k = postureIndex(f.arm[r.slot], act.posture);
        if (k < 0) continue;
        f.posture[r.slot] = k;
        slots.add(r.slot);
      }
      if (!slots.size) return { ok: false, reason: `none of them can ${act.posture}` };
      // The standing orders the formations' posture gave end with it.
      for (const it of intents) {
        if (it.owner !== order.owner || it.origin !== 'posture') continue;
        const ends = it.status === 'flying' ? it.forms.some((i) => slots.has(i)) : it.status === 'moving' && dropForms(it, slots) && !it.forms.length && !it.split.length;
        if (!ends) continue;
        it.status = 'cancelled';
        it.reason = 'its posture changed';
      }
      return { ok: true, note: POSTURE_SAYS[act.posture] };
    }
    case 'evacuate': {
      const r = act.at, name = g.regions[r].name;
      if (g.regions[r].kind !== 'land' || s.holder[r] !== order.owner) return { ok: false, reason: 'a nation evacuates only districts it holds' };
      if ((s.evacuating[r] === order.owner) === act.on) return { ok: false, reason: act.on ? `already evacuating ${name}` : `not evacuating ${name}` };
      if (act.on && !refuges(g, s, r).length) return { ok: false, reason: `${name}'s people have no road out to ground your nation holds` };
      s.evacuating[r] = act.on ? order.owner : -1;
      return { ok: true, note: act.on ? `${name}'s people leave along its roads, and its work falls with them` : `${name}'s people stay where they are` };
    }
    case 'change': {
      s.setting[order.owner * SETTINGS + act.setting] = act.value;
      return { ok: true, note: 'setting changed' };
    }
    case 'peace': {
      const a = order.owner, b = act.with;
      if (s.stance[a * O + b] !== STANCE.war) return { ok: false, reason: `not at war with ${g.owners[b].the}` };
      if (act.why !== undefined) s.why[a * O + b] = act.why;
      if (!s.offers[b * O + a]) {
        s.offers[a * O + b] = 1;
        return { ok: true, note: `offered ${g.owners[b].the} peace on current lines` };
      }
      makePeace(s, O, intents, a, b);
      return { ok: true, note: `peace with ${g.owners[b].the}` };
    }
    case 'enter': {
      const me = order.owner, e = act.against, b = act.beside ?? -1, name = (x: number) => g.owners[x].the;
      if (e === me || b === me) return { ok: false, reason: 'a nation cannot fight itself' };
      if (s.stance[me * O + e] === STANCE.ally) return { ok: false, reason: `${name(e)} is an ally` };
      if (b >= 0 && s.stance[me * O + b] === STANCE.war) return { ok: false, reason: `at war with ${name(b)}` };
      const entering = s.stance[me * O + e] !== STANCE.war;
      if (entering && (b < 0 || s.stance[e * O + b] !== STANCE.war)) return { ok: false, reason: b < 0 ? 'no war to enter' : `${name(e)} is not at war with ${name(b)}` };
      if (!entering && s.commit[me * O + e] >= act.level) return { ok: false, reason: 'already committed that far' };
      if (entering) {
        s.stance[me * O + e] = s.stance[e * O + me] = STANCE.war;
        s.offers[me * O + e] = s.offers[e * O + me] = 0;
        s.front[me * O + e] = s.front[e * O + me] = s.day;
      }
      s.commit[me * O + e] = act.level;
      s.commit[e * O + me] = COMMIT.full;
      const allied = act.level === COMMIT.full && b >= 0 && s.stance[me * O + b] === STANCE.peace;
      if (allied) s.stance[me * O + b] = s.stance[b * O + me] = STANCE.ally;
      const how = act.level === COMMIT.full ? `in full${allied ? `, as ${g.owners[b].whose} ally` : ''}` : 'with air strikes from its bases';
      const why = act.reasons.length ? `: ${sayReasons(g, e, act.reasons)}` : '';
      return { ok: true, note: `${entering ? 'war' : 'more war'} with ${name(e)}, ${how}${why}` };
    }
    case 'build': {
      const why = buildRefusal(g, s, order.owner, act.at, act.what);
      if (why) return { ok: false, reason: why };
      s.building[act.at * BUILDS + BUILD[act.what]] = order.owner;
      const { cost, time } = buildTerms(act.what);
      return { ok: true, note: `${cost} from the treasury over ${time}` };
    }
    case 'raise': {
      const why = raiseRefusal(g, s, P, order.owner, act.at, act.people);
      if (why) return { ok: false, reason: why };
      const i = addFormation(g, s, order.owner, act.at, FORCE.troops, NAMING.raised, act.at, P.reserveReadiness);
      s.forms.full[i] = act.people;
      s.forms.forming[i] = s.day + P.raiseDays;
      return { ok: true, note: `its reservists report over ${P.raiseDays} days` };
    }
    case 'ban': {
      const a = order.owner, b = act.with, i = banAt(O, a, b, act.good);
      if (a === b || act.good < 0 || act.good >= BANS) return { ok: false, reason: 'nothing to ban there' };
      if (s.stance[a * O + b] === STANCE.war) return { ok: false, reason: `at war with ${g.owners[b].the}; no trade to ban` };
      if (s.ban[i] === (act.on ? 1 : 0)) return { ok: false, reason: act.on ? 'already banned' : 'not banned' };
      s.ban[i] = act.on ? 1 : 0;
      return { ok: true, note: act.on ? `${g.owners[b].whose} people will think less of you` : 'lifted' };
    }
    case 'aid': {
      const a = order.owner, b = act.to;
      if (a === b || b < 0) return { ok: false, reason: 'nobody there to give to' };
      if (!g.books[a]) return { ok: false, reason: 'this nation keeps no books to pay for it' };
      if (s.stance[a * O + b] === STANCE.war) return { ok: false, reason: `at war with ${g.owners[b].the}` };
      if (!(act.usd > 0)) return { ok: false, reason: 'nothing to give' };
      const warmer = giveMoney(g, s, a, b, act.usd);
      return { ok: true, note: `${Math.round(s.favour[b * O + a] * 100)}% of its people now view you favourably, ${(warmer * 100).toFixed(1)} points more` };
    }
    case 'footing': {
      const i = order.owner * O + act.toward;
      const nuclear = act.footing === FOOTING.threat || s.footing[i] === FOOTING.threat;
      if (act.toward === order.owner || (s.stance[i] !== STANCE.peace && !nuclear)) return { ok: false, reason: 'a footing is toward a nation at peace' };
      if (s.footing[i] === act.footing) return { ok: false, reason: 'already at that footing' };
      if (act.footing === FOOTING.threat && !(g.warheads[order.owner] > 0)) return { ok: false, reason: 'it has no nuclear weapons' };
      const rise = act.footing > s.footing[i];
      s.footing[i] = act.footing;
      s.why[i] = act.why;
      s.footingDay[i] = s.day;
      const toward = g.owners[act.toward].the, whose = g.owners[act.toward].whose;
      if (nuclear) return { ok: true, note: act.footing === FOOTING.threat ? `threatens ${toward} with nuclear use: ${whose} people and those who back it will back the war less, and every people will think less of you` : `withdraws its nuclear threat against ${toward}` };
      return { ok: true, note: act.footing === FOOTING.quarantine ? `quarantines ${whose} energy shipping` : act.footing === FOOTING.pressure ? `presses ${toward}` : rise ? `warns ${toward}` : `stands down toward ${toward}` };
    }
    case 'produce': {
      const kind = act.kind;
      s.makes[order.owner] = kind;
      return { ok: true, note: kind === -1 ? 'the arms works make what the army is furthest short of' : `the arms works make ${EQUIP_NAMES[kind]}` };
    }
    case 'aim': {
      if (!act.aim) {
        if (s.aim[order.owner] !== AIM.none) s.aimDay[order.owner] = s.day;
        s.aim[order.owner] = AIM.none;
        s.aimAt[order.owner] = -1;
        return { ok: true, note: 'aim dropped' };
      }
      const refusal = aimRefusal(w, order.owner, act.aim, act.at);
      if (refusal) return { ok: false, reason: refusal };
      // A nation that aims at something keeps its picture of the world from now on.
      watch(w, t, order.owner);
      if (s.aim[order.owner] !== AIM[act.aim] || s.aimAt[order.owner] !== act.at) s.aimDay[order.owner] = s.day;
      s.aim[order.owner] = AIM[act.aim];
      s.aimAt[order.owner] = act.at;
      return { ok: true, note: `aim: ${act.aim} ${g.regions[act.at].name}` };
    }
    case 'trade': {
      // Stopping trade cuts both ways: neither buys from the other until it is resumed.
      const a = order.owner, b = act.with;
      if (a === b) return { ok: false, reason: 'a nation always trades with itself' };
      if (s.embargo[a * O + b] === (act.open ? 0 : 1)) return { ok: false, reason: act.open ? 'already trading' : 'already stopped' };
      s.embargo[a * O + b] = act.open ? 0 : 1;
      const pct = (x: number, y: number) => Math.round(g.tradeShare[x * O + y] * 100);
      return { ok: true, note: `${g.owners[b].the} bought ${pct(a, b)}% of your exports, and you bought ${pct(b, a)}% of its` };
    }
  }
}

/** Takes these formations out of a live order; true if it carried any of them. */
function dropForms(it: Intent, slots: ReadonlySet<number>): boolean {
  const n = it.forms.length + it.split.length;
  it.forms = it.forms.filter((i) => !slots.has(i));
  it.split = it.split.filter((r) => !slots.has(r.slot));
  return it.forms.length + it.split.length < n;
}

/**
 * The live orders a new order takes over whole: those left with nothing once its formations leave
 * them, those whose troops would be left with no ships for the sea ahead, and those whose ships were
 * lifting troops that now go elsewhere. A part of a formation takes it only from an order the whole
 * was on. A player's order also overrides the nation's habit orders from the same place.
 */
function takenOver(g: Geography, s: State, intents: readonly Intent[], order: Order, forms: readonly FormRef[]): Set<Intent> {
  const f = s.forms, live = forms.filter((r) => f.alive[r.slot] && f.gen[r.slot] === r.gen), out = new Set<Intent>();
  const any = new Set(live.map((r) => r.slot)), whole = new Set(live.filter((r) => r.people === undefined).map((r) => r.slot));
  const from = live.length ? f.region[live[0].slot] : -1;
  for (const it of intents) {
    if (it.owner !== order.owner || it.status !== 'moving') continue;
    if (order.origin === 'will' && it.origin === 'habit' && it.path[it.at] === from) { out.add(it); continue; }
    const forms = it.forms.filter((i) => !any.has(i)), split = it.split.filter((r) => !whole.has(r.slot));
    if (forms.length === it.forms.length && split.length === it.split.length) continue;
    const has = (arm: number, xs: readonly number[], ys: readonly FormRef[]) => xs.some((i) => f.arm[i] === arm) || ys.some((r) => f.arm[r.slot] === arm);
    const sea = it.path.slice(it.at).some((r) => g.regions[r].kind === 'sea');
    const troops = has(FORCE.troops, forms, split), ships = has(FORCE.ships, forms, split), carried = has(FORCE.troops, it.forms, it.split);
    if ((!forms.length && !split.length) || (sea && troops && !ships) || (sea && carried && !troops)) out.add(it);
  }
  return out;
}

/**
 * The formations a new order sends leave the orders they were on, and the orders it takes over end.
 * Returns the earlier player's order it took over, if any.
 */
function leave(intents: Intent[], over: ReadonlySet<Intent>, sent: readonly FormRef[]): { verb: Intent['verb']; to: number } | null {
  const whole = new Set(sent.filter((r) => r.people === undefined).map((r) => r.slot)), any = new Set(sent.map((r) => r.slot));
  let redirected: { verb: Intent['verb']; to: number } | null = null;
  for (const it of intents) {
    if (it.status !== 'moving') continue;
    if (over.has(it)) {
      if (it.origin === 'will') redirected ??= { verb: it.verb, to: it.path[it.path.length - 1] };
      it.status = 'cancelled';
      it.reason = 'replaced by a new order';
      continue;
    }
    it.forms = it.forms.filter((i) => !any.has(i));
    it.split = it.split.filter((r) => !whole.has(r.slot));
  }
  return redirected;
}

/** What formations carry: people by force kind, and kit; a ref to part of a formation carries its share. */
export function loadOf(g: Geography, s: State, forms: readonly (number | FormRef)[]): { carry: number[]; kit: number[] } {
  const f = s.forms, carry = [0, 0, 0], kit = Array<number>(EQUIP_KINDS).fill(0);
  for (const x of forms) {
    const i = typeof x === 'number' ? x : x.slot;
    if (!f.alive[i]) continue;
    const p = peopleOf(g, s, i), part = typeof x === 'number' || x.people === undefined || p <= 0 ? 1 : Math.min(1, x.people / p);
    carry[f.arm[i]] += p * part;
    for (let e = 0; e < EQUIP_KINDS; e++) kit[e] += kitOf(g, s, i, e as EquipKind) * part;
  }
  return { carry, kit };
}

/** Whether an order is an attack on a nation its owner is at peace with, counting the nation that runs a struck base and the nation whose ships it attacks at sea. A look strikes nothing. */
function wouldStartWar(g: Geography, s: State, order: Order): boolean {
  const act = order.act, O = g.owners.length;
  if (act.verb === 'fly' && act.look) return false;
  const target = act.verb === 'take' || act.verb === 'fly' ? s.holder[act.to] : act.verb === 'blockade' && !act.quarantine ? s.holder[act.coast] : -1;
  const operator = act.verb === 'fly' && act.site !== undefined ? g.sites[act.site].operator : -1;
  const attacked = (act.verb === 'fly' || act.verb === 'move') && act.attack !== undefined ? act.attack : -1;
  return [target, operator, attacked].some((x) => x >= 0 && x !== order.owner && s.stance[order.owner * O + x] === STANCE.peace);
}

/** The land next to r its people can go to by road: held by r's holder or by the nation r belongs to (laws/people). */
export function refuges(g: Geography, s: State, r: number): number[] {
  const out: number[] = [];
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
    if (g.regions[v].kind === 'land' && (s.holder[v] === s.holder[r] || s.holder[v] === g.homeOwner[r])) out.push(v);
  }
  return out;
}

/** guess: the readiness a resting formation recovers to before it goes back: a trained force's at peace (START_READINESS). */
export const REST_BACK = START_READINESS;
/** guess: the longest a formation rests from its order before it goes back however ready it is: three weeks out of the line. */
export const REST_DAYS = 21;

/** Why formations of o cannot rest at r: it must be land of its side's with no enemy seen there. Null when they can. */
export function restRefusal(w: World, t: Tally, o: number, r: number): string | null {
  const g = w.geo, s = w.state, h = s.holder[r];
  if (g.regions[r].kind !== 'land' || h < 0 || !friendly(s, g.owners.length, o, h)) return 'forces rest on their own side\'s ground';
  return believedEnemies(w, t, o, r) > 0 ? `the enemy stands at ${g.regions[r].name}` : null;
}

/**
 * The formations resting today, each with its rest order: those whose latest order is a rest, who stand
 * where it ends, ashore, under REST_BACK and within REST_DAYS of the order. Early waves rest while the
 * rest arrive. Kept in no state of its own: the orders and the formations say it.
 */
export function restingOf(s: State, intents: readonly Intent[]): Map<number, Intent> {
  const f = s.forms, latest = new Map<number, Intent>();
  for (const it of intents) {
    if (it.status !== 'moving' && it.status !== 'arrived' && it.status !== 'flying') continue;
    for (const i of it.forms) latest.set(i, it);
  }
  const out = new Map<number, Intent>();
  for (const [i, it] of latest) {
    if (it.rest && f.alive[i] && f.aboard[i] < 0 && f.region[i] === it.path[it.path.length - 1] && f.readiness[i] < REST_BACK && s.day - it.issuedDay <= REST_DAYS) out.set(i, it);
  }
  return out;
}

/** guess: aircraft a look flies, a pair, as reconnaissance flights go: the rest of the wing stays on its mission. */
export const LOOK_AIRCRAFT = 2;

/** Why an attack on nation x's forces at r cannot be ordered: none seen there, or x is the attacker or its ally. Null when there is no attack or it can be. */
function attackRefusal(w: World, t: Tally, o: number, r: number, x: number | undefined): string | null {
  if (x === undefined) return null;
  const g = w.geo, s = w.state, O = g.owners.length;
  if (x === o) return 'a nation cannot attack itself';
  if (s.stance[o * O + x] === STANCE.ally) return `${g.owners[x].the} is an ally`;
  if (g.regions[r].kind !== 'sea') return 'an attack on ships is made at sea';
  return believed(w, t, o, r, x, TALLY.sailors) >= 1 ? null : `your nation sees no ${g.owners[x].name} ships there`;
}

/** Why an owner cannot build this here, or null when it can. */
export function buildRefusal(g: Geography, s: State, owner: number, at: number, what: BuildKind): string | null {
  if (g.regions[at].kind !== 'land' || s.holder[at] !== owner) return 'you can only build on ground you hold';
  if (!g.books[owner]) return 'this nation keeps no books to pay for it';
  if (s.building[at * BUILDS + BUILD[what]] >= 0) return 'one is already being built here';
  if (BUILD[what] >= SITE_BUILDS) return null;
  const slot = slotOf(g, at, what as SiteBuildKind);
  if (slot < 0) return what === 'port' ? 'there is no coast here' : what === 'terminal' ? 'no sea lane lands here' : 'nothing of that kind can be built here';
  if (isBuilt(g, s, g.sites[slot])) return `a new ${siteWord(what as SiteBuildKind)} already stands here`;
  if (what === 'terminal' && g.goods.lane0[owner * GOODS + GOOD.gas] <= 0) return 'your nation buys no LNG';
  return null;
}

/** Why an owner cannot raise a battalion of `people` here, or null when it can. */
export function raiseRefusal(g: Geography, s: State, P: Params, owner: number, at: number, people: number): string | null {
  if (g.regions[at].kind !== 'land' || s.holder[at] !== owner || g.homeOwner[at] !== owner) return 'battalions are raised in your own towns';
  if (!g.books[owner]) return 'this nation keeps no books to pay for it';
  const left = reservistsLeft(g, s, P, owner);
  if (left < people) return left < 1 ? 'no reservists left to call' : `only ${Math.floor(left).toLocaleString('en-US')} reservists left to call`;
  const f = s.forms;
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === owner && f.nameOf[i] === at && f.naming[i] === NAMING.raised && isForming(s, i)) return 'a battalion is already forming here';
  return null;
}

/** guess: how far along a coast one blockade order reaches, so a whole small nation or a stretch of a large one. */
const BLOCKADE_REACH_KM = 500;
/** guess: a blockade's weakest zone holds at least this share of the average sailors per zone. */
const BLOCKADE_EVEN = 0.5;

/** Sea zones touching the target's coast within reach of the coast region the fleet was sent to. */
function blockadeZones(g: Geography, s: State, coast: number, target: number): number[] {
  const c = g.regions[coast];
  const km = (r: number) => Math.hypot((g.regions[r].lon - c.lon) * Math.cos((c.lat * Math.PI) / 180), g.regions[r].lat - c.lat) * 111;
  const zones = new Set<number>();
  for (const l of g.links) {
    if (l.kind !== 'coast') continue;
    const [land, sea] = g.regions[l.a].kind === 'sea' ? [l.b, l.a] : [l.a, l.b];
    if (s.holder[land] === target && km(land) <= BLOCKADE_REACH_KM) zones.add(sea);
  }
  return [...zones].sort((a, b) => a - b);
}

/**
 * Which fleets a blockade sends to which of its zones, one move per zone and port. Fleets go whole, the
 * biggest first, each to the zone with the fewest of the owner's sailors there or on the way (the
 * nearest, on a tie). While that leaves a zone under BLOCKADE_EVEN of the average, the biggest piece is
 * halved and the deal is made again, so a blockade splits as few fleets as its zones need.
 */
function blockadeParts(g: Geography, s: State, t: Tally, intents: readonly Intent[], owner: number, refs: readonly FormRef[], zones: readonly number[]): [number, FormRef[]][] {
  const f = s.forms, O = g.owners.length;
  if (!zones.length) return [];
  const before = new Map(zones.map((z) => [z, forcesAt(t, O, z, owner, TALLY.sailors)]));
  for (const it of intents) {
    const z = it.path[it.path.length - 1];
    if (it.owner === owner && it.status === 'moving' && before.has(z)) before.set(z, before.get(z)! + it.carry[FORCE.ships]);
  }
  let pieces = refs.filter((r) => f.alive[r.slot] && f.gen[r.slot] === r.gen && f.owner[r.slot] === owner).map((r) => ({ slot: r.slot, gen: r.gen, people: refPeople(g, s, r), whole: r.people === undefined }));
  const mean = (pieces.reduce((a, p) => a + p.people, 0) + [...before.values()].reduce((a, x) => a + x, 0)) / zones.length;
  const deal = () => {
    const load = new Map(before), to: number[] = [];
    pieces.sort((a, b) => b.people - a.people || a.slot - b.slot);
    for (const p of pieces) {
      const from = f.region[p.slot];
      const z = zones.reduce((a, b) => (load.get(b)! < load.get(a)! || (load.get(b)! === load.get(a)! && distanceKm(g, from, b) < distanceKm(g, from, a)) ? b : a));
      load.set(z, load.get(z)! + p.people);
      to.push(z);
    }
    return { to, least: Math.min(...load.values()) };
  };
  let dealt = deal();
  for (let n = 0; pieces.length && dealt.least < BLOCKADE_EVEN * mean && n < 4 * zones.length; n++) {
    const big = pieces[0], half = { ...big, people: big.people / 2, whole: false };
    pieces = [half, { ...half }, ...pieces.slice(1)];
    dealt = deal();
  }
  const out = new Map<string, [number, Map<number, { gen: number; people: number; whole: boolean }>]>();
  pieces.forEach((p, k) => {
    const z = dealt.to[k], key = `${z},${f.region[p.slot]}`;
    const forms = (out.get(key) ?? out.set(key, [z, new Map()]).get(key)!)[1], had = forms.get(p.slot);
    forms.set(p.slot, had ? { gen: p.gen, people: had.people + p.people, whole: false } : { gen: p.gen, people: p.people, whole: p.whole });
  });
  return [...out.values()].map(([z, forms]) => [z, [...forms].map(([slot, x]): FormRef => (x.whole ? { slot, gen: x.gen } : { slot, gen: x.gen, people: x.people }))]);
}

/** Both sides accepted: the war ends on current lines and attacks between them stop. */
function makePeace(s: State, O: number, intents: Intent[], a: number, b: number) {
  s.stance[a * O + b] = s.stance[b * O + a] = STANCE.peace;
  s.offers[a * O + b] = s.offers[b * O + a] = 0;
  s.started[a * O + b] = s.started[b * O + a] = 0;
  s.commit[a * O + b] = s.commit[b * O + a] = COMMIT.none;
  for (const it of intents) {
    if ((it.status !== 'moving' && it.status !== 'flying') || it.verb === 'move' || it.verb === 'give' || (it.owner !== a && it.owner !== b)) continue;
    const target = s.holder[it.path[it.path.length - 1]];
    if (target === a || target === b) {
      it.status = 'cancelled';
      it.reason = 'peace was made';
    }
  }
}

/**
 * War between two owners, started by the first, fought in full by both. Nobody else joins on the day:
 * the defender's treaty allies weigh it at their next review (will/stakes.ts).
 */
export function declareWar(s: State, O: number, a: number, b: number) {
  if (a === b) return;
  if (s.stance[a * O + b] !== STANCE.war) {
    s.started[a * O + b] = 1;
    s.front[a * O + b] = s.front[b * O + a] = s.day;
  }
  s.stance[a * O + b] = STANCE.war;
  s.stance[b * O + a] = STANCE.war;
  s.offers[a * O + b] = s.offers[b * O + a] = 0;
  s.commit[a * O + b] = s.commit[b * O + a] = COMMIT.full;
}
