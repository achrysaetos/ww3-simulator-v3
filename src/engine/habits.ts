// How nations carry on by themselves where no player steps in. Habits read only what the nation
// can see, estimate what it cannot count, and return the same orders the player gives. They keep
// the peace: nothing here starts a war. At war, a nation pulls reserves toward threatened ground,
// retakes its own land when the odds are good, sends its fleet against a blockade it can beat, and
// puts its budget on a war footing. It offers or accepts peace on current lines when the war can
// gain it nothing or is going badly. Peace is never made on the player's behalf, but a government
// that has just fallen offers every enemy peace, the player's included: the will outlives its
// governments, not their first acts. At peace, a nation arms a partner that is at war.

import { estimate, sight } from './knowledge';
import { distanceKm } from './laws/shared';
import type { Params } from './rules';
import type { DayReport } from './report';
import { findSafePath, type Intent, type Order } from './orders';
import { FORCE, KIND, SETTING, SETTINGS, STANCE, cell, debtYears, forceCell, type Geography, type State, type World } from './world';

// Every constant below is a guess: judgement about how governments behave, not data.

/** Days between one nation's reviews; nations review on different days. */
const REVIEW_DAYS = 7;
/** Most orders one review may give, so a nation shifts its forces over weeks, not at once. */
const MAX_ORDERS = 8;
/** Share of a reserve garrison sent to a threat; the rest stays home. */
const RESERVE_SHARE = 0.5;
/** Smallest group worth sending, in weighted strength; smaller garrisons stay put. */
const MIN_SEND = 2000;
/** Local odds a nation wants before it attacks to retake its land. */
const RETAKE_ODDS = 2;
/** Share of a nation's whole army it will gather for one counter-attack. */
const GATHER_SHARE = 0.6;
/** Share of each neighbouring garrison that joins a counter-attack. */
const ATTACK_SHARE = 0.8;
/** Odds against it at which a navy still sails to break a blockade. */
const SORTIE_ODDS = 0.7;
/** War budget as a multiple of the peacetime budget. */
const WAR_BUDGET = 2;
/** Share of a base's planes given to a partner at war at each review. */
const AID_SHARE = 0.1;
/** Fewest planes at a base worth sending as a gift. */
const MIN_GIFT = 20;
/** Share of its snapshot air force a nation keeps whatever its partners need. */
const AID_KEEP = 0.7;
/** Share of its home people under enemy rule at which a nation sues for peace. */
const SUE_LOST = 0.25;
/** National mood below which a nation sues for peace. */
const SUE_MOOD = 0.35;

export function decide(w: World, intents: readonly Intent[], report: DayReport, P: Params, player: number): Order[] {
  const g = w.geo, s = w.state, O = g.owners.length;
  const orders: Order[] = [];
  for (const ev of report.politics) if (ev.kind === 'lost' || ev.kind === 'toppled') newGovernment(w, ev.owner, player, orders);
  for (let o = 0; o < O; o++) {
    if ((s.day + o) % REVIEW_DAYS !== 0) continue;
    if (o !== player) orders.push(...sanctions(w, o));
    if (!atWarWithAnyone(s, O, o)) {
      if (o !== player) orders.push(...aid(w, o, intents).slice(0, MAX_ORDERS));
      continue;
    }
    const view = new View(w, o, intents, P);
    // A counter-attack goes out whole, so it does not count against the review's other orders.
    const attacks: Order[] = [];
    retake(view, attacks);
    const mine: Order[] = [];
    if (o !== player) warBudget(w, o, P, mine);
    defend(view, mine);
    breakBlockade(view, report, mine);
    airSupport(view, intents, mine);
    if (o !== player) peace(w, o, intents, mine);
    orders.push(...attacks, ...mine.slice(0, MAX_ORDERS));
  }
  return orders;
}

/** One nation's picture of the war at one review: what it sees and how strong each side looks. */
class View {
  readonly g: Geography;
  readonly s: State;
  readonly seen: Uint8Array;
  /** Per region: own and allied strength (exact), and enemy strength (estimated, 0 where unseen). */
  readonly friends: Float64Array;
  readonly enemies: Float64Array;
  /** Troops alone, own and allied (exact) and enemy (estimated): what takes and holds ground. */
  readonly friendTroops: Float64Array;
  readonly enemyTroops: Float64Array;
  /** Regions whose forces a player's order is using; habits leave them alone. */
  readonly busy = new Set<number>();
  /** Regions whose troops this review's counter-attack has already called on. */
  readonly committed = new Set<number>();
  /** Strength already on its way to each region under a habit order. */
  readonly incoming = new Map<number, number>();

  constructor(w: World, readonly owner: number, intents: readonly Intent[], readonly P: Params) {
    this.g = w.geo;
    this.s = w.state;
    const R = this.g.regions.length, O = this.g.owners.length;
    this.seen = sight(w, owner);
    this.friends = new Float64Array(R);
    this.enemies = new Float64Array(R);
    this.friendTroops = new Float64Array(R);
    this.enemyTroops = new Float64Array(R);
    for (let r = 0; r < R; r++) {
      for (let b = 0; b < O; b++) {
        const raw = this.raw(r, b);
        if (raw <= 0) continue;
        if (b === owner || this.s.stance[owner * O + b] === STANCE.ally) {
          this.friends[r] += raw;
          this.friendTroops[r] += this.s.amount[forceCell(this.g, r, b, FORCE.troops)];
        } else if (this.s.stance[owner * O + b] === STANCE.war && this.seen[r]) {
          this.enemies[r] += estimate(raw, this.seen[r]);
          this.enemyTroops[r] += estimate(this.s.amount[forceCell(this.g, r, b, FORCE.troops)], this.seen[r]);
        }
      }
    }
    for (const it of intents) {
      if (it.owner !== owner || it.status !== 'moving') continue;
      if (it.origin === 'will') {
        this.busy.add(it.path[0]);
        this.busy.add(it.path[it.path.length - 1]);
        this.busy.add(it.path[it.at]);
      } else if (it.at < it.path.length - 1) {
        const to = it.path[it.path.length - 1];
        this.incoming.set(to, (this.incoming.get(to) ?? 0) + it.carry[0] + this.P.shipWeight * it.carry[1] + this.P.planeWeight * it.carry[2]);
      }
    }
  }

  /** Weighted force count with no quality or readiness: what a watcher can count. */
  raw(r: number, o: number): number {
    const c = forceCell(this.g, r, o, FORCE.troops);
    const a = this.s.amount;
    return a[c] + this.P.shipWeight * a[c + 1] + this.P.planeWeight * a[c + 2];
  }

  own(r: number, f: number): number {
    return this.s.amount[forceCell(this.g, r, this.owner, f as 0 | 1 | 2)];
  }

  friendlyGround(r: number): boolean {
    const h = this.s.holder[r], O = this.g.owners.length;
    return this.g.regions[r].kind === 'land' && h >= 0 && (h === this.owner || this.s.stance[this.owner * O + h] === STANCE.ally);
  }

  /** Enemy planes (estimated) that would meet a strike on this region: there, and half of those next to it. */
  airDefence(r: number): number {
    const O = this.g.owners.length;
    const planes = (x: number) => {
      let p = 0;
      for (let b = 0; b < O; b++) if (this.s.stance[this.owner * O + b] === STANCE.war && this.seen[x]) p += estimate(this.s.amount[forceCell(this.g, x, b, FORCE.planes)], this.seen[x]);
      return p;
    };
    let d = planes(r);
    this.eachNeighbour(r, (n) => { d += 0.5 * planes(n); });
    return d;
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

function warBudget(w: World, o: number, P: Params, out: Order[]) {
  const base = (w.geo.owners[o].facts.militaryUsd?.value ?? 0) / 365;
  const now = w.state.setting[o * SETTINGS + SETTING.militaryBudget];
  // Once lenders balk the nation pays only for its peacetime forces, until its debt is well down.
  const debt = debtYears(w.geo, w.state, o);
  const raised = now > base * 1.01;
  const want = debt > P.debtTolerance || (!raised && debt > P.debtTolerance / 2) ? base : base * WAR_BUDGET;
  if (base > 0 && Math.abs(now - want) > 0.01 * want) {
    out.push({ owner: o, origin: 'habit', act: { verb: 'change', setting: SETTING.militaryBudget, value: want } });
  }
}

/**
 * Own land an enemy holds is retaken from every friendly neighbour at once, when together they
 * clearly outnumber the enemy there.
 */
function retake(v: View, out: Order[]) {
  for (const r of occupiedHome(v)) {
    if (v.incoming.has(r)) continue;
    const from: number[] = [];
    let str = 0;
    v.eachNeighbour(r, (n) => {
      if (v.busy.has(n) || !v.friendlyGround(n) || v.own(n, FORCE.troops) <= 0) return;
      from.push(n);
      str += v.own(n, FORCE.troops) * ATTACK_SHARE;
    });
    if (!from.length || str < RETAKE_ODDS * Math.max(v.enemies[r], 1)) continue;
    for (const n of from) {
      out.push({ owner: v.owner, origin: 'habit', act: { verb: 'take', from: n, to: r, share: ATTACK_SHARE, arm: 'army' } });
      v.committed.add(n);
    }
    v.incoming.set(r, str);
  }
}

/** Own home land held by an enemy. */
function occupiedHome(v: View): number[] {
  const out: number[] = [];
  for (let r = 0; r < v.g.regions.length; r++) if (v.g.homeOwner[r] === v.owner && v.s.holder[r] !== v.owner && v.g.regions[r].kind === 'land') out.push(r);
  return out;
}

/**
 * Friendly ground under threat gets troops from the nearest garrisons with troops to spare that can
 * march there: up to half of each, and never so many that the garrison falls below its own threat.
 * Ground next to occupied home land also gathers enough for a counter-attack, if the nation could
 * ever gather that many; otherwise it only holds. Sending troops overseas is left to the player.
 */
function defend(v: View, out: Order[]) {
  const { g } = v;
  const threatened: { r: number; deficit: number }[] = [];
  const spare = new Map<number, number>();
  let army = 0;
  for (let r = 0; r < g.regions.length; r++) if (v.friendlyGround(r)) army += v.own(r, FORCE.troops);
  const staging = new Map<number, number>();
  for (const occ of occupiedHome(v)) {
    const needed = (RETAKE_ODDS * v.enemies[occ]) / ATTACK_SHARE;
    if (needed > GATHER_SHARE * army) continue;
    const sides: number[] = [];
    v.eachNeighbour(occ, (n) => { if (v.friendlyGround(n)) sides.push(n); });
    for (const n of sides) staging.set(n, (staging.get(n) ?? 0) + needed / sides.length);
  }
  for (let r = 0; r < g.regions.length; r++) {
    if (!v.friendlyGround(r)) continue;
    const need = Math.max(v.threat(r), staging.get(r) ?? 0);
    const deficit = need - v.friendTroops[r] - (v.incoming.get(r) ?? 0);
    if (deficit > 0) threatened.push({ r, deficit });
    else if (!v.busy.has(r) && !v.committed.has(r)) {
      const free = Math.min(v.own(r, FORCE.troops) * RESERVE_SHARE, v.friendTroops[r] - need);
      if (free >= MIN_SEND) spare.set(r, free);
    }
  }
  threatened.sort((a, b) => b.deficit - a.deficit);
  for (const { r, deficit } of threatened) {
    let left = deficit;
    const near = [...spare.keys()].sort((a, b) => distanceKm(g, a, r) - distanceKm(g, b, r));
    for (const q of near) {
      if (left <= 0) break;
      if (!findSafePath(g, v.s, v.owner, q, r, 'army')) continue;
      const send = spare.get(q)!;
      out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', from: q, to: r, share: send / v.own(q, FORCE.troops), arm: 'army' } });
      spare.delete(q);
      left -= send;
    }
  }
}

/** If a lane to its own ports is closed by an enemy navy it can match, the nation's fleets sail there. */
function breakBlockade(v: View, report: DayReport, out: Order[]) {
  const { g, s } = v;
  let worst = -1, worstEnemy = 0;
  for (const lane of g.lanes) {
    if (s.holder[lane.to] !== v.owner || report.laneOpen[lane.id] > 0.8) continue;
    for (const z of lane.via) {
      if (v.enemies[z] > worstEnemy && !v.incoming.has(z)) { worstEnemy = v.enemies[z]; worst = z; }
    }
  }
  if (worst < 0) return;
  const fleets = g.regions.filter((r) => v.own(r.id, FORCE.ships) > 0 && !v.busy.has(r.id) && v.enemies[r.id] === 0).map((r) => r.id);
  const total = fleets.reduce((a, r) => a + v.own(r, FORCE.ships), 0);
  if (total * RESERVE_SHARE * v.P.shipWeight < SORTIE_ODDS * worstEnemy) return;
  for (const r of fleets) out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', from: r, to: worst, share: RESERVE_SHARE, arm: 'fleet' } });
}

/**
 * Idle air wings strike the biggest enemy force they can see within range that stands on friendly
 * ground or in the seas next to it, such as invaders or a blockading fleet.
 */
function airSupport(v: View, intents: readonly Intent[], out: Order[]) {
  const { g, s } = v;
  const striking = new Set(intents.filter((i) => i.owner === v.owner && i.status === 'striking').map((i) => i.path[0]));
  // Its own attacks, where its troops are fighting for the ground, get the same cover as its own land.
  const attacking = new Set(intents.filter((i) => i.owner === v.owner && i.verb === 'take' && i.status === 'moving').map((i) => i.path[i.at]));
  // So do the enemy air bases striking its ground or its allies'.
  const O = g.owners.length;
  const bombing = new Set(intents.filter((i) => i.status === 'striking' && s.stance[v.owner * O + i.owner] === STANCE.war && v.friendlyGround(i.path[1])).map((i) => i.path[0]));
  const targets: number[] = [];
  for (let r = 0; r < g.regions.length; r++) {
    if (v.enemies[r] <= 0) continue;
    let near = v.friendlyGround(r) || attacking.has(r) || bombing.has(r);
    if (!near && g.regions[r].kind === 'sea') v.eachNeighbour(r, (n) => { if (v.friendlyGround(n)) near = true; });
    if (near) targets.push(r);
  }
  if (!targets.length) return;
  for (let r = 0; r < g.regions.length; r++) {
    const planes = v.own(r, FORCE.planes);
    if (planes * v.P.planeWeight < MIN_SEND || striking.has(r) || v.busy.has(r) || s.holder[r] !== v.owner) continue;
    // A wing does not fly into air defences stronger than itself.
    let best = -1;
    for (const t of targets) {
      if (distanceKm(v.g, r, t) > v.P.airRangeKm || v.airDefence(t) >= planes) continue;
      if (best < 0 || v.enemies[t] > v.enemies[best]) best = t;
    }
    if (best >= 0) out.push({ owner: v.owner, origin: 'habit', act: { verb: 'strike', from: r, to: best } });
  }
}

/**
 * A new government offers every enemy peace on current lines. An AI nation's offer also accepts one
 * already standing; the player's nation only offers, so the player still decides whether to accept.
 */
function newGovernment(w: World, o: number, player: number, out: Order[]) {
  const s = w.state, O = w.geo.owners.length;
  for (let b = 0; b < O; b++) {
    if (s.stance[o * O + b] !== STANCE.war || s.offers[o * O + b] || (o === player && s.offers[b * O + o])) continue;
    out.push({ owner: o, origin: 'habit', act: { verb: 'peace', with: b } });
  }
}

/**
 * Peace on current lines, offered or accepted (the same act): when the nation holds none of the
 * enemy's land and has lost none of its own, and neither side is on the way to or striking the
 * other, the war can gain it nothing; when it has lost a quarter of its people to enemy rule or its
 * people have turned against the war, it sues.
 */
function peace(w: World, o: number, intents: readonly Intent[], out: Order[]) {
  const g = w.geo, s = w.state, O = g.owners.length;
  let home = 0, lost = 0, mood = 0;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.homeOwner[r] !== o) continue;
    const people = s.amount[cell(r, KIND.people)];
    home += people;
    if (s.holder[r] !== o) lost += people;
    else mood += s.amount[cell(r, KIND.mood)];
  }
  const held = home - lost;
  const suing = home > 0 && (lost / home > SUE_LOST || (held > 0 && mood / held < SUE_MOOD));
  for (let b = 0; b < O; b++) {
    if (s.stance[o * O + b] !== STANCE.war || s.offers[o * O + b]) continue;
    // The war is over in all but name when neither side holds the other's land, no enemy stands on
    // ground of this nation or its allies or in the seas off it, and no attack between them is under way.
    let quiet = lost === 0 && !intents.some((it) => attacking(w, it, o, b) || attacking(w, it, b, o));
    for (let r = 0; r < g.regions.length && quiet; r++) {
      const h = s.holder[r], home = g.homeOwner[r];
      if (home === b && h === o) quiet = false;
      else if (side(s, O, o, home) && (h !== home || forceTotal(g, s, r, b) > 0)) quiet = false;
      else if (g.regions[r].kind === 'sea' && forceTotal(g, s, r, b) > 0 && offCoast(g, s, r, o)) quiet = false;
    }
    if (suing || quiet) out.push({ owner: o, origin: 'habit', act: { verb: 'peace', with: b } });
  }
}

/**
 * A partner at war gets a share of the planes at the giver's nearest base, flown to the partner's
 * home airfield with the most planes and no enemy on it: one gift in the air at a time, and never
 * below the share of its own air force the giver keeps.
 */
function aid(w: World, o: number, intents: readonly Intent[]): Order[] {
  const g = w.geo, s = w.state, O = g.owners.length, R = g.regions.length;
  const out: Order[] = [];
  const planes = (r: number, x: number) => s.amount[forceCell(g, r, x, FORCE.planes)];
  let own = 0;
  for (let r = 0; r < R; r++) own += planes(r, o);
  if (own < AID_KEEP * g.planes0[o]) return out;
  for (let b = 0; b < O; b++) {
    if (!g.partners[o * O + b] || !atWarWithAnyone(s, O, b)) continue;
    if (intents.some((it) => it.owner === o && it.verb === 'give' && it.recipient === b && it.status === 'moving')) continue;
    let field = -1;
    for (let r = 0; r < R; r++) {
      if (s.holder[r] !== b || g.homeOwner[r] !== b) continue;
      let hostile = false;
      for (let e = 0; e < O && !hostile; e++) hostile = s.stance[b * O + e] === STANCE.war && forceTotal(g, s, r, e) > 0;
      if (!hostile && (field < 0 || planes(r, b) > planes(field, b))) field = r;
    }
    if (field < 0) continue;
    let base = -1;
    for (let r = 0; r < R; r++) {
      if (planes(r, o) >= MIN_GIFT && (base < 0 || distanceKm(g, r, field) < distanceKm(g, base, field))) base = r;
    }
    if (base >= 0) out.push({ owner: o, origin: 'habit', act: { verb: 'give', from: base, to: field, share: AID_SHARE, arm: 'air' } });
  }
  return out;
}

/**
 * A nation stops trading with whoever started a war on one of its partners, and so do its allies.
 * It trades again once that war is over.
 */
function sanctions(w: World, o: number): Order[] {
  const s = w.state, g = w.geo, O = g.owners.length;
  const partnerAttacked = (x: number, e: number) => {
    for (let p = 0; p < O; p++) if (p !== e && g.partners[x * O + p] === 1 && s.stance[p * O + e] === STANCE.war && s.started[e * O + p]) return true;
    return false;
  };
  const out: Order[] = [];
  for (let e = 0; e < O; e++) {
    if (e === o || s.stance[o * O + e] === STANCE.war) continue;
    let reason = partnerAttacked(o, e);
    for (let a = 0; a < O && !reason; a++) reason = a !== o && a !== e && s.stance[o * O + a] === STANCE.ally && partnerAttacked(a, e);
    if (reason !== (s.embargo[o * O + e] === 1)) out.push({ owner: o, origin: 'habit', act: { verb: 'trade', with: e, open: !reason } });
  }
  return out;
}

/** Whether a nation is this one or its ally. */
function side(s: State, O: number, o: number, x: number): boolean {
  return x >= 0 && (x === o || s.stance[o * O + x] === STANCE.ally);
}

/** Whether a sea zone touches land held by this nation or its allies. */
function offCoast(g: Geography, s: State, sea: number, o: number): boolean {
  for (let k = g.adjStart[sea]; k < g.adjStart[sea + 1]; k++) {
    const l = g.links[g.adjLink[k]], n = l.a === sea ? l.b : l.a;
    if (g.regions[n].kind === 'land' && side(s, g.owners.length, o, s.holder[n])) return true;
  }
  return false;
}

/** Whether a live intent of one nation is an attack on another's side: a take, a strike, or a fleet bound for its seas. */
function attacking(w: World, it: Intent, by: number, on: number): boolean {
  const { geo: g, state: s } = w;
  if (it.owner !== by || (it.status !== 'moving' && it.status !== 'striking') || it.verb === 'give') return false;
  const to = it.path[it.path.length - 1];
  if (it.verb === 'move') return g.regions[to].kind === 'sea' && offCoast(g, s, to, on);
  return side(s, g.owners.length, on, s.holder[to]);
}

function forceTotal(g: Geography, s: State, r: number, o: number): number {
  const c = forceCell(g, r, o, FORCE.troops);
  return s.amount[c] + s.amount[c + 1] + s.amount[c + 2];
}

function atWarWithAnyone(s: State, O: number, o: number): boolean {
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) return true;
  return false;
}
