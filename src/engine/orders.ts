// One order type for the player and every AI nation. An order is an owner applying a verb to a
// target. It becomes an intent, and intents become reactions in the daily step, so an order takes
// as long as the world allows. Limits are consequences: an order the world can start but not finish
// stalls and says why. One it could never start, such as a landing with no ships to lift it, is
// refused with the reason, and nothing happens.

import { AIM, aimRefusal, type AimVerb } from './aims';
import {
  BUILD, BUILDS, COMMIT, EQUIP_KINDS, EQUIP_NAMES, FORCE, GOOD, GOODS, SITE_BUILDS, STANCE, SETTINGS,
  type BuildKind, type Commit, type EquipKind, type Geography, type SiteBuildKind, type State, type World,
} from './world';
import { buildTerms } from './build';
import { isBuilt, progress, siteWord, slotOf } from './sites';
import { strikeUnseen, watch } from './knowledge';
import type { Params } from './rules';
import { BANS, banAt, giveMoney } from './statecraft';
import { TALLY, forcesAt, pickShare, reconcile, type Tally, type TallyKind } from './formations';

export type Verb = 'take' | 'hold' | 'strike' | 'give' | 'move' | 'change' | 'watch';

/** Which of a place's forces a move sends: all of them, one arm, or troops with the ships that carry them. */
export type Arm = 'all' | 'fleet' | 'army' | 'air' | 'landing';
const ARM_KINDS: Record<Arm, readonly number[]> = {
  all: [FORCE.troops, FORCE.ships, FORCE.planes],
  fleet: [FORCE.ships],
  army: [FORCE.troops],
  air: [FORCE.planes],
  landing: [FORCE.troops, FORCE.ships],
};

/** A move of `share` of a place's forces of an arm, or with `formations` of those formations whole (formations.ts). */
export type Act =
  | { readonly verb: 'move'; readonly from: number; readonly to: number; readonly share: number; readonly arm?: Arm; readonly formations?: readonly number[] }
  | { readonly verb: 'take'; readonly from: number; readonly to: number; readonly share: number; readonly arm?: Arm; readonly formations?: readonly number[] }
  | { readonly verb: 'give'; readonly from: number; readonly to: number; readonly share: number; readonly arm?: Arm; readonly formations?: readonly number[] }
  /** `share` of the fleet sails, all of it when left out. */
  | { readonly verb: 'blockade'; readonly from: number; readonly coast: number; readonly share?: number }
  /** A strike on a place, or with `site` on one site in it (`to` is then the site's region), by `share` of the planes (all when left out). */
  | { readonly verb: 'strike'; readonly from: number; readonly to: number; readonly site?: number; readonly share?: number }
  | { readonly verb: 'hold'; readonly at: number }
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
   * someone else's war starts none, so habits may do it.
   */
  | { readonly verb: 'enter'; readonly against: number; readonly level: Exclude<Commit, 0>; readonly beside?: number }
  /** Build something in a region the owner holds, paid from its treasury over the build time (build.ts). */
  | { readonly verb: 'build'; readonly at: number; readonly what: BuildKind };

export interface Order {
  readonly owner: number;
  readonly act: Act;
  /** 'will' is the player; 'habit' is the nation carrying on by itself. Will overrides habit. */
  readonly origin: 'will' | 'habit';
}

/** 'moving' and 'striking' are the live states; the rest are ends. */
export type IntentStatus = 'moving' | 'striking' | 'arrived' | 'impossible' | 'cancelled';

export interface Intent {
  readonly id: number;
  readonly owner: number;
  readonly verb: 'move' | 'take' | 'give' | 'strike';
  readonly origin: 'will' | 'habit';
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
  status: IntentStatus;
  reason: string;
  readonly issuedDay: number;
}

export type Issued =
  | { readonly ok: true; readonly intent?: Intent; readonly note: string }
  | { readonly ok: false; readonly reason: string };

/**
 * Shortest path by km that a group can travel: troops need land (or ships to carry them), ships need
 * water or a port. `afloat` lets a landing's troops sail whether or not ships stand with them.
 */
export function findPath(g: Geography, s: State, t: Tally, owner: number, from: number, to: number, arm: Arm = 'all', afloat = false): number[] | null {
  const any = route(g, s, t, owner, from, to, arm, false, afloat);
  if (!any) return null;
  const safe = route(g, s, t, owner, from, to, arm, true, afloat);
  return safe && safe.km <= SAFE_DETOUR * any.km ? safe.path : any.path;
}

/** A route that keeps off land held by an enemy at war, except the destination, or null. */
export function findSafePath(g: Geography, s: State, t: Tally, owner: number, from: number, to: number, arm: Arm = 'all'): number[] | null {
  return route(g, s, t, owner, from, to, arm, true)?.path ?? null;
}

/** How much longer than the shortest route a way round enemy ground may be. A guess. */
const SAFE_DETOUR = 1.5;

/** How a group would travel: an army that cannot march there sails as a landing, on the ships where it stands. */
export function planRoute(g: Geography, s: State, t: Tally, owner: number, from: number, to: number, asked: Arm): { arm: Arm; path: number[] | null } {
  const path = findPath(g, s, t, owner, from, to, asked);
  if (path || asked !== 'army') return { arm: asked, path };
  return { arm: 'landing', path: findPath(g, s, t, owner, from, to, 'landing', true) };
}

/**
 * The troops a group would put to sea on its path and how many of them the ships it takes along can
 * lift in one wave, before the weather; null when it crosses no water or carries no troops.
 */
export function seaLift(g: Geography, t: Tally, P: Params, owner: number, from: number, path: readonly number[], arm: Arm, share: number): { troops: number; lift: number } | null {
  if (!ARM_KINDS[arm].includes(FORCE.troops) || !path.some((r) => g.regions[r].kind === 'sea')) return null;
  const O = g.owners.length, troops = share * forcesAt(t, O, from, owner, TALLY.troops);
  if (troops <= 0) return null;
  const ships = ARM_KINDS[arm].includes(FORCE.ships) ? share * forcesAt(t, O, from, owner, TALLY.sailors) : 0;
  return { troops, lift: Math.min(troops, ships * P.liftPerShip) };
}

/** Why troops at `from` cannot put to sea: the ships there lift too few, and where the owner's fleets are instead. */
export function noLift(g: Geography, t: Tally, owner: number, from: number): string {
  let afloat = false;
  for (const r of g.regions) afloat ||= r.kind === 'sea' && forcesAt(t, g.owners.length, r.id, owner, TALLY.sailors) > 0;
  return `no ships at ${g.regions[from].name} to carry them${afloat ? '; your fleets are at sea' : ''}`;
}

/**
 * Shortest route by km. Ground forces never cross land of a nation they are at peace with, other
 * than their own, an ally's or the destination; a safe route also keeps off land held by an enemy.
 */
function route(g: Geography, s: State, t: Tally, owner: number, from: number, to: number, arm: Arm, safe: boolean, afloat = false): { path: number[]; km: number } | null {
  const O = g.owners.length, target = s.holder[to];
  const kinds = ARM_KINDS[arm];
  const has = (f: number) => kinds.includes(f) && forcesAt(t, O, from, owner, f as TallyKind) > 0;
  const hasTroops = has(FORCE.troops);
  const hasShips = has(FORCE.ships) || (afloat && hasTroops && kinds.includes(FORCE.ships));
  const flying = !hasShips && !hasTroops && has(FORCE.planes);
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
  switch (act.verb) {
    case 'move':
    case 'take':
    case 'give': {
      if (act.from === act.to) return { ok: false, reason: 'already there' };
      const recipient = s.holder[act.to];
      if (act.verb === 'give' && (recipient < 0 || recipient === order.owner)) return { ok: false, reason: 'nobody there to give to' };
      if (act.verb === 'give' && s.stance[order.owner * O + recipient] === STANCE.war) return { ok: false, reason: 'at war with them' };
      if (act.verb === 'take' && g.regions[act.to].kind === 'outside') return { ok: false, reason: 'beyond the map' };
      if (act.verb === 'take' && recipient >= 0 && s.stance[order.owner * O + recipient] === STANCE.ally) return { ok: false, reason: `${g.owners[recipient].name} is an ally; move there instead` };
      // Planes take no ground: a take sends troops and the ships to carry them, and planes strike.
      if (act.verb === 'take' && act.arm === 'air') return { ok: false, reason: 'planes cannot take ground; strike instead' };
      const asked = act.verb === 'take' && (act.arm ?? 'all') === 'all' ? 'landing' : act.arm ?? 'all';
      if (ARM_KINDS[asked].every((f) => forcesAt(t, O, act.from, order.owner, f as TallyKind) <= 0)) return { ok: false, reason: 'no forces there to send' };
      // An army that cannot march there embarks on the ships in its port; with too few to lift a
      // landing, nobody sails.
      const { arm, path } = planRoute(g, s, t, order.owner, act.from, act.to, asked);
      const share = Math.max(0, Math.min(1, act.share));
      if (!path) return { ok: false, reason: 'no route the force can travel' };
      const lift = seaLift(g, t, P, order.owner, act.from, path, arm, share);
      if (lift && lift.lift < P.minLanding) return { ok: false, reason: noLift(g, t, order.owner, act.from) };
      let redirected = -1, redirectedVerb = '';
      // A player's order redirects forces already on the way from the same place. A habit order
      // gives way to it whole. An earlier order of the player's, when this one sends all of a kind,
      // loses those forces, and ends if nothing is left or its troops would be left without ships.
      // Named formations leave their orders themselves (named below).
      for (const it of act.formations ? [] : intents) {
        if (it.owner !== order.owner || it.status !== 'moving' || it.path[it.at] !== act.from || order.origin !== 'will') continue;
        if (it.origin === 'will') {
          if (share < 1 || !ARM_KINDS[arm].some((f) => it.carry[f] > 0)) continue;
          for (const f of ARM_KINDS[arm]) it.carry[f] = 0;
          it.forms = it.forms.filter((i) => !ARM_KINDS[arm].includes(s.forms.arm[i]));
          if (it.carry[FORCE.troops] <= 0) it.kit.fill(0);
          const stranded = it.carry[FORCE.troops] > 0 && it.carry[FORCE.ships] <= 0 && it.path.slice(it.at).some((r) => g.regions[r].kind === 'sea');
          if (it.carry.some((x) => x > 0) && !stranded) continue;
          redirected = it.path[it.path.length - 1];
          redirectedVerb = it.verb;
        }
        it.status = 'cancelled';
        it.reason = 'replaced by a new order';
      }
      let note = act.verb === 'give' ? `${g.owners[recipient].name} takes them on arrival` : redirected >= 0
        ? redirectedVerb === act.verb ? `redirected from ${g.regions[redirected].name}` : `took the forces on their way to ${g.regions[redirected].name}`
        : '';
      if (act.verb === 'take') {
        const target = s.holder[act.to];
        if (target >= 0 && target !== order.owner && s.stance[order.owner * O + target] !== STANCE.war) {
          declareWar(s, O, order.owner, target);
          note = `war with ${g.owners[target].name}`;
        }
      }
      // Formations named by id are taken as they stand; a share is taken of formations brought up to date with the place.
      if (!act.formations) reconcile(g, s, t, busyForms(intents), act.from);
      const forms = act.formations ? named(g, s, t, P, intents, order.owner, act.from, arm, act.formations) : picked(s, intents, order.owner, act.from, arm, share);
      const { carry, kit } = loadOf(s, forms);
      if (carry.every((x) => x <= 0)) return { ok: false, reason: 'no forces there to send' };
      const intent: Intent = {
        id: nextId(), owner: order.owner, verb: act.verb, origin: order.origin, path, at: 0, progressKm: 0, queued: 0, seaCut: 0, liftCut: 0, recipient: act.verb === 'give' ? recipient : -1, site: -1,
        carry, kit, forms,
        status: 'moving', reason: '', issuedDay: s.day,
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
      let reason = 'no sea the fleet can reach along that coast';
      // Each zone gets an equal part of the fleet.
      reconcile(g, s, t, busyForms(intents), act.from);
      const busy = busyForms(intents, order.owner);
      for (const z of zones) {
        const formations = pickShare(s.forms, act.from, order.owner, FORCE.ships, (act.share ?? 1) / zones.length, busy);
        for (const i of formations) busy.add(i);
        const res = issue(w, t, P, intents, { owner: order.owner, origin: order.origin, act: { verb: 'move', from: act.from, to: z, share: 1, arm: 'fleet', formations } }, nextId);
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
      const planes = forcesAt(t, O, act.from, order.owner, TALLY.airmen);
      if (planes <= 0) return { ok: false, reason: 'no air wing there' };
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
      // The base stands on the holder's land, so the operator's own allies are not attacked by it.
      if (operator >= 0 && s.stance[order.owner * O + operator] === STANCE.peace) {
        setWar(s, O, order.owner, operator);
        wars.push(g.owners[operator].name);
      }
      // A strike by all of a base's planes replaces the strikes already flying from it, and says so.
      const share = Math.max(0, Math.min(1, act.share ?? 1));
      const notes = wars.length ? [`war with ${wars.join(' and ')}`] : [];
      for (const it of intents) {
        if (share < 1 || it.owner !== order.owner || it.verb !== 'strike' || it.status !== 'striking' || it.path[0] !== act.from) continue;
        it.status = 'cancelled';
        it.reason = 'replaced by a new target';
        const was = it.site >= 0 ? g.sites[it.site].name : g.regions[it.path[1]].name;
        if (it.origin === 'will' && !notes.includes(`redirected from ${was}`)) notes.push(`redirected from ${was}`);
      }
      const note = notes.join(', ');
      const intent: Intent = {
        id: nextId(), owner: order.owner, verb: 'strike', origin: order.origin, path: [act.from, act.to], at: 0, progressKm: 0, queued: 0, seaCut: 0, liftCut: 0, recipient: -1, site: act.site ?? -1,
        carry: [0, 0, share * planes], kit: [0, 0, 0], forms: [], status: 'striking', reason: '', issuedDay: s.day,
      };
      intents.push(intent);
      return { ok: true, intent, note };
    }
    case 'hold': {
      let n = 0;
      for (const it of intents) {
        if (it.owner === order.owner && it.status === 'moving' && it.path[it.at] === act.at) {
          it.status = 'cancelled';
          it.reason = 'ordered to hold';
          n++;
        }
      }
      return { ok: true, note: n ? `${n} movement stopped` : 'holding' };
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
      return { ok: true, note: `${entering ? 'war' : 'more war'} with ${name(e)}, ${how}` };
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
    case 'produce': {
      const kind = act.kind;
      s.makes[order.owner] = kind;
      return { ok: true, note: kind === -1 ? 'the arms works make what the army is furthest short of' : `the arms works make ${EQUIP_NAMES[kind]}` };
    }
    case 'aim': {
      if (!act.aim) {
        s.aim[order.owner] = AIM.none;
        s.aimAt[order.owner] = s.aimDay[order.owner] = -1;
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

/** The formations live orders (of one owner, or of all) are carrying. */
function busyForms(intents: readonly Intent[], owner = -1): Set<number> {
  const busy = new Set<number>();
  for (const it of intents) if ((owner < 0 || it.owner === owner) && it.status === 'moving') for (const i of it.forms) busy.add(i);
  return busy;
}

/** `share` of each of the arm's force kinds at a place, as whole formations not already on the way, split for the last of it. */
function picked(s: State, intents: readonly Intent[], owner: number, from: number, arm: Arm, share: number): number[] {
  const busy = busyForms(intents, owner);
  return ARM_KINDS[arm].flatMap((k) => pickShare(s.forms, from, owner, k, share, busy));
}

/**
 * The formations a player picked, of the arm, standing there: each leaves any order it was on, which
 * ends when nothing is left to it. A landing takes as many of the port's ships as it needs to lift them.
 */
function named(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], owner: number, from: number, arm: Arm, ids: readonly number[]): number[] {
  const f = s.forms;
  const forms = ids.filter((i) => f.alive[i] && f.owner[i] === owner && f.region[i] === from && ARM_KINDS[arm].includes(f.arm[i]));
  for (const it of intents) {
    if (it.owner !== owner || it.status !== 'moving' || !it.forms.some((i) => forms.includes(i))) continue;
    it.forms = it.forms.filter((i) => !forms.includes(i));
    if (it.forms.length) continue;
    it.status = 'cancelled';
    it.reason = 'replaced by a new order';
  }
  if (arm !== 'landing' || forms.some((i) => f.arm[i] === FORCE.ships)) return forms;
  const troops = forms.reduce((a, i) => a + (f.arm[i] === FORCE.troops ? f.people[i] : 0), 0);
  const ships = forcesAt(t, g.owners.length, from, owner, TALLY.sailors);
  const busy = busyForms(intents, owner);
  return [...forms, ...pickShare(f, from, owner, FORCE.ships, ships > 0 ? troops / P.liftPerShip / ships : 0, busy)];
}

/** What formations carry: people by force kind, and kit. */
export function loadOf(s: State, forms: readonly number[]): { carry: number[]; kit: number[] } {
  const f = s.forms, carry = [0, 0, 0], kit = Array<number>(EQUIP_KINDS).fill(0);
  for (const i of forms) {
    if (!f.alive[i]) continue;
    carry[f.arm[i]] += f.people[i];
    for (let e = 0; e < EQUIP_KINDS; e++) kit[e] += f.kit[i * EQUIP_KINDS + e];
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

/** War between two owners, and every formal ally of the defender joins against the attacker. */
export function declareWar(s: State, O: number, attacker: number, defender: number) {
  setWar(s, O, attacker, defender);
  for (let o = 0; o < O; o++) if (s.stance[defender * O + o] === STANCE.ally && o !== attacker) setWar(s, O, attacker, o);
}

/** War between two owners, started by the first, fought in full by both; nobody else joins. */
function setWar(s: State, O: number, a: number, b: number) {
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
