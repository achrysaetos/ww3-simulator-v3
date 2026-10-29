// One order type for the player and every AI nation. An order is an owner applying a verb to a
// target. It becomes an intent, and intents become reactions in the daily step, so an order takes
// as long as the world allows. Limits are consequences: an order the world can start but not finish
// stalls and says why. One it could never start, such as a landing with no ships to lift it, is
// refused with the reason, and nothing happens.

import { AIM, aimRefusal, type AimVerb } from './aims';
import { sayReasons, type Reason } from './will/stakes';
import {
  BUILD, BUILDS, COMMIT, EQUIP_KINDS, EQUIP_NAMES, FORCE, GOOD, GOODS, SITE_BUILDS, STANCE, SETTINGS,
  type BuildKind, type Commit, type EquipKind, type Footing, type Geography, type SiteBuildKind, type State, type World,
} from './world';
import { buildTerms } from './build';
import { effectivePorts, isBuilt, progress, siteWord, slotOf } from './sites';
import { strikeUnseen, watch } from './knowledge';
import type { Params } from './rules';
import { BANS, banAt, giveMoney } from './statecraft';
import { ARM_KINDS, MAX_FORMATIONS, TALLY, forcesAt, kitOf, peopleOf, pickForms, refPeople, type FormRef, type Tally, type TallyKind } from './formations';
import { seaStateIn } from './season';
import { POSTURE_SAYS, postureIndex, type PostureName } from './postures';
import { atWar, linkBetween } from './laws/shared';

export type { FormRef };

export type Verb = 'take' | 'hold' | 'strike' | 'give' | 'move' | 'change' | 'watch';

/** Which of a place's forces a pick sends: all of them, one arm, or troops with the ships that carry them (formations.ts ARM_KINDS). */
export type Arm = 'all' | 'fleet' | 'army' | 'air' | 'landing';

/** Orders that send forces name the formations they send (formations.ts pickForms turns "half of Seoul" into refs). */
export type Act =
  | { readonly verb: 'move' | 'take' | 'give'; readonly forms: readonly FormRef[]; readonly to: number }
  /** The fleets spread over the seas along that coast. */
  | { readonly verb: 'blockade'; readonly forms: readonly FormRef[]; readonly coast: number }
  /** A strike on a place, or with `site` on one site in it (`to` is then the site's region), by these air wings. */
  | { readonly verb: 'strike'; readonly forms: readonly FormRef[]; readonly to: number; readonly site?: number }
  /** These formations stop where they stand. */
  | { readonly verb: 'hold'; readonly forms: readonly FormRef[] }
  /** These formations take up a posture of their arm (postures.ts); the orders their old one gave end. */
  | { readonly verb: 'posture'; readonly forms: readonly FormRef[]; readonly posture: PostureName }
  /** Set the kind of heavy equipment the nation's arms works make, or -1 for whatever its army is furthest short of. */
  | { readonly verb: 'produce'; readonly kind: EquipKind | -1 }
  /** Set what the nation's will aims at, or with no aim drop it. */
  | { readonly verb: 'aim'; readonly aim: AimVerb | null; readonly at: number }
  | { readonly verb: 'change'; readonly setting: number; readonly value: number }
  | { readonly verb: 'peace'; readonly with: number }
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
  /**
   * Stand at a footing toward a nation at peace with it, for a reason (will/will.ts WHY). A rise is a
   * public warning and a fall a stand-down, both in the day's words (report.words).
   */
  | { readonly verb: 'footing'; readonly toward: number; readonly footing: Footing; readonly why: number };

export interface Order {
  readonly owner: number;
  readonly act: Act;
  /** 'will' is the player; 'habit' is the nation carrying on by itself; 'posture' a formation's standing order (postures.ts). Will overrides habit. */
  readonly origin: Origin;
}

export type Origin = 'will' | 'habit' | 'posture';

/** 'moving' and 'striking' are the live states; the rest are ends. */
export type IntentStatus = 'moving' | 'striking' | 'arrived' | 'impossible' | 'cancelled';

export interface Intent {
  readonly id: number;
  readonly owner: number;
  readonly verb: 'move' | 'take' | 'give' | 'strike';
  readonly origin: Origin;
  readonly path: readonly number[];
  at: number;
  progressKm: number;
  /** Troops of this group that have passed through the next link so far: a big column takes days to cross. */
  queued: number;
  /** Share of the group's troops the season's seas kept from embarking; 0 if they never did. */
  seaCut: number;
  /** Share of the group's troops its ships could not lift; 0 if they never had to. */
  liftCut: number;
  /** For a gift, the nation it is for; -1 otherwise. */
  readonly recipient: number;
  /** For a strike aimed at one site, the site; -1 otherwise. */
  readonly site: number;
  /** Troops, ships and planes this group carries: what its formations hold where they stand, refreshed each day. */
  readonly carry: number[];
  /** Armour, artillery and air defence moving with the troops: the kit of the formations it carries. */
  readonly kit: number[];
  /** The formations it carries; carry and kit are their sums where they stand. */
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

/** How formations would go somewhere: the plan the drag tag shows, the will weighs and the order then runs. */
export interface Plan {
  readonly from: number;
  readonly path: readonly number[];
  /** Where the troops come ashore, -1 if they never cross water. */
  readonly beach: number;
  /** The port's fleets taken along to lift the troops, when none were named. */
  readonly lift: readonly FormRef[];
  /** The troops that would put to sea, and how many of them the ships lift and the seas let embark. */
  readonly troops: number;
  readonly lifted: number;
  /** Districts next to enemy ground the move would leave without troops of their own: `people` is what stays, 0 for none. */
  readonly screens: readonly { readonly region: number; readonly people: number }[];
  readonly arrival: Arrival;
}

/** guess: the furthest ahead an arrival is worked out; a move that would take longer is refused. */
const PLAN_DAYS = 730;

/**
 * How these formations would go to `to`, or why they cannot. It reads only the owner's own
 * formations, the map, the ports and the seasons, never the enemy, so the player and every AI nation
 * see the same plan before they commit. Refs to formations that are gone are passed over.
 */
export function plan(w: World, P: Params, intents: readonly Intent[], owner: number, forms: readonly FormRef[], to: number): Plan | { readonly refusal: string } {
  const g = w.geo, s = w.state, f = s.forms;
  const live = forms.filter((r) => f.alive[r.slot] && f.gen[r.slot] === r.gen && f.owner[r.slot] === owner);
  if (!live.length) return { refusal: 'no forces there to send' };
  const from = f.region[live[0].slot];
  if (live.some((r) => f.region[r.slot] !== from)) return { refusal: 'the formations stand in different places' };
  if (from === to) return { refusal: 'already there' };
  const carry = [0, 0, 0];
  for (const r of live) carry[f.arm[r.slot]] += refPeople(g, s, r);
  const m: Mover = { troops: carry[FORCE.troops] > 0, ships: carry[FORCE.ships] > 0, planes: carry[FORCE.planes] > 0 };
  const path = pathOf(g, s, owner, from, to, m) ?? (m.troops && !m.ships ? pathOf(g, s, owner, from, to, m, true) : null);
  if (!path) return { refusal: 'no route the force can travel' };
  const troops = carry[FORCE.troops], sails = troops > 0 && path.some((r) => g.regions[r].kind === 'sea');
  let lift: FormRef[] = [];
  if (sails && carry[FORCE.ships] <= 0) {
    let ships = 0;
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === owner && f.region[i] === from && f.arm[i] === FORCE.ships) ships += peopleOf(g, s, i);
    lift = ships > 0 ? pickForms(w, intents, owner, from, 'fleet', troops / P.liftPerShip / ships) : [];
    for (const r of lift) carry[FORCE.ships] += refPeople(g, s, r);
  }
  if (sails && Math.min(troops, carry[FORCE.ships] * P.liftPerShip) < P.minLanding) return { refusal: noLift(g, s, owner, from) };
  const run = estimate(g, s, P, owner, path, carry, s.day);
  if (!Number.isFinite(run.arrival.first)) return { refusal: `it would take more than ${PLAN_DAYS / 365} years to get there` };
  let beach = -1;
  for (let k = 1; k < path.length && beach < 0; k++) if (troops > 0 && g.regions[path[k - 1]].kind === 'sea' && g.regions[path[k]].kind === 'land') beach = path[k];
  return { from, path, beach, lift, troops: sails ? troops : 0, lifted: sails ? run.lifted : 0, screens: screens(g, s, owner, from, troops), arrival: run.arrival };
}

/** Why troops at `from` cannot put to sea: the ships there lift too few, and where the owner's fleets are instead. */
function noLift(g: Geography, s: State, owner: number, from: number): string {
  const f = s.forms;
  let afloat = false;
  for (let i = 0; i < MAX_FORMATIONS && !afloat; i++) afloat = f.alive[i] === 1 && f.owner[i] === owner && f.arm[i] === FORCE.ships && g.regions[f.region[i]].kind === 'sea';
  return `no ships at ${g.regions[from].name} to carry them${afloat ? '; your fleets are at sea' : ''}`;
}

/** The district left behind, when the move takes the last of the owner's troops from land next to an enemy's. */
function screens(g: Geography, s: State, owner: number, from: number, sent: number): Plan['screens'] {
  if (sent <= 0 || g.regions[from].kind !== 'land') return [];
  const f = s.forms, O = g.owners.length;
  let here = 0;
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === owner && f.region[i] === from && f.arm[i] === FORCE.troops) here += peopleOf(g, s, i);
  if (here - sent > 1) return [];
  for (let k = g.adjStart[from]; k < g.adjStart[from + 1]; k++) {
    const l = g.links[g.adjLink[k]], n = l.a === from ? l.b : l.a, h = s.holder[n];
    if (l.kind === 'land' && h >= 0 && atWar(s, O, owner, h)) return [{ region: from, people: 0 }];
  }
  return [];
}

/**
 * Day by day, the move law's own rules for a group carrying `carry` along `path` from day `start`, with
 * nobody in the way: its march, sail or flight, each link's daily passage (hopCapacity), the ships' lift
 * and the season's seas at the ports it sails from. The whole group arrives at once, so first and last
 * are one day; the troops the ships leave behind never come.
 */
function estimate(g: Geography, s: State, P: Params, owner: number, path: readonly number[], carry: readonly number[], start: number): { arrival: Arrival; lifted: number } {
  const O = g.owners.length, sea = (r: number) => g.regions[r].kind === 'sea';
  const barred = (r: number) => s.holder[r] >= 0 && atWar(s, O, owner, s.holder[r]);
  let troops = carry[FORCE.troops], ships = carry[FORCE.ships], at = 0, km = 0, queued = 0, day = start, road = 0, beach = 0, liftCut = 0, seaCut = 0;
  while (at < path.length - 1) {
    if (day - start > PLAN_DAYS) return { arrival: { first: Infinity, last: Infinity, bound: 'march' }, lifted: troops };
    const here = path[at];
    let next = path[at + 1];
    const flying = troops <= 0 && ships <= 0;
    km += flying ? P.flyKmPerDay : sea(next) || sea(here) ? P.sailKmPerDay : P.marchKmPerDay;
    const link = linkBetween(g, here, next), cap = link >= 0 ? hopCapacity(g, s, P, link, day) : Infinity;
    if (Number.isFinite(cap) && troops > 0) {
      queued += cap;
      if (queued < troops) {
        km = Math.min(km, hopKm(g, here, next));
        if (g.links[link].kind === 'coast') beach++; else road++;
        day++;
        continue;
      }
    }
    let reach = at + 1, need = hopKm(g, here, next);
    if (km < need) { day++; continue; }
    while (reach < path.length - 1 && !barred(path[reach])) {
      const a = path[reach], b = path[reach + 1], step = hopKm(g, a, b);
      if (km < need + step || barred(b)) break;
      if (!flying && g.regions[a].kind !== g.regions[b].kind) break;
      if (troops > hopCapacity(g, s, P, linkBetween(g, a, b), day)) break;
      need += step;
      reach++;
    }
    next = path[reach];
    km -= need;
    queued = 0;
    if (sea(next) && troops > 0) {
      const room = (ships * P.liftPerShip) / troops;
      let share = Math.min(1, room);
      if (!sea(here)) {
        liftCut = 1 - share;
        const seas = Math.min(1, room * seaStateIn(g, next, day).share);
        seaCut = share > 0 ? 1 - seas / share : 0;
        share = seas;
      }
      troops *= share;
    } else if (troops > 0) ships = 0;
    at = reach;
    day++;
  }
  const bound: Bound = liftCut >= 0.1 ? 'lift' : seaCut >= 0.1 ? 'season' : beach > 0 && beach >= road ? 'beach' : road > 0 ? 'road' : 'march';
  return { arrival: { first: day, last: day, bound }, lifted: troops };
}

/**
 * Troops a day that can cross a link on `day`: roads, rail and open country over land, ports and the
 * beaches over a coast, as the sea state there allows; Infinity at sea. The move law and the plan both use it.
 */
export function hopCapacity(g: Geography, s: State, P: Params, l: number, day = s.day): number {
  const link = g.links[l];
  if (link.kind === 'land') return P.roadPerDay * link.roads + P.railPerDay * link.rails + P.offRoadPerKm * link.borderKm;
  if (link.kind === 'coast') {
    const land = g.regions[link.a].kind === 'sea' ? link.b : link.a;
    const sea = land === link.a ? link.b : link.a;
    return P.portPerDay * effectivePorts(g, s, land) + P.beachPerKm * link.borderKm * seaStateIn(g, sea, day).share;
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
      if (act.verb === 'take' && recipient >= 0 && s.stance[order.owner * O + recipient] === STANCE.ally) return { ok: false, reason: `${g.owners[recipient].name} is an ally; move there instead` };
      const over = takenOver(g, s, intents, order, forms);
      const p = plan(w, P, intents.filter((it) => !over.has(it)), order.owner, forms, act.to);
      if ('refusal' in p) return { ok: false, reason: p.refusal };
      const sent = [...forms, ...p.lift].filter((r) => s.forms.alive[r.slot] && s.forms.gen[r.slot] === r.gen && s.forms.owner[r.slot] === order.owner);
      const redirected = leave(intents, over, sent);
      let note = act.verb === 'give' ? `${g.owners[recipient].name} takes them on arrival`
        : redirected ? redirected.verb === act.verb ? `redirected from ${g.regions[redirected.to].name}` : `took the forces on their way to ${g.regions[redirected.to].name}` : '';
      if (act.verb === 'take') {
        const target = s.holder[act.to];
        if (target >= 0 && target !== order.owner && s.stance[order.owner * O + target] !== STANCE.war) {
          declareWar(s, O, order.owner, target);
          note = `war with ${g.owners[target].name}`;
        }
      }
      const { carry, kit } = loadOf(g, s, sent);
      const intent: Intent = {
        id: nextId(), owner: order.owner, verb: act.verb, origin: order.origin, path: p.path, at: 0, progressKm: 0, queued: 0, seaCut: 0, liftCut: 0, recipient: act.verb === 'give' ? recipient : -1, site: -1,
        carry, kit, forms: sent.filter((r) => r.people === undefined).map((r) => r.slot), split: sent.filter((r) => r.people !== undefined),
        beach: p.beach, eta: p.arrival, status: 'moving', reason: '', issuedDay: s.day,
      };
      intents.push(intent);
      return { ok: true, intent, note };
    }
    case 'blockade': {
      // The fleet spreads over the seas along that stretch of coast. Shipping to the coast's holder
      // through any zone the fleet holds is denied once they are at war.
      const target = s.holder[act.coast];
      if (target < 0 || target === order.owner) return { ok: false, reason: 'not a foreign coast' };
      if (s.stance[order.owner * O + target] === STANCE.ally) return { ok: false, reason: `${g.owners[target].name} is an ally` };
      const zones = blockadeZones(g, s, act.coast, target);
      const sent: Intent[] = [];
      let reason = zones.length ? 'no forces there to send' : 'no sea the fleet can reach along that coast';
      // Each zone gets an equal part of every fleet sent.
      const part = zones.length > 1 ? act.forms.map((r): FormRef => ({ slot: r.slot, gen: r.gen, people: refPeople(g, s, r) / zones.length })) : act.forms;
      for (const z of zones) {
        const res = issue(w, t, P, intents, { owner: order.owner, origin: order.origin, act: { verb: 'move', forms: part, to: z } }, nextId);
        if (res.ok && res.intent) sent.push(res.intent); else if (!res.ok) reason = res.reason;
      }
      if (!sent.length) return { ok: false, reason };
      let note = `blockading from ${sent.length} sea zones`;
      if (s.stance[order.owner * O + target] !== STANCE.war) {
        declareWar(s, O, order.owner, target);
        note += `, war with ${g.owners[target].name}`;
      }
      return { ok: true, intent: sent[0], note };
    }
    case 'strike': {
      // Air wings stay at their base and strike the target every day until told otherwise. On an
      // ally's ground they strike only the enemies standing there.
      const f = s.forms, wings = act.forms.filter((r) => f.alive[r.slot] && f.gen[r.slot] === r.gen && f.owner[r.slot] === order.owner && f.arm[r.slot] === FORCE.planes);
      if (!wings.length) return { ok: false, reason: 'no air wing there' };
      const from = f.region[wings[0].slot];
      if (wings.some((r) => f.region[r.slot] !== from)) return { ok: false, reason: 'the formations stand in different places' };
      const planes = wings.reduce((a, r) => a + refPeople(g, s, r), 0);
      watch(w, t, order.owner);
      const blind = act.site === undefined ? strikeUnseen(w, order.owner, act.to) : null;
      if (blind) return { ok: false, reason: blind };
      const target = s.holder[act.to];
      if (act.site !== undefined && progress(g, s, g.sites[act.site]) <= 0) return { ok: false, reason: 'nothing has been built there yet' };
      if (act.site !== undefined && (target === order.owner || (target >= 0 && s.stance[order.owner * O + target] === STANCE.ally))) {
        return { ok: false, reason: target === order.owner ? 'it is your own' : `it belongs to ${g.owners[target].name}, an ally` };
      }
      // A base another nation runs is that nation's too: striking it is an attack on both.
      const operator = act.site === undefined ? -1 : g.sites[act.site].operator;
      if (operator >= 0 && (operator === order.owner || s.stance[order.owner * O + operator] === STANCE.ally)) {
        return { ok: false, reason: operator === order.owner ? 'you run it' : `${g.owners[operator].name}, an ally, runs it` };
      }
      const wars: string[] = [];
      if (target >= 0 && target !== order.owner && s.stance[order.owner * O + target] === STANCE.peace) {
        declareWar(s, O, order.owner, target);
        wars.push(g.owners[target].name);
      }
      if (operator >= 0 && s.stance[order.owner * O + operator] === STANCE.peace) {
        declareWar(s, O, order.owner, operator);
        wars.push(g.owners[operator].name);
      }
      // A strike by all of a base's planes replaces the strikes already flying from it, and says so.
      const all = planes >= forcesAt(t, O, from, order.owner, TALLY.airmen) * (1 - 1e-9);
      const notes = wars.length ? [`war with ${wars.join(' and ')}`] : [];
      for (const it of intents) {
        if (!all || it.owner !== order.owner || it.verb !== 'strike' || it.status !== 'striking' || it.path[0] !== from) continue;
        it.status = 'cancelled';
        it.reason = 'replaced by a new target';
        const was = it.site >= 0 ? g.sites[it.site].name : g.regions[it.path[1]].name;
        if (it.origin === 'will' && !notes.includes(`redirected from ${was}`)) notes.push(`redirected from ${was}`);
      }
      const note = notes.join(', ');
      const intent: Intent = {
        id: nextId(), owner: order.owner, verb: 'strike', origin: order.origin, path: [from, act.to], at: 0, progressKm: 0, queued: 0, seaCut: 0, liftCut: 0, recipient: -1, site: act.site ?? -1,
        carry: [0, 0, planes], kit: [0, 0, 0], forms: [], split: [], beach: -1, eta: { first: s.day, last: s.day, bound: 'march' }, status: 'striking', reason: '', issuedDay: s.day,
      };
      intents.push(intent);
      return { ok: true, intent, note };
    }
    case 'hold': {
      const slots = new Set(act.forms.filter((r) => s.forms.gen[r.slot] === r.gen).map((r) => r.slot));
      let n = 0;
      for (const it of intents) {
        if (it.owner !== order.owner || it.status !== 'moving' || !dropForms(it, slots)) continue;
        if (it.forms.length || it.split.length) continue;
        it.status = 'cancelled';
        it.reason = 'ordered to hold';
        n++;
      }
      return { ok: true, note: n ? `${n} movement stopped` : 'holding' };
    }
    case 'posture': {
      const f = s.forms, slots = new Set<number>(), bases = new Set<number>();
      for (const r of act.forms) {
        if (!f.alive[r.slot] || f.gen[r.slot] !== r.gen || f.owner[r.slot] !== order.owner) continue;
        const k = postureIndex(f.arm[r.slot], act.posture);
        if (k < 0) continue;
        f.posture[r.slot] = k;
        slots.add(r.slot);
        if (f.arm[r.slot] === FORCE.planes) bases.add(f.region[r.slot]);
      }
      if (!slots.size) return { ok: false, reason: `none of them can ${act.posture}` };
      // The standing orders the formations' posture gave end with it. A strike names its base, not its wings.
      for (const it of intents) {
        if (it.owner !== order.owner || it.origin !== 'posture') continue;
        const ends = it.status === 'striking' ? bases.has(it.path[0]) : it.status === 'moving' && dropForms(it, slots) && !it.forms.length && !it.split.length;
        if (!ends) continue;
        it.status = 'cancelled';
        it.reason = 'its posture changed';
      }
      return { ok: true, note: POSTURE_SAYS[act.posture] };
    }
    case 'change': {
      s.setting[order.owner * SETTINGS + act.setting] = act.value;
      return { ok: true, note: 'setting changed' };
    }
    case 'peace': {
      const a = order.owner, b = act.with;
      if (s.stance[a * O + b] !== STANCE.war) return { ok: false, reason: `not at war with ${g.owners[b].name}` };
      if (!s.offers[b * O + a]) {
        s.offers[a * O + b] = 1;
        return { ok: true, note: `offered ${g.owners[b].name} peace on current lines` };
      }
      makePeace(s, O, intents, a, b);
      return { ok: true, note: `peace with ${g.owners[b].name}` };
    }
    case 'enter': {
      const me = order.owner, e = act.against, b = act.beside ?? -1, name = (x: number) => g.owners[x].name;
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
      const how = act.level === COMMIT.full ? `in full${allied ? `, as ${name(b)}'s ally` : ''}` : 'with air strikes from its bases';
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
    case 'ban': {
      const a = order.owner, b = act.with, i = banAt(O, a, b, act.good);
      if (a === b || act.good < 0 || act.good >= BANS) return { ok: false, reason: 'nothing to ban there' };
      if (s.stance[a * O + b] === STANCE.war) return { ok: false, reason: `at war with ${g.owners[b].name}; no trade to ban` };
      if (s.ban[i] === (act.on ? 1 : 0)) return { ok: false, reason: act.on ? 'already banned' : 'not banned' };
      s.ban[i] = act.on ? 1 : 0;
      return { ok: true, note: act.on ? `${g.owners[b].name}'s people will think less of you` : 'lifted' };
    }
    case 'aid': {
      const a = order.owner, b = act.to;
      if (a === b || b < 0) return { ok: false, reason: 'nobody there to give to' };
      if (g.owners[a].depth !== 'deep') return { ok: false, reason: 'this nation keeps no books to pay for it' };
      if (s.stance[a * O + b] === STANCE.war) return { ok: false, reason: `at war with ${g.owners[b].name}` };
      if (!(act.usd > 0)) return { ok: false, reason: 'nothing to give' };
      const warmer = giveMoney(g, s, a, b, act.usd);
      return { ok: true, note: `${Math.round(s.favour[b * O + a] * 100)}% of its people now view you favourably, ${(warmer * 100).toFixed(1)} points more` };
    }
    case 'footing': {
      const i = order.owner * O + act.toward;
      if (act.toward === order.owner || s.stance[i] !== STANCE.peace) return { ok: false, reason: 'a footing is toward a nation at peace' };
      if (s.footing[i] === act.footing) return { ok: false, reason: 'already at that footing' };
      const rise = act.footing > s.footing[i];
      s.footing[i] = act.footing;
      s.why[i] = act.why;
      s.footingDay[i] = s.day;
      return { ok: true, note: rise ? `warns ${g.owners[act.toward].name}` : `stands down toward ${g.owners[act.toward].name}` };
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
      return { ok: true, note: `${g.owners[b].name} bought ${pct(a, b)}% of your exports, and you bought ${pct(b, a)}% of its` };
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

/** Whether an order is an attack on a nation its owner is at peace with, counting the nation that runs a struck base. */
function wouldStartWar(g: Geography, s: State, order: Order): boolean {
  const act = order.act, O = g.owners.length;
  const target = act.verb === 'take' || act.verb === 'strike' ? s.holder[act.to] : act.verb === 'blockade' ? s.holder[act.coast] : -1;
  const operator = act.verb === 'strike' && act.site !== undefined ? g.sites[act.site].operator : -1;
  return [target, operator].some((x) => x >= 0 && x !== order.owner && s.stance[order.owner * O + x] === STANCE.peace);
}

/** Why an owner cannot build this here, or null when it can. */
export function buildRefusal(g: Geography, s: State, owner: number, at: number, what: BuildKind): string | null {
  if (g.regions[at].kind !== 'land' || s.holder[at] !== owner) return 'you can only build on ground you hold';
  if (g.owners[owner].depth !== 'deep') return 'this nation keeps no books to pay for it';
  if (s.building[at * BUILDS + BUILD[what]] >= 0) return 'one is already being built here';
  if (BUILD[what] >= SITE_BUILDS) return null;
  const slot = slotOf(g, at, what as SiteBuildKind);
  if (slot < 0) return what === 'port' ? 'there is no coast here' : what === 'terminal' ? 'no sea lane lands here' : 'nothing of that kind can be built here';
  if (isBuilt(g, s, g.sites[slot])) return `a new ${siteWord(what as SiteBuildKind)} already stands here`;
  if (what === 'terminal' && g.goods.lane0[owner * GOODS + GOOD.gas] <= 0) return 'your nation buys no LNG';
  return null;
}

/** guess: how far along a coast one blockade order reaches, so a whole small nation or a stretch of a large one. */
const BLOCKADE_REACH_KM = 500;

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

/** Both sides accepted: the war ends on current lines and attacks between them stop. */
function makePeace(s: State, O: number, intents: Intent[], a: number, b: number) {
  s.stance[a * O + b] = s.stance[b * O + a] = STANCE.peace;
  s.offers[a * O + b] = s.offers[b * O + a] = 0;
  s.started[a * O + b] = s.started[b * O + a] = 0;
  s.commit[a * O + b] = s.commit[b * O + a] = COMMIT.none;
  for (const it of intents) {
    if ((it.status !== 'moving' && it.status !== 'striking') || it.verb === 'move' || it.verb === 'give' || (it.owner !== a && it.owner !== b)) continue;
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
