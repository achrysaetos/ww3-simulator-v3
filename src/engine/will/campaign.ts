// How a nation at war fights for what it fights for, against each enemy it fights in full (will.md
// 4.8). Land its constitution claims it fights to take: a blockade where its fleet outweighs the
// enemy's, attacks where its troops gather the odds, and a landing in the crossing window, with lift
// gathered at the staging port before it opens. A war it started without such a claim it fights to make
// the enemy pay, by paced strikes on bases. Whatever its aim, it wins back land the enemy holds of its
// own and of every nation it fights for because that nation was invaded: its counter formations
// attack such land next to them (postures.ts), and the campaign gathers troops beside it and attacks
// from there. Everything is read from the nation's picture (read.ts) and given as ordinary orders.

import { TALLY, holds, pickForms, strikeMissiles, type TallyKind } from '../formations';
import { seaStateIn } from '../season';
import { LANDING_KM, LANDING_SEASON, claims } from '../aims';
import { kmToPoint } from '../sites';
import { airDefence, canFlyFrom } from '../postures';
import { distanceKm, fightingWeight, linkBetween } from '../laws/shared';
import type { Params } from '../rules';
import { hopCapacity, type Arm, type Order } from '../orders';
import { RESERVE } from '../goods';
import type { Reading } from './read';
import { invades, siege, stake, theatre, BLOCKADE_SHUT } from './stakes';
import { COMMIT, FORCE, FORM, ROUNDS, STANCE, type Geography, type State, type World } from '../world';
/** What a habit order sends: the formations making up `share` of an arm's forces at a place that are not already on the way. */
const pick = (rd: Reading, r: number, arm: Arm, share = 1) => pickForms(rd.w, rd.intents, rd.o, r, arm, share);
/** The fleets that fight for the sea: ferries and other fleets with no warships stay in port as lift. */
const warships = (rd: Reading, r: number, share: number) => pick(rd, r, 'fleet', share).filter((x) => holds(rd.w.geo, rd.w.state, x.slot, FORM.warships) > 0);

/** Local odds a nation wants before it attacks enemy land: the 3:1 rule of thumb for an attack on a prepared defence (Mearsheimer, 1989). */
export const ATTACK_ODDS = 3;
/** Share of a reserve garrison sent to a threat; the rest stays home. */
const RESERVE_SHARE = 0.5;
/** Smallest group worth sending, in weighted strength; smaller garrisons stay put. */
const MIN_SEND = 2000;
/** Share of each neighbouring garrison that joins a counter-attack. */
const ATTACK_SHARE = 0.8;
/** Odds as seen at which a nation attacks to win back land the enemy took: less than an attack on prepared ground, as the counter posture's. */
const RETAKE_ODDS = 2;
/** Share of its army a nation will gather to win back one place; a hopeless retake drains nothing. */
const GATHER_SHARE = 0.6;
/** Days a column may take to cross into the ground it attacks: a column slower than that is no attack. A guess. */
const ATTACK_DAYS = 30;
/** Odds of its fleet against the enemy's navy, as last seen, at which a nation blockades. A guess. */
const BLOCKADE_ODDS = 2;
/** Days over which a nation spreads the munitions it holds above its reserve on a strike campaign. A guess. */
const PACE_DAYS = 90;

/** One nation's picture of the war at one review: what it sees and how strong each side looks. */
class View {
  readonly g: Geography;
  readonly s: State;
  readonly w: World;
  readonly owner: number;
  readonly P: Params;
  /** Per region: enemy strength as the nation last saw it. */
  readonly enemies: Float64Array;
  /** Troops alone, own and allied (exact) and enemy (as last seen): what takes and holds ground. */
  readonly friendTroops: Float64Array;
  readonly enemyTroops: Float64Array;
  /** Regions whose forces a player's order is using; habits leave them alone. */
  readonly busy = new Set<number>();
  /** Regions whose troops this review's counter-attack has already called on. */
  readonly committed = new Set<number>();
  /** Strength already on its way to each region under a habit order. */
  readonly incoming = new Map<number, number>();
  /** Bases its wings are striking from. */
  readonly striking = new Set<number>();
  /** Whether its troops are already on their way to take ground, and whether its fleets are already at sea under orders. */
  landing = false;
  sailing = false;

  constructor(readonly rd: Reading) {
    const owner = rd.o;
    this.w = rd.w;
    this.owner = owner;
    this.P = rd.P;
    this.g = rd.w.geo;
    this.s = rd.w.state;
    const R = this.g.regions.length, O = this.g.owners.length;
    this.enemies = new Float64Array(R);
    this.friendTroops = new Float64Array(R);
    this.enemyTroops = new Float64Array(R);
    // A nation fighting only for its treaty does not take on the enemy's forces outside its theatre.
    const bound = Array.from({ length: O }, (_, b) => (this.s.stance[owner * O + b] === STANCE.war ? theatre(rd, b) : null));
    for (let r = 0; r < R; r++) {
      for (let b = 0; b < O; b++) {
        const st = this.s.stance[owner * O + b];
        if (b === owner || st === STANCE.ally) this.friendTroops[r] += rd.forces(b, r, TALLY.troops);
        else if (st === STANCE.war && (!bound[b] || bound[b]![r])) {
          const troops = rd.forces(b, r, TALLY.troops);
          this.enemies[r] += fightingWeight(this.g, this.P, r, troops, rd.forces(b, r, TALLY.sailors), rd.forces(b, r, TALLY.airmen));
          this.enemyTroops[r] += troops;
        }
      }
    }
    for (const it of rd.intents) {
      if (it.status === 'striking') this.striking.add(it.path[0]);
      if (it.status !== 'moving') continue;
      if (it.verb === 'take') this.landing = true;
      if (it.verb === 'move' && it.carry[FORCE.ships] > 0 && this.g.regions[it.path[it.path.length - 1]].kind === 'sea') this.sailing = true;
      if (it.origin === 'will') {
        this.busy.add(it.path[0]);
        this.busy.add(it.path[it.path.length - 1]);
        this.busy.add(it.path[it.at]);
      } else if (it.at < it.path.length - 1) {
        const to = it.path[it.path.length - 1];
        this.incoming.set(to, (this.incoming.get(to) ?? 0) + fightingWeight(this.g, this.P, to, it.carry[0], it.carry[1], it.carry[2]));
      }
    }
  }

  own(r: number, k: TallyKind): number {
    return this.rd.own(r, k);
  }

  friendlyGround(r: number): boolean {
    const h = this.s.holder[r], O = this.g.owners.length;
    return this.g.regions[r].kind === 'land' && h >= 0 && (h === this.owner || this.s.stance[this.owner * O + h] === STANCE.ally);
  }

  /** Enemy troops in a region and its neighbours: what could take it next. */
  threat(r: number): number {
    let t = this.enemyTroops[r];
    this.eachNeighbour(r, (v) => { t += this.enemyTroops[v]; });
    return t;
  }

  eachNeighbour(r: number, fn: (v: number) => void) {
    const g = this.g;
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]];
      fn(l.a === r ? l.b : l.a);
    }
  }

}

/**
 * What a nation fights each enemy for, from why it fights. Land its constitution claims it fights to
 * take; a war it started without such a claim it fights to make the enemy pay; any other war it
 * fights to hold its own, which its formations' postures do.
 */
export type Aim = 'take' | 'punish' | 'defend';

export function aimAgainst(w: World, o: number, e: number): Aim {
  const g = w.geo, O = g.owners.length;
  if (claims(g, o, e)) return 'take';
  return w.state.started[o * O + e] ? 'punish' : 'defend';
}

/**
 * Campaigns against each enemy it fights in full, with the verbs the player has: for land it claims, a
 * blockade where its fleet outweighs the enemy's, attacks where its troops can gather the odds, and a
 * landing in the crossing window; to make an enemy pay, strikes on its air and naval bases, paced to
 * the munitions it can spare. A nation the war gains nothing in the end talks (peace).
 */
export function campaign(rd: Reading): Order[] {
  const v = new View(rd), { s, g } = v, O = g.owners.length, out: Order[] = [];
  for (let e = 0; e < O; e++) {
    if (s.stance[v.owner * O + e] !== STANCE.war || s.commit[v.owner * O + e] !== COMMIT.full) continue;
    winBack(v, e, out);
    const aim = aimAgainst(v.w, v.owner, e);
    if (aim === 'take') {
      blockade(v, e, out);
      clearSeas(v, e, out);
      if (!attack(v, e, out)) land(v, e, out);
    } else if (aim === 'punish') punish(v, e, out);
  }
  return out;
}

/**
 * Land e holds that o fights to win back: its own home land, and the home land of each nation it
 * fights for because e invaded it (stakes.ts invaded). Protected land is attacked from every friendly
 * neighbour at once where o's and its allies' troops there gather RETAKE_ODDS, the allies' attacking
 * beside o's as one side (laws/contest); o's own is left to the counter
 * formations next to it. Short of the odds, o gathers its reserves beside the land, from the nearest
 * ground facing no enemy, unless that would take more of its army than GATHER_SHARE.
 */
function winBack(v: View, e: number, out: Order[]) {
  const { g, s } = v, o = v.owner;
  const protects = new Set(stake(v.rd, o, e).reasons.filter((x) => x.row === 'invaded').map((x) => x.for));
  let army = 0;
  for (let r = 0; r < g.regions.length; r++) if (v.friendlyGround(r)) army += v.own(r, TALLY.troops);
  for (let t = 0; t < g.regions.length; t++) {
    const home = g.homeOwner[t];
    if (g.regions[t].kind !== 'land' || s.holder[t] !== e || (home !== o && !protects.has(home)) || v.incoming.has(t)) continue;
    const need = (RETAKE_ODDS * Math.max(v.enemies[t], 1)) / ATTACK_SHARE;
    if (need > GATHER_SHARE * army) continue;
    const from: number[] = [];
    let str = 0, staging = -1;
    v.eachNeighbour(t, (n) => {
      if (!v.friendlyGround(n) || linkBetween(g, n, t) < 0 || g.links[linkBetween(g, n, t)].kind !== 'land') return;
      if (staging < 0 || v.own(n, TALLY.troops) > v.own(staging, TALLY.troops)) staging = n;
      str += v.friendTroops[n];
      if (!v.busy.has(n) && !v.committed.has(n) && v.own(n, TALLY.troops) > 0) from.push(n);
    });
    if (staging < 0) continue;
    if (home !== o && from.length && str >= need) {
      for (const n of from) {
        out.push({ owner: o, origin: 'habit', act: { verb: 'take', forms: pick(v.rd, n, 'army', ATTACK_SHARE), to: t } });
        v.committed.add(n);
      }
      v.incoming.set(t, str * ATTACK_SHARE);
      continue;
    }
    let left = need - v.own(staging, TALLY.troops) - (v.incoming.get(staging) ?? 0);
    const spare = g.regions.filter((q) => q.id !== staging && v.friendlyGround(q.id) && !v.busy.has(q.id) && !v.committed.has(q.id) &&
      v.threat(q.id) === 0 && v.own(q.id, TALLY.troops) * RESERVE_SHARE >= MIN_SEND).map((q) => q.id).sort((a, b) => distanceKm(g, a, staging) - distanceKm(g, b, staging));
    for (const q of spare) {
      if (left <= 0) break;
      // Not safePath: a route into an ally's land counts the ally's other land as the enemy's (orders.ts route).
      if (!v.rd.path(q, staging, 'army')) continue;
      out.push({ owner: o, origin: 'habit', act: { verb: 'move', forms: pick(v.rd, q, 'army', RESERVE_SHARE), to: staging } });
      v.committed.add(q);
      left -= v.own(q, TALLY.troops) * RESERVE_SHARE;
    }
    v.incoming.set(staging, (v.incoming.get(staging) ?? 0) + need - Math.max(left, 0));
  }
}

/** A nation's fleets close an enemy's sea lanes once they outweigh its navy, as last seen, off its coast. */
function blockade(v: View, e: number, out: Order[]) {
  const { g, s } = v;
  if (!g.lanes.some((l) => s.holder[l.to] === e) || siege(v.rd, v.owner, e).closed >= BLOCKADE_SHUT) return;
  const capital = g.capital[e];
  if (capital < 0) return;
  // A blockade already sailing is left to arrive.
  if (v.sailing) return;
  let navy = 0;
  for (const z of coastZones(g, s, e)) navy += v.rd.forces(e, z, TALLY.sailors) * v.P.shipWeight;
  let port = -1;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'land' || s.holder[r] !== v.owner || v.busy.has(r) || v.own(r, TALLY.sailors) <= 0) continue;
    if (distanceKm(g, r, capital) > LANDING_KM * 2) continue;
    if (port < 0 || v.own(r, TALLY.sailors) > v.own(port, TALLY.sailors)) port = r;
  }
  if (port < 0 || v.own(port, TALLY.sailors) * v.P.shipWeight < BLOCKADE_ODDS * navy) return;
  out.push({ owner: v.owner, origin: 'habit', act: { verb: 'blockade', forms: pick(v.rd, port, 'fleet'), coast: capital } });
}

/**
 * The enemy's warships seen in the seas off its coast are sought out, the strongest squadron the
 * nation's idle fleets outweigh two to one first, so the seas a landing needs are held. Ships already
 * on station off the coast stay there. With no squadron to seek, seas off the coast that neither side
 * holds are taken up, each by half of the nearest fleet, on station or not.
 */
function clearSeas(v: View, e: number, out: Order[]) {
  const { g, s } = v;
  if (v.sailing) return;
  const off = new Set(coastZones(g, s, e));
  const fleets = g.regions.filter((r) => v.own(r.id, TALLY.sailors) > 0 && !v.busy.has(r.id) && v.enemies[r.id] === 0 && !off.has(r.id)).map((r) => r.id);
  const strength = fleets.reduce((a, r) => a + v.own(r, TALLY.sailors), 0) * RESERVE_SHARE * v.P.shipWeight;
  let target = -1, most = 0;
  for (const z of off) {
    const enemy = v.rd.forces(e, z, TALLY.sailors) * v.P.shipWeight;
    // A squadron the nation's ships already there outweigh two to one needs no more sent after it.
    if (v.own(z, TALLY.sailors) * v.P.shipWeight >= BLOCKADE_ODDS * enemy) continue;
    if (enemy > most && strength >= BLOCKADE_ODDS * enemy && !v.incoming.has(z)) { most = enemy; target = z; }
  }
  if (target >= 0) {
    for (const r of fleets) out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms: warships(v.rd, r, RESERVE_SHARE), to: target } });
    v.sailing = true;
    return;
  }
  const idle = new Set(g.regions.filter((r) => !v.busy.has(r.id) && v.enemies[r.id] === 0 && v.own(r.id, TALLY.sailors) * RESERVE_SHARE * v.P.shipWeight >= MIN_SEND).map((r) => r.id));
  for (const z of off) {
    if (v.own(z, TALLY.sailors) >= 1 || v.enemies[z] > 0 || v.incoming.has(z) || !idle.size) continue;
    const from = [...idle].reduce((a, b) => (distanceKm(g, b, z) < distanceKm(g, a, z) ? b : a));
    const forms = warships(v.rd, from, RESERVE_SHARE);
    idle.delete(from);
    if (!forms.length) continue;
    out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms, to: z } });
    v.incoming.set(z, v.own(from, TALLY.sailors) * RESERVE_SHARE * v.P.shipWeight);
    v.sailing = true;
  }
}

/** Enemy home land next to friendly ground is attacked from every friendly neighbour at once where together they gather the odds. */
function attack(v: View, e: number, out: Order[]): boolean {
  const { g, s } = v;
  let any = false;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'land' || s.holder[r] !== e || g.homeOwner[r] !== e || v.incoming.has(r)) continue;
    const from: number[] = [];
    let str = 0;
    v.eachNeighbour(r, (n) => {
      if (v.busy.has(n) || v.committed.has(n) || !v.friendlyGround(n) || v.own(n, TALLY.troops) <= 0) return;
      // A garrison facing other enemy troops keeps them, and a column that could not cross in a month stays.
      if (v.threat(n) - v.enemyTroops[r] > v.friendTroops[n] * (1 - ATTACK_SHARE)) return;
      if (v.own(n, TALLY.troops) * ATTACK_SHARE > ATTACK_DAYS * hopCapacity(g, s, v.P, linkBetween(g, n, r))) return;
      from.push(n);
      str += v.own(n, TALLY.troops) * ATTACK_SHARE;
    });
    if (!from.length || str < ATTACK_ODDS * Math.max(v.enemies[r], 1)) continue;
    for (const n of from) {
      out.push({ owner: v.owner, origin: 'habit', act: { verb: 'take', forms: pick(v.rd, n, 'army', ATTACK_SHARE), to: r } });
      v.committed.add(n);
    }
    v.incoming.set(r, str);
    any = true;
  }
  return any;
}

/**
 * Troops sail from ports within reach to the enemy's most weakly held coast in the crossing window,
 * once the nation's fleets hold the seas off it and the troops its ships can lift gather the odds.
 */
function land(v: View, e: number, out: Order[]) {
  const { g, s } = v;
  if (v.landing) return;
  let best = -1, sources: number[] = [], carried = 0, short = -1, staging = -1;
  for (let t = 0; t < g.regions.length; t++) {
    if (g.regions[t].kind !== 'land' || s.holder[t] !== e || g.homeOwner[t] !== e) continue;
    // Ground reached over land is for an attack, not a landing.
    let held = true, seas = 1, coastal = false, overland = false, nearby = 0;
    v.eachNeighbour(t, (z) => {
      if (g.regions[z].kind === 'land') {
        if (v.friendlyGround(z)) overland = true;
        else nearby += v.enemyTroops[z];
        return;
      }
      if (g.regions[z].kind !== 'sea') return;
      coastal = true;
      if (v.enemies[z] > 0 || v.own(z, TALLY.sailors) <= 0) held = false;
      seas = Math.min(seas, seaStateIn(g, z, s.day).share);
    });
    if (!coastal || overland || !held) continue;
    // Out of the crossing window the nation still readies the lift for the next one.
    const window = seas >= LANDING_SEASON;
    const from: number[] = [];
    let troops = 0, port = -1;
    for (let r = 0; r < g.regions.length; r++) {
      if (g.regions[r].kind !== 'land' || s.holder[r] !== v.owner || v.busy.has(r) || v.committed.has(r)) continue;
      if (v.own(r, TALLY.troops) <= 0 || distanceKm(g, r, t) > LANDING_KM || !g.regions[r].ports) continue;
      if (port < 0 || v.own(r, TALLY.troops) > v.own(port, TALLY.troops)) port = r;
      if (v.own(r, TALLY.sailors) <= 0) continue;
      from.push(r);
      // Only as many troops sail as the ships in port can lift through today's seas.
      troops += Math.min(v.own(r, TALLY.troops) * seas, v.rd.lift(r, t) * seas);
    }
    // A beachhead must hold against the troops next to it as well as those on it: they arrive overland
    // faster than a second wave by sea.
    const need = Math.max(MIN_SEND, ATTACK_ODDS * (v.enemyTroops[t] + nearby));
    if (!window || troops < need) {
      // Troops enough but too few ships: the target waits for the lift to gather.
      const lift = port >= 0 ? v.rd.lift(port, t) * LANDING_SEASON : 0;
      if (port >= 0 && v.own(port, TALLY.troops) * LANDING_SEASON >= need && lift < need && (short < 0 || v.enemyTroops[t] < v.enemyTroops[short])) { short = t; staging = port; }
      continue;
    }
    if (best < 0 || v.enemyTroops[t] < v.enemyTroops[best]) { best = t; sources = from; carried = troops; }
  }
  if (best < 0) {
    if (staging >= 0 && !v.sailing) gatherLift(v, staging, out);
    return;
  }
  for (const r of sources) {
    out.push({ owner: v.owner, origin: 'habit', act: { verb: 'take', forms: pick(v.rd, r, 'landing', 1), to: best } });
    v.committed.add(r);
  }
  v.incoming.set(best, carried);
}

/**
 * Fleets in its ports beyond a landing's reach, with no enemy near, sail to the port where its troops
 * wait, so the next crossing window finds lift there.
 */
function gatherLift(v: View, port: number, out: Order[]) {
  const { g, s } = v;
  for (let r = 0; r < g.regions.length; r++) {
    if (r === port || g.regions[r].kind !== 'land' || s.holder[r] !== v.owner || v.busy.has(r) || v.committed.has(r)) continue;
    if (v.own(r, TALLY.sailors) * v.P.shipWeight < MIN_SEND || v.threat(r) > 0 || distanceKm(g, r, port) <= LANDING_KM) continue;
    out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms: pick(v.rd, r, 'fleet', 1), to: port } });
  }
  v.sailing = true;
}

/**
 * Idle wings strike the enemy's air and naval bases in reach, the biggest standing first as last seen,
 * as many as the munitions the nation can spare a day allow: what its works make, and what it holds
 * above its reserve spread over a season.
 */
function punish(v: View, e: number, out: Order[]) {
  const { g, s, P } = v, o = v.owner;
  let spare = munitionsSpare(v);
  if (spare <= 0) return;
  const struck = new Set<number>();
  for (const it of v.rd.intents) if (it.verb === 'strike' && it.status === 'striking' && it.site >= 0) struck.add(it.site);
  const targets = g.sites.filter((x) => (x.kind === 'airbase' || x.kind === 'navalbase') && s.holder[x.region] === e && !struck.has(x.id) && v.rd.workSeen(x.id) > 0)
    .sort((a, b) => b.size * v.rd.siteSeen(b.id) - a.size * v.rd.siteSeen(a.id) || a.id - b.id);
  for (let r = 0; r < g.regions.length && targets.length; r++) {
    const planes = v.own(r, TALLY.airmen);
    if (planes * P.planeWeight < MIN_SEND || v.striking.has(r) || v.busy.has(r) || !canFlyFrom(g, s, o, r)) continue;
    const use = P.missilesPerSortie * planes * g.quality[o] * v.rd.readiness(r);
    if (use > spare) break;
    const k = targets.findIndex((t) => kmToPoint(g, r, t.lon, t.lat) <= P.airRangeKm && airDefence(v.rd, t.region) < planes);
    if (k < 0) continue;
    out.push({ owner: o, origin: 'habit', act: { verb: 'strike', forms: pick(v.rd, r, 'air'), to: targets[k].region, site: targets[k].id } });
    targets.splice(k, 1);
    spare -= use;
  }
}

/**
 * Missiles a nation can fire a day on new strikes: what it makes and a season's share of what its
 * wings and missile brigades hold above the reserve it keeps for the decisive battle, less what its strikes already fire. Once
 * an enemy stands on its home land, or its own troops are on their way to take enemy land, it keeps
 * none back.
 */
function munitionsSpare(v: View): number {
  const { g, s, P, rd } = v, o = v.owner, O = g.owners.length;
  if (!g.goods.armed[o]) return Infinity;
  let decisive = rd.intents.some((it) => it.verb === 'take' && it.status === 'moving');
  for (let e = 0; e < O && !decisive; e++) decisive = s.stance[o * O + e] === STANCE.war && invades(rd, e, o) >= 0;
  const missiles = strikeMissiles(g, s, o), floor = decisive ? 0 : RESERVE.value * missiles.full;
  let spare = g.goods.munitionsMade[o] * g.goods.roundsPerUsd[o * ROUNDS.length + 1] + Math.max(0, missiles.held - floor) / PACE_DAYS;
  for (const it of rd.intents) {
    if (it.verb !== 'strike' || it.status !== 'striking') continue;
    const r = it.path[0];
    spare -= P.missilesPerSortie * Math.min(it.carry[FORCE.planes], v.own(r, TALLY.airmen)) * g.quality[o] * rd.readiness(r);
  }
  return spare;
}

/** Sea zones touching land a nation holds. */
function coastZones(g: Geography, s: State, o: number): number[] {
  const out: number[] = [];
  for (let z = 0; z < g.regions.length; z++) if (g.regions[z].kind === 'sea' && offCoast(g, s, z, (x) => x === o)) out.push(z);
  return out;
}

/** Whether a sea zone touches land held by a nation on the given side. */
export function offCoast(g: Geography, s: State, sea: number, onSide: (x: number) => boolean): boolean {
  for (let k = g.adjStart[sea]; k < g.adjStart[sea + 1]; k++) {
    const l = g.links[g.adjLink[k]], n = l.a === sea ? l.b : l.a;
    if (g.regions[n].kind === 'land' && onSide(s.holder[n])) return true;
  }
  return false;
}


