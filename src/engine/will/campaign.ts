// How a nation at war fights for what it fights for, against each enemy it fights in full (will.md
// 4.8). Land its constitution claims it fights to take: strikes on the enemy's air bases, a blockade
// where its fleet outweighs the enemy's, attacks where its troops gather the odds, and a landing in
// strength in the crossing window on the land the enemy's capital stands on, with troops and lift
// gathered at the staging port before the window opens. A war it started without such a claim it
// fights to make the enemy pay, by paced strikes on bases. Whatever its aim, it wins back land the enemy holds of its
// own and of every nation it fights for because that nation was invaded: its counter formations
// attack such land next to them (postures.ts), and the campaign gathers troops beside it and attacks
// from there. Everything is read from the nation's picture (read.ts) and given as ordinary orders.

import { TALLY, holds, pickForms, aircraftCarried, firesSalvos, isSalvo, salvoRounds, strikeMissiles, type FormRef, type TallyKind } from '../formations';
import { seaStateIn } from '../season';
import { LANDING_KM, LANDING_SEASON, claims } from '../aims';
import { kmToPoint } from '../sites';
import { Force, canFlyFrom, inStrength, seenAt } from '../postures';
import { distanceKm, fightingWeight, linkBetween } from '../laws/shared';
import type { Params } from '../rules';
import { hopCapacity, plan, type Arm, type Intent, type Order } from '../orders';
import { pushRate } from '../laws/contest';
import { RESERVE } from '../goods';
import type { Reading } from './read';
import { invades, siege, stake, theatre, BLOCKADE_SHUT } from './stakes';
import { COMMIT, FORCE, FORM, FORM_KINDS, MAX_FORMATIONS, ROUNDS, STANCE, depthKm, type Geography, type SiteKind, type State, type World } from '../world';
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
/** Share of its army a nation will gather to win back one place; a hopeless retake drains nothing. */
const GATHER_SHARE = 0.6;
/** Days a column may take to cross into the ground it attacks: a column slower than that is no attack. A guess. */
const ATTACK_DAYS = 30;
/** Odds of its fleet against the enemy's navy, as last seen, at which a nation blockades. A guess. */
const BLOCKADE_ODDS = 2;
/** Days of waves over which a landing must put its strength ashore: about as long as the defenders beside the beach take to march onto it. A guess. */
const LANDING_DAYS = 4;
/** Days over which a nation spreads the munitions it holds above its reserve on a strike campaign. A guess. */
const PACE_DAYS = 90;
/** Days from the start of its war in which a nation spends at once what it holds above its reserve: the opening salvo. A guess, one review. */
const OPENING_DAYS = 7;
/** Share of an air base it must see still standing for its rocket forces to fire on it. A guess. */
const WRECKED = 0.25;

/** One nation's picture of the war at one review: what it sees and how strong each side looks. */
class View {
  readonly g: Geography;
  readonly s: State;
  readonly w: World;
  readonly owner: number;
  readonly P: Params;
  /** Per region: enemy strength as the nation last saw it. */
  readonly enemies: Float64Array;
  /** Per region: enemy troops alone, as last seen: what takes and holds ground. */
  readonly enemyTroops: Float64Array;
  /** Regions whose forces a player's order is using; habits leave them alone. */
  readonly busy = new Set<number>();
  /** Regions whose troops this review's counter-attack has already called on. */
  readonly committed = new Set<number>();
  /** Strength already on its way to each region under a habit order. */
  readonly incoming = new Map<number, number>();
  /** Bases its wings are flying from. */
  readonly striking = new Set<number>();
  /** The nations it is at war with. */
  readonly enemyOwners: number[] = [];
  /** Its troops and kit on its side's ground: what it could gather anywhere. */
  readonly army: Force;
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
    this.enemyTroops = new Float64Array(R);
    // A nation fighting only for its treaty does not take on the enemy's forces outside its theatre.
    const bound = Array.from({ length: O }, (_, b) => (this.s.stance[owner * O + b] === STANCE.war ? theatre(rd, b) : null));
    for (let b = 0; b < O; b++) if (this.s.stance[owner * O + b] === STANCE.war) this.enemyOwners.push(b);
    this.army = new Force(rd);
    for (let r = 0; r < R; r++) if (this.friendlyGround(r) && rd.own(r, TALLY.troops) > 0) this.army.region(owner, r, 1);
    for (let r = 0; r < R; r++) {
      for (let b = 0; b < O; b++) {
        if (this.s.stance[owner * O + b] === STANCE.war && (!bound[b] || bound[b]![r])) {
          const troops = rd.forces(b, r, TALLY.troops);
          this.enemies[r] += fightingWeight(this.g, this.P, r, troops, rd.forces(b, r, TALLY.sailors), rd.forces(b, r, TALLY.aircraft));
          this.enemyTroops[r] += troops;
        }
      }
    }
    for (const it of rd.intents) {
      if (it.status === 'flying' && !isSalvo(this.s, it)) this.striking.add(it.path[0]);
      if (it.status !== 'moving') continue;
      if (it.verb === 'take') this.landing = true;
      if (it.verb === 'move' && it.carry[FORCE.ships] > 0 && this.g.regions[it.path[it.path.length - 1]].kind === 'sea') this.sailing = true;
      if (it.origin === 'will') {
        this.busy.add(it.path[0]);
        this.busy.add(it.path[it.path.length - 1]);
        this.busy.add(it.path[it.at]);
      } else if (it.at < it.path.length - 1 && rd.w.state.day <= it.eta.last) {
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

  /**
   * Whether ground n, once `share` of its own troops (or of `troops`, once gathered) set out for r,
   * still holds against the enemy troops beside it elsewhere, by strength as the battle would weigh it.
   */
  keeps(n: number, r: number, share: number, troops = this.own(n, TALLY.troops)): boolean {
    const mine = new Force(this.rd).region(this.owner, n, 1), stay = new Force(this.rd), threat = new Force(this.rd), O = this.g.owners.length;
    for (let b = 0; b < O; b++) if (this.s.stance[this.owner * O + b] === STANCE.ally) stay.region(b, n, 1);
    this.eachNeighbour(n, (m) => {
      const l = linkBetween(this.g, n, m);
      if (m !== r && l >= 0 && this.g.links[l].kind === 'land') for (const b of this.enemyOwners) threat.region(b, m, 1);
    });
    if (threat.troops <= 0) return true;
    const held = (mine.troops > 0 ? mine : this.army).strength(n, (1 - share) * troops, true) + stay.strength(n, stay.troops, true);
    return threat.strength(n) <= held;
  }

  /** The enemy troops who would fight for r, as seen: those in it, and the share of a reserve that marches to a threat from the enemy ground beside it. */
  defenders(r: number): Force {
    const f = seenAt(this.rd, this.enemyOwners, r);
    this.eachNeighbour(r, (m) => {
      const l = linkBetween(this.g, r, m), h = this.s.holder[m];
      if (l >= 0 && this.g.links[l].kind === 'land' && h >= 0 && this.enemyOwners.includes(h)) for (const b of this.enemyOwners) f.region(b, m, RESERVE_SHARE);
    });
    return f;
  }

  eachNeighbour(r: number, fn: (v: number) => void) {
    const g = this.g;
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
      if (g.regions[v].kind !== 'home') fn(v);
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
 * Campaigns against each enemy it fights in full, with the verbs the player has: for land it claims,
 * strikes on its air bases, a blockade where its fleet outweighs the enemy's, attacks where its troops
 * can gather the odds, and a landing in the crossing window; to make an enemy pay, strikes on its air
 * and naval bases. Strikes are paced to the munitions it can spare. A nation the war gains nothing in
 * the end talks (will.ts peace).
 */
export function campaign(rd: Reading): Order[] {
  const v = new View(rd), { s, g } = v, O = g.owners.length, out: Order[] = [];
  for (let e = 0; e < O; e++) {
    if (s.stance[v.owner * O + e] !== STANCE.war || s.commit[v.owner * O + e] !== COMMIT.full) continue;
    winBack(v, e, out);
    const aim = aimAgainst(v.w, v.owner, e);
    if (aim === 'take') {
      strikeBases(v, e, ['airbase'], out);
      blockade(v, e, out);
      clearSeas(v, e, out);
      if (!attack(v, e, out)) land(v, e, out);
    } else if (aim === 'punish') strikeBases(v, e, ['airbase', 'navalbase'], out);
  }
  return out;
}

/**
 * Land e holds that o fights to win back: its own home land, and the home land of each nation it
 * fights for because e invaded it (stakes.ts invaded). Protected land is attacked from every friendly
 * neighbour at once where o's own troops there would carry it (carries) against the enemy holding
 * it as seen; o's own is left to the counter formations next to it. Short of that, o gathers beside
 * the land, at the neighbour with the most of its troops, as many as would carry it, a front at least,
 * reckoned like those already there once a front stands there and like its army's before.
 */
function winBack(v: View, e: number, out: Order[]) {
  const { g, s, P } = v, o = v.owner;
  const protects = new Set(stake(v.rd, o, e).reasons.filter((x) => x.row === 'invaded').map((x) => x.for));
  for (let t = 0; t < g.regions.length; t++) {
    const home = g.homeOwner[t];
    if (g.regions[t].kind !== 'land' || s.holder[t] !== e || (home !== o && !protects.has(home)) || v.incoming.has(t)) continue;
    const held = v.defenders(t), from: number[] = [], force = new Force(v.rd);
    let staging = -1;
    v.eachNeighbour(t, (n) => {
      if (!v.friendlyGround(n) || linkBetween(g, n, t) < 0 || g.links[linkBetween(g, n, t)].kind !== 'land') return;
      if (staging < 0 || v.own(n, TALLY.troops) > v.own(staging, TALLY.troops)) staging = n;
      if (v.busy.has(n) || v.committed.has(n) || v.own(n, TALLY.troops) <= 0) return;
      from.push(n);
      force.region(o, n, ATTACK_SHARE);
    });
    if (staging < 0) continue;
    if (home !== o && from.length && carries(v, t, force, force.troops, held)) {
      for (const n of from) {
        out.push({ owner: o, origin: 'habit', act: { verb: 'take', forms: pick(v.rd, n, 'army', ATTACK_SHARE), to: t } });
        v.committed.add(n);
      }
      v.incoming.set(t, force.troops);
      continue;
    }
    const front = P.frontDensity * depthKm(g, t), most = GATHER_SHARE * v.army.troops;
    const like = force.troops >= front ? force : v.army, enough = (n: number) => carries(v, t, like, n, held);
    if (enough(most)) gather(v, staging, fewest(front, most, enough) / ATTACK_SHARE, out);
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

/** The least of lo..hi for which `ok` holds, ok(hi) being true: lo itself if it does. */
function fewest(lo: number, hi: number, ok: (x: number) => boolean): number {
  if (ok(lo)) return lo;
  for (let k = 0; k < 20; k++) { const mid = (lo + hi) / 2; if (ok(mid)) hi = mid; else lo = mid; }
  return hi;
}

/**
 * Whether `troops` of a force like `force` attacking into r would carry it against `more` times the
 * defenders `held`, as the battle and the push weigh it (laws/contest battleLaws and pushRate), day by
 * day: each side's strength falls with its readiness, which its losses wear down; the push crosses
 * the district, or the defenders break, outmatched below breakReadiness, within ATTACK_DAYS, before
 * the attackers break the same way.
 */
function carries(v: View, r: number, force: Force, troops: number, held: Force, more = 1): boolean {
  const P = v.P, depth = depthKm(v.g, r);
  let aR = force.readiness, dR = held.readiness, aT = troops, dT = more * held.troops, km = 0;
  if (aT <= 0 || aR <= 0) return false;
  if (dT <= 0 || dR <= 0) return true;
  const A = force.strength(r, troops) / aR, D = (more * held.strength(r, undefined, true)) / dR;
  for (let day = 0; day < ATTACK_DAYS; day++) {
    const att = A * aR, def = D * dR;
    if (def < att && dR < P.breakReadiness) return true;
    if (att < def && aR < P.breakReadiness) return false;
    km = Math.max(km + pushRate(P, att, def), 0);
    if (km >= depth) return true;
    const aLost = P.attrition * def, dLost = P.attrition * att;
    aR -= (P.shock * aLost) / aT;
    dR -= (P.shock * dLost) / dT;
    aT -= aLost;
    dT -= dLost;
    if (aT <= 0) return false;
    if (dT <= 0) return true;
  }
  return false;
}

/**
 * Enemy home land next to friendly ground is attacked from friendly neighbours at once where they
 * would carry it (carries), against its defenders as seen. Each sends the same share of its troops,
 * what would carry it against ATTACK_ODDS' share more defenders than it sees (it may not have seen
 * them all), at most ATTACK_SHARE; a neighbour joins only if it would still hold against the enemy
 * beside it elsewhere, sending only what carries the place where more would leave it open, and what
 * its road passes within ATTACK_DAYS. Short of that anywhere, reserves gather at the start line of the
 * attack the fewest more troops would carry, its neighbour with the most of its own troops: as many
 * as would carry it (like those there once a front stands there, else like its army's), a front at
 * least, and enough besides that the line still holds once they go, so a beachhead fills until it can
 * break out.
 */
function attack(v: View, e: number, out: Order[]): boolean {
  const { g, s, P } = v;
  const most = GATHER_SHARE * v.army.troops;
  let any = false, best: { at: number; need: number } | null = null;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'land' || s.holder[r] !== e || g.homeOwner[r] !== e || v.incoming.has(r)) continue;
    const front = P.frontDensity * depthKm(g, r), held = v.defenders(r);
    let from: number[] = [], line = -1;
    v.eachNeighbour(r, (n) => {
      const l = linkBetween(g, n, r);
      if (v.busy.has(n) || v.committed.has(n) || !v.friendlyGround(n) || l < 0 || g.links[l].kind !== 'land') return;
      const own = v.own(n, TALLY.troops);
      if (ATTACK_DAYS * hopCapacity(g, s, P, l) >= front && (line < 0 || own > v.own(line, TALLY.troops))) line = n;
      if (own > 0) from.push(n);
    });
    // A column the road cannot pass within ATTACK_DAYS sends what it can.
    const sends = (n: number, share: number) => Math.min(share, (ATTACK_DAYS * hopCapacity(g, s, P, linkBetween(g, n, r))) / v.own(n, TALLY.troops));
    const force = (share: number) => from.reduce((f, n) => f.region(v.owner, n, sends(n, share)), new Force(v.rd));
    const works = (share: number, more = 1) => { const f = force(share); return carries(v, r, f, f.troops, held, more); };
    const margin = inStrength(P, ATTACK_ODDS);
    let share = 0;
    for (let tries = from.length; tries > 0 && from.length && works(ATTACK_SHARE); tries--) {
      share = works(ATTACK_SHARE, margin) ? fewest(0, ATTACK_SHARE, (x) => works(x, margin)) : ATTACK_SHARE;
      // A start line that would not hold once that share leaves sends only what carries the place.
      if (!from.every((n) => v.keeps(n, r, sends(n, share)))) share = Math.min(share, fewest(0, ATTACK_SHARE, (x) => works(x)));
      const fit = from.filter((n) => v.keeps(n, r, sends(n, share)));
      if (fit.length === from.length) break;
      from = fit;
      share = 0;
    }
    // An attack beaten back there within ATTACK_DAYS is not made again until more have gathered.
    const beaten = v.rd.intents.some((it) => it.verb === 'take' && it.path[it.path.length - 1] === r && it.status === 'impossible' && it.reason.startsWith('beaten back') && s.day - it.issuedDay <= ATTACK_DAYS);
    if (share > 0 && works(share) && !(beaten && share >= ATTACK_SHARE)) {
      for (const n of from) {
        out.push({ owner: v.owner, origin: 'habit', act: { verb: 'take', forms: pick(v.rd, n, 'army', sends(n, share)), to: r } });
        v.committed.add(n);
      }
      v.incoming.set(r, force(share).troops);
      any = true;
    } else if (line >= 0 && carries(v, r, v.army, most, held)) {
      const there = new Force(v.rd).region(v.owner, line, 1), like = there.troops >= front ? there : v.army;
      const more = beaten ? margin : 1, troops = fewest(front, most, (n) => carries(v, r, like, n, held, more));
      const stay = v.keeps(line, r, 0, most) ? fewest(0, most, (n) => v.keeps(line, r, 0, n)) : Infinity;
      const gathered = Math.max(troops / ATTACK_SHARE, troops + stay);
      if (gathered <= most && (!best || gathered < best.need)) best = { at: line, need: gathered };
    }
  }
  if (!any && best) gather(v, best.at, best.need, out);
  return any;
}

/**
 * A landing in strength. The beach is the enemy's coast it has looked at, its fleets hold every sea
 * off, and no friendly ground touches, with the fewest defenders on and beside it as seen; the landing
 * needs 3:1 over them all, since those beside it march to it faster than a second wave sails. The
 * nation gathers at its staging port, the one in reach where its troops stand thickest: fleets that
 * are only lift sail there, and reserves facing no enemy march there until it holds as many troops as
 * its ships there can put ashore over LANDING_DAYS. In the crossing window, once nothing is still on
 * its way to the staging port and what the ships in every port in reach can land over LANDING_DAYS
 * reaches the 3:1, every troop in those ports sails.
 */
function land(v: View, e: number, out: Order[]) {
  const { g, s } = v;
  if (v.landing) return;
  const main = landOf(g, s, g.capital[e], e);
  let beach = -1, need = Infinity, seas = 0;
  for (let t = 0; t < g.regions.length; t++) {
    if (g.regions[t].kind !== 'land' || s.holder[t] !== e || g.homeOwner[t] !== e || !v.rd.looked(t)) continue;
    if (beach >= 0 && main.has(beach) && !main.has(t)) continue;
    let held = true, share = 1, coastal = false, overland = false, nearby = 0;
    v.eachNeighbour(t, (z) => {
      if (g.regions[z].kind === 'land') {
        if (v.friendlyGround(z)) overland = true;
        else nearby += v.enemyTroops[z];
        return;
      }
      if (g.regions[z].kind !== 'sea') return;
      coastal = true;
      if (v.enemies[z] > 0 || v.own(z, TALLY.sailors) <= 0) held = false;
      share = Math.min(share, seaStateIn(g, z, s.day).share);
    });
    // Ground reached over land is for an attack, not a landing.
    if (!coastal || overland || !held) continue;
    const want = Math.max(MIN_SEND, ATTACK_ODDS * (v.enemyTroops[t] + nearby));
    if (want < need || (main.has(t) && !main.has(beach))) { beach = t; need = want; seas = share; }
  }
  if (beach < 0) return;
  const ports = g.regions.filter((r) => r.kind === 'land' && r.ports && s.holder[r.id] === v.owner && !v.busy.has(r.id) && !v.committed.has(r.id) &&
    distanceKm(g, r.id, beach) <= LANDING_KM).map((r) => r.id);
  if (!ports.length) return;
  const ashore = (r: number, share: number) => Math.min(v.own(r, TALLY.troops), v.rd.lift(r, beach) * share * LANDING_DAYS);
  const staging = ports.reduce((a, r) => (v.own(r, TALLY.troops) > v.own(a, TALLY.troops) ? r : a));
  const sources = ports.filter((r) => ashore(r, seas) > 0);
  if (seas >= LANDING_SEASON && !v.incoming.has(staging) && sources.reduce((a, r) => a + ashore(r, seas), 0) >= need) {
    // The ships sail under its own sky: until it holds the air over every sea off the beach, as seen, its wings in reach cover them.
    const off = seaOff(g, beach);
    if (off.some((z) => v.rd.sky(z) < v.P.skyHold)) {
      cover(v, off, out);
      return;
    }
    for (const r of sources) {
      out.push({ owner: v.owner, origin: 'habit', act: { verb: 'take', forms: pick(v.rd, r, 'landing', 1), to: beach } });
      v.committed.add(r);
    }
    v.incoming.set(beach, need);
    return;
  }
  gather(v, staging, Math.max(need, v.rd.lift(staging, beach) * LANDING_SEASON * LANDING_DAYS), out);
  gatherLift(v, staging, out);
}

/** The sea zones a region touches. */
export function seaOff(g: Geography, r: number): number[] {
  const out: number[] = [];
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.links[g.adjLink[k]], z = l.a === r ? l.b : l.a;
    if (g.regions[z].kind === 'sea') out.push(z);
  }
  return out;
}

/**
 * Its wings within reach of the zones cover them, idle ones and those covering empty seas elsewhere,
 * each base onto the zone in reach with the least of its aircraft sent so far: the drag a player makes
 * of each wing onto the strait.
 */
function cover(v: View, zones: readonly number[], out: Order[]) {
  const { g, s, P } = v, o = v.owner, sent = new Map(zones.map((z) => [z, 0])), striking = new Set<number>();
  for (const it of v.rd.intents) {
    if (it.verb !== 'fly' || it.status !== 'flying' || isSalvo(s, it)) continue;
    if (sent.has(it.path[1])) sent.set(it.path[1], sent.get(it.path[1])! + aircraftCarried(g, s, it));
    // Wings covering other seas are called to the beach's; wings striking keep striking.
    if (sent.has(it.path[1]) || it.site >= 0 || g.regions[it.path[1]].kind !== 'sea' || v.enemies[it.path[1]] > 0) striking.add(it.path[0]);
  }
  for (let r = 0; r < g.regions.length; r++) {
    const planes = v.own(r, TALLY.aircraft);
    if (planes * P.planeWeight < MIN_SEND || striking.has(r) || v.busy.has(r) || !canFlyFrom(g, s, o, r)) continue;
    const reach = zones.filter((z) => distanceKm(g, r, z) <= P.airRangeKm);
    if (!reach.length) continue;
    const z = reach.reduce((a, b) => (sent.get(b)! < sent.get(a)! ? b : a));
    out.push({ owner: o, origin: 'habit', act: { verb: 'fly', forms: pick(v.rd, r, 'air'), to: z } });
    sent.set(z, sent.get(z)! + planes);
    v.striking.add(r);
  }
}

/** The land e holds joined to `at` over land: the island or country a landing there fights on. */
function landOf(g: Geography, s: State, at: number, e: number): Set<number> {
  const out = new Set<number>();
  if (at < 0) return out;
  const todo = [at];
  out.add(at);
  while (todo.length) {
    const r = todo.pop()!;
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], n = l.a === r ? l.b : l.a;
      if (l.kind === 'land' && s.holder[n] === e && !out.has(n)) { out.add(n); todo.push(n); }
    }
  }
  return out;
}

/**
 * Reserves march to `at` until the troops there and on the way reach `need`: from the nearest ground
 * facing no enemy, half of each garrison, unless that would take more of the army than GATHER_SHARE.
 */
function gather(v: View, at: number, need: number, out: Order[]) {
  const { g } = v;
  let army = 0;
  for (let r = 0; r < g.regions.length; r++) if (v.friendlyGround(r)) army += v.own(r, TALLY.troops);
  if (need > GATHER_SHARE * army) return;
  let left = need - v.own(at, TALLY.troops) - (v.incoming.get(at) ?? 0);
  const spare = g.regions.filter((q) => q.id !== at && v.friendlyGround(q.id) && !v.busy.has(q.id) && !v.committed.has(q.id) &&
    v.threat(q.id) === 0 && v.own(q.id, TALLY.troops) * RESERVE_SHARE >= MIN_SEND).map((q) => q.id).sort((a, b) => distanceKm(g, a, at) - distanceKm(g, b, at));
  for (const q of spare) {
    if (left <= 0) break;
    // The order's own plan: over land, or by sea from a port where ships wait, as to a beachhead.
    const forms = pick(v.rd, q, 'army', RESERVE_SHARE);
    if ('refusal' in plan(v.w, v.P, v.rd.intents, v.owner, forms, at)) continue;
    out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms, to: at } });
    v.committed.add(q);
    left -= v.own(q, TALLY.troops) * RESERVE_SHARE;
  }
  v.incoming.set(at, (v.incoming.get(at) ?? 0) + need - Math.max(left, 0));
}

/**
 * Fleets that are only lift (troop berths and no warships), idle in its ports beyond a landing's reach
 * with no enemy near, or in seas with no enemy in them, sail to the port where its troops gather, so
 * the next crossing window finds the berths there.
 */
function gatherLift(v: View, port: number, out: Order[]) {
  const { g, s, rd } = v;
  for (let r = 0; r < g.regions.length; r++) {
    const ashore = g.regions[r].kind === 'land';
    if (r === port || v.busy.has(r) || v.committed.has(r) || (ashore ? s.holder[r] !== v.owner || v.threat(r) > 0 || distanceKm(g, r, port) <= LANDING_KM : v.enemies[r] > 0)) continue;
    const forms = pick(rd, r, 'fleet').filter((x) => holds(g, s, x.slot, FORM.lift) > 0 && holds(g, s, x.slot, FORM.warships) === 0);
    if (forms.length) out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms, to: port } });
  }
}

/**
 * Idle wings strike the enemy's bases of the given kinds in reach, the biggest standing first as last
 * seen, as many as the munitions the nation can spare a day allow: what its works make, and what it
 * holds above its reserve spread over a season.
 */
function strikeBases(v: View, e: number, kinds: readonly SiteKind[], out: Order[]) {
  const { g, s, P } = v, o = v.owner;
  let spare = munitionsSpare(v);
  if (spare <= 0) return;
  const struck = new Set<number>();
  for (const it of v.rd.intents) if (it.verb === 'fly' && it.status === 'flying' && it.site >= 0) struck.add(it.site);
  const targets = g.sites.filter((x) => kinds.includes(x.kind) && s.holder[x.region] === e && !struck.has(x.id) && v.rd.workSeen(x.id) > 0)
    .sort((a, b) => b.size * v.rd.siteSeen(b.id) - a.size * v.rd.siteSeen(a.id) || a.id - b.id);
  for (let r = 0; r < g.regions.length && targets.length; r++) {
    const planes = v.own(r, TALLY.aircraft);
    if (planes * P.planeWeight < MIN_SEND || v.striking.has(r) || v.busy.has(r) || !canFlyFrom(g, s, o, r)) continue;
    const use = P.missilesPerSortie * planes * g.quality[o] * v.rd.readiness(r);
    if (use > spare) continue;
    const k = targets.findIndex((t) => kmToPoint(g, r, t.lon, t.lat) <= P.airRangeKm && v.rd.sky(t.region, planes * g.quality[o]) >= 1 / 2);
    if (k < 0) continue;
    out.push({ owner: o, origin: 'habit', act: { verb: 'fly', forms: pick(v.rd, r, 'air'), to: targets[k].region, site: targets[k].id } });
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
  const { g, s, rd } = v, o = v.owner, O = g.owners.length;
  if (!g.goods.armed[o]) return Infinity;
  let decisive = rd.intents.some((it) => it.verb === 'take' && it.status === 'moving');
  for (let e = 0; e < O && !decisive; e++) decisive = s.stance[o * O + e] === STANCE.war && invades(rd, e, o) >= 0;
  const missiles = strikeMissiles(g, s, o), floor = decisive ? 0 : RESERVE.value * missiles.full;
  let spare = g.goods.munitionsMade[o] * g.goods.roundsPerUsd[o * ROUNDS.length + 1] + Math.max(0, missiles.held - floor) / PACE_DAYS;
  for (const it of rd.intents) if (it.verb === 'fly' && it.status === 'flying') spare -= firing(v, it);
  return spare;
}

/** Missiles a live mission fires a day: a wing's per striking aircraft, a salvo's share of its magazine while the magazine lasts. */
function firing(v: View, it: Intent): number {
  const { g, s, P, rd } = v;
  if (!isSalvo(s, it)) return P.missilesPerSortie * aircraftCarried(g, s, it) * g.quality[v.owner] * rd.readiness(it.path[0]);
  return Math.min(salvoRounds(g, s, P.salvoShare, it), it.forms.reduce((a, i) => a + holds(g, s, i, FORM.missiles), 0));
}

/**
 * Its rocket forces fire on the enemy's air bases in reach that it sees standing (and, to make an enemy
 * pay, its naval bases): the biggest first, as many brigades on each as it has runways' worth of size,
 * each brigade from where it stands. A brigade whose base it sees wrecked fires on the next. In the war's
 * first OPENING_DAYS it spends at once what it holds above its reserve, so the war opens with the
 * enemy's runways cratered; after that a salvo is paced with the strikes, out of what it can spare a day.
 */
export function salvos(rd: Reading): Order[] {
  const v = new View(rd), { g, s, P } = v, o = v.owner, O = g.owners.length, f = s.forms, out: Order[] = [];
  const kinds = new Set<SiteKind>();
  for (let e = 0; e < O; e++) {
    if (s.stance[o * O + e] !== STANCE.war || s.commit[o * O + e] !== COMMIT.full) continue;
    const aim = aimAgainst(v.w, o, e);
    if (aim !== 'defend') kinds.add('airbase');
    if (aim === 'punish') kinds.add('navalbase');
  }
  if (!kinds.size) return out;
  const up = (site: number) => v.rd.siteSeen(site) > WRECKED && v.rd.workSeen(site) > 0;
  const on = new Map<number, number>(), firingAt = new Set<number>();
  for (const it of rd.intents) {
    if (it.verb !== 'fly' || it.status !== 'flying' || !isSalvo(s, it)) continue;
    if (it.site >= 0 && up(it.site)) {
      on.set(it.site, (on.get(it.site) ?? 0) + it.forms.length);
      for (const i of it.forms) firingAt.add(i);
    }
  }
  const targets = g.sites.filter((x) => kinds.has(x.kind) && x.size > 0 && s.holder[x.region] >= 0 && s.stance[o * O + s.holder[x.region]] === STANCE.war && up(x.id))
    .sort((a, b) => b.size * v.rd.siteSeen(b.id) - a.size * v.rd.siteSeen(a.id) || a.id - b.id);
  const opening = s.warStart[o] >= 0 && s.day - s.warStart[o] <= OPENING_DAYS;
  const missiles = strikeMissiles(g, s, o);
  let spare = opening ? (g.goods.armed[o] ? missiles.held - RESERVE.value * missiles.full : Infinity) : munitionsSpare(v);
  for (let i = 0; i < MAX_FORMATIONS && targets.length && spare > 0; i++) {
    if (!f.alive[i] || f.owner[i] !== o || !firesSalvos(s, i) || firingAt.has(i) || s.holder[f.region[i]] !== o || v.busy.has(f.region[i])) continue;
    const held = holds(g, s, i, FORM.missiles), r = f.region[i];
    const use = opening ? held : Math.min(held, P.salvoShare * f.kitFull[i * FORM_KINDS + FORM.missiles]);
    if (held < 1 || use > spare) continue;
    const k = targets.findIndex((x) => kmToPoint(g, r, x.lon, x.lat) <= P.airRangeKm);
    if (k < 0) continue;
    const site = targets[k], ref: FormRef = { slot: i, gen: f.gen[i] };
    out.push({ owner: o, origin: 'habit', act: { verb: 'fly', forms: [ref], to: site.region, site: site.id } });
    spare -= use;
    on.set(site.id, (on.get(site.id) ?? 0) + 1);
    if (on.get(site.id)! >= site.size) targets.splice(k, 1);
  }
  return out;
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


