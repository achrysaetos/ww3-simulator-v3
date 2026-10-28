// How nations carry on by themselves where no player steps in. Habits decide from what the nation
// has seen (will/read.ts): foreign forces as last seen and rounded, raids as the struck side saw
// them, never another nation's orders. They return the same orders the player gives. They keep the
// peace: nothing here starts a war. At war, a nation pulls reserves toward threatened ground,
// retakes its own land when the odds are good, sends its fleet against a blockade it can beat, and
// puts its budget on a war footing. An AI nation fighting in full also
// campaigns for what it fights for (campaigns): land its constitution claims by blockade, attacks at
// the odds and landings in the crossing window; a war it started by paced strikes on bases. It offers
// or accepts peace on current lines when the war can gain it nothing, is going badly, or has gone
// nowhere for longer than its patience (stalemate). Peace is never made on the player's
// behalf, but a government that has just fallen offers every enemy peace, the player's included:
// the will outlives its governments, not their first acts. At peace, a nation arms a partner that
// is at war.
//
// Entering someone else's war starts none, so habits may do it, and every AI nation decides it by
// the same rule (enterWars). Treaty allies are already in: an attack on a nation is war with its
// allies at once (orders.declareWar). Beyond that, a nation weighs what it has at stake in the war:
// troops ashore on an ally's or partner's land, wings bombing it, a blockade that has lasted and
// starves it, its own forces under attack, its public's backing and whether its forces can reach.
// A short blockade alone brings arms, not war. It commits in full once its own land is struck or
// invaded. A nation in a limited war strikes from where it may fly and sends its
// fleets to break a blockade of its side's lanes, nothing more.

import { TALLY, pickForms, type Tally, type TallyKind } from './formations';
import { seaStateIn } from './season';
import { AIM, LANDING_KM, LANDING_SEASON, claims, type AimVerb } from './aims';
import { kmToPoint, restOf } from './sites';
import { seedOf } from './beliefs';
import { counterMeasures } from './statecraft';
import { distanceKm, fightingWeight, linkBetween } from './laws/shared';
import type { Params } from './rules';
import type { DayReport } from './report';
import { hopCapacity, type Arm, type Intent, type Order } from './orders';
import { plan } from './plans';
import { RESERVE } from './goods';
import { RAID_DAYS, read, type Raid, type Reading } from './will/read';
import { STREAM, noise } from './noise';
import { COMMIT, FORCE, GOOD, GOODS, KIND, SETTING, SETTINGS, STANCE, cell, commitment, debtYears, seatHolder, type Commit, type Geography, type State, type World, peopleIn } from './world';

/** What a habit order sends: the formations making up `share` of an arm's forces at a place that are not already on the way. */
const pick = (rd: Reading, r: number, arm: Arm, share = 1) => pickForms(rd.w, rd.intents, rd.o, r, arm, share);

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
/** Share of its people backing the war below which a nation sues for peace. */
const SUE_WAR = 0.35;
/**
 * Share of the forces it has in the region that a nation fighting far from home (one with no people
 * on the map, whose public the engine does not model) can lose before it makes peace or refuses to
 * enter another war. Support for distant wars falls as casualties mount (Mueller, 1973); the level is a guess.
 */
const SUE_FORCES = 0.4;
/** Share of its people backing a war at or above which a nation lets an ally fight from its bases. */
const CONSENT_WAR = 0.45;
/**
 * How close the enemy must fight to a nation's land for it to let an ally fight from its bases: about
 * the distance from Taiwan to Okinawa. Japan's 2015 security laws allow it to fight beside the US when
 * an attack on it threatens Japan's survival; how near that is, is a guess.
 */
const THREAT_KM = 500;
/** The stake, in the entry rule's one measure, worth a limited war (air strikes, and fleets to break a blockade) and a full one. A scale, not data. */
const LIMITED_STAKE = 1;
const FULL_STAKE = 2;
/** How much more an ally's harm weighs than a partner's: a treaty pledges defence, the Taiwan Relations Act arms and "grave concern". A guess. */
const ALLY_WEIGHT = 1.5;
/** Share of the weight left when the nation fought for started its war with the enemy: treaties are defensive. A guess. */
const STARTED_WEIGHT = 0.5;
/** Stake of the enemy's troops ashore on a partner's land, or land it holds: published wargames assume the US fights an invasion of Taiwan. */
const INVADED_STAKE = FULL_STAKE;
/**
 * Stake of each enemy air wing bombing a partner's land, its plants and ports among it but not its
 * airfields: five make a campaign worth strikes, as China's opening strikes in published wargames come
 * from dozens of bases. A guess.
 */
const WING_STAKE = 0.2;
/** Most that bombing from the air can add: an air campaign alone is answered from the air. A guess. */
const BOMBING_STAKE = LIMITED_STAKE;
/**
 * Stake of each month an enemy fleet shuts most of a partner's sea lanes, plus a share of what its
 * people go without in food and in energy: a short blockade brings arms, not war (the Taiwan Relations
 * Act), and a long starvation blockade brings escorts and then war. Berlin 1948 was answered by an
 * airlift; the weights are guesses.
 */
const BLOCKADE_MONTH = 0.03;
const HUNGER_MONTH = 0.2;
const DARK_MONTH = 0.05;
/** Stake of its own forces attacked where they stand. */
const ENDANGERED_STAKE = FULL_STAKE;
/** Stake of an ally fighting in full from bases on its land with the enemy near its shores: worth letting it fight from them. */
const HOST_STAKE = LIMITED_STAKE;
/**
 * Days without land changing hands after which a nation the war gains nothing offers or accepts peace
 * on current lines. In Korea the sides opened talks in July 1951, weeks after the front settled; a
 * season is a guess.
 */
const IDLE_PATIENCE = 120;
/** The same for a nation holding enemy land, starving the enemy by blockade, or with land to win back: Korea's talks ran two more years. A guess. */
const HOLD_PATIENCE = 360;
/** Share of a nation's sea lanes an enemy fleet must close for its blockade to count. A guess. */
const BLOCKADE_SHUT = 0.5;
/** Share of food and energy (added) a blockaded people must go without for the blockade to bite. A guess. */
const SIEGE_BITES = 0.1;
/** Local odds a nation wants before it attacks enemy land: the 3:1 rule of thumb for an attack on a prepared defence. */
const ATTACK_ODDS = 3;
/** Days a column may take to cross into the ground it attacks: a column slower than that is no attack. A guess. */
const ATTACK_DAYS = 30;
/** Odds of its fleet against the enemy's navy, as last seen, at which a nation blockades. A guess. */
const BLOCKADE_ODDS = 2;
/** Days over which a nation spreads the munitions it holds above its reserve on a strike campaign. A guess. */
const PACE_DAYS = 90;
/**
 * How much more a strike is worth against a force closing its side's food and energy lanes than
 * against a force of the same size elsewhere, for a force closing all of them. A siege is broken at
 * sea (Malta's convoys 1942, the Berlin airlift 1948); a guess.
 */
const LIFELINE_WEIGHT = 10;
/** The goods a blockade starves a nation of. */
const LIFELINE_GOODS = [GOOD.food, GOOD.crude, GOOD.fuel, GOOD.gas, GOOD.coal] as const;

export function decide(w: World, t: Tally, intents: readonly Intent[], report: DayReport, P: Params, player: number): Order[] {
  const g = w.geo, s = w.state, O = g.owners.length;
  const orders: Order[] = [];
  for (const ev of report.politics) if (ev.kind === 'lost' || ev.kind === 'toppled' || ev.kind === 'coup') newGovernment(w, ev.owner, player, orders);
  for (let o = 0; o < O; o++) {
    if ((s.day + o) % REVIEW_DAYS !== 0) continue;
    // A government brought down by the crisis it is still in seeks peace: it enters no war, raises no
    // war budget, attacks and strikes nothing, and only holds its ground while it sues. For the
    // player's nation this stops only the habits; every order the player gives still goes out.
    const suing = s.fellDay[o] >= 0;
    const rd = read(w, t, o, report, intents, P);
    if (o !== player) orders.push(...declareAim(rd), ...(suing ? [] : startWar(rd)));
    if (o !== player) orders.push(...sanctions(w, o), ...counterMeasures(w, o), ...(suing ? [] : enterWars(rd)), ...plan(w, o, report, P));
    if (!atWarWithAnyone(s, O, o)) {
      if (o !== player) orders.push(...aid(rd).slice(0, MAX_ORDERS));
      continue;
    }
    const view = new View(rd);
    const full = commitment(s, O, o) === COMMIT.full;
    // A counter-attack goes out whole, so it does not count against the review's other orders.
    const attacks: Order[] = [];
    if (full && !suing) retake(view, attacks);
    const mine: Order[] = [];
    if (full) {
      if (o !== player && !suing) warBudget(w, o, P, mine);
      defend(view, mine);
    }
    if (!suing) {
      // Even a limited war sends escorts: fleets sail to break a blockade on its side's lanes.
      breakBlockade(view, mine);
      airSupport(view, mine, full);
      if (o !== player) campaigns(view, mine);
    }
    // Offers of peace are words, not movements: a busy review never crowds them out.
    const talks: Order[] = [];
    if (o !== player) peace(rd, talks, suing);
    orders.push(...attacks, ...talks, ...mine.slice(0, MAX_ORDERS));
  }
  return orders;
}

/** One nation's picture of the war at one review: what it sees and how strong each side looks. */
class View {
  readonly g: Geography;
  readonly s: State;
  readonly w: World;
  readonly owner: number;
  readonly P: Params;
  /** Per region: own and allied strength (exact), and enemy strength as the nation last saw it. */
  readonly friends: Float64Array;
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
  /** Per owner: 1 for this nation, its allies, and nations at peace with it fighting one of its enemies. */
  readonly cause: Uint8Array;
  /** Bases its wings are striking from. */
  readonly striking = new Set<number>();
  /** Whether its troops are already on their way to take ground, and whether its fleets are already at sea under orders. */
  landing = false;
  sailing = false;

  /**
   * Per sea zone: the share of its side's normal food and energy imports, at 2024 prices, carried by
   * lanes through it that enemies it has seen there are closing.
   */
  readonly lifeline: Float64Array;

  constructor(readonly rd: Reading) {
    const owner = rd.o;
    this.w = rd.w;
    this.owner = owner;
    this.P = rd.P;
    this.g = rd.w.geo;
    this.s = rd.w.state;
    const R = this.g.regions.length, O = this.g.owners.length;
    this.friends = new Float64Array(R);
    this.enemies = new Float64Array(R);
    this.friendTroops = new Float64Array(R);
    this.enemyTroops = new Float64Array(R);
    this.cause = new Uint8Array(O);
    for (let b = 0; b < O; b++) {
      const st = this.s.stance[owner * O + b];
      if (b === owner || st === STANCE.ally) this.cause[b] = 1;
      else if (st === STANCE.peace) for (let e = 0; e < O && !this.cause[b]; e++) this.cause[b] = this.s.stance[owner * O + e] === STANCE.war && this.s.stance[b * O + e] === STANCE.war ? 1 : 0;
    }
    for (let r = 0; r < R; r++) {
      for (let b = 0; b < O; b++) {
        const st = this.s.stance[owner * O + b];
        if (b === owner || st === STANCE.ally) {
          const raw = this.raw(r, b);
          if (raw <= 0) continue;
          this.friends[r] += raw;
          this.friendTroops[r] += rd.forces(b, r, TALLY.troops);
        } else if (st === STANCE.war) {
          const troops = rd.forces(b, r, TALLY.troops);
          this.enemies[r] += fightingWeight(this.g, this.P, r, troops, rd.forces(b, r, TALLY.sailors), rd.forces(b, r, TALLY.airmen));
          this.enemyTroops[r] += troops;
        }
      }
    }
    this.lifeline = new Float64Array(R);
    const gd = this.g.goods;
    let whole = 0;
    for (const lane of this.g.lanes) {
      const o = this.s.holder[lane.to];
      if (lane.purpose !== 'import' || o < 0 || this.cause[o] !== 1 || this.g.owners[o].depth !== 'deep') continue;
      let worth = 0;
      for (const k of LIFELINE_GOODS) worth += gd.laneShare[lane.id * GOODS + k] * gd.lane0[o * GOODS + k] * gd.price0[k];
      whole += worth;
      const shut = worth * (1 - rd.report.laneOpen[lane.id]);
      if (shut > 0) for (const z of lane.via) if (this.enemies[z] > 0) this.lifeline[z] += shut;
    }
    if (whole > 0) for (let r = 0; r < R; r++) this.lifeline[r] /= whole;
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

  /** Fighting weight of its own or an ally's forces, with no quality or readiness: what a watcher can count. */
  raw(r: number, o: number): number {
    const rd = this.rd;
    return fightingWeight(this.g, this.P, r, rd.forces(o, r, TALLY.troops), rd.forces(o, r, TALLY.sailors), rd.forces(o, r, TALLY.airmen));
  }

  own(r: number, k: TallyKind): number {
    return this.rd.own(r, k);
  }

  friendlyGround(r: number): boolean {
    const h = this.s.holder[r], O = this.g.owners.length;
    return this.g.regions[r].kind === 'land' && h >= 0 && (h === this.owner || this.s.stance[this.owner * O + h] === STANCE.ally);
  }

  /** Land held by a nation on its side: friendly ground, or a nation fighting the same enemy. */
  coverGround(r: number): boolean {
    const h = this.s.holder[r];
    return this.g.regions[r].kind === 'land' && h >= 0 && this.cause[h] === 1;
  }

  /**
   * Where its air wings may fly from: its own land, the sea (a carrier, or Guam's wing), and an ally's
   * land once that ally is at war with one of its enemies too. An ally at peace has not let its bases
   * be used: the US flies combat missions from Japan only after consultation (1960 exchange of notes).
   */
  canFlyFrom(r: number): boolean {
    const h = this.s.holder[r], O = this.g.owners.length;
    if (this.g.regions[r].kind === 'sea' || h === this.owner) return true;
    if (h < 0 || this.s.stance[this.owner * O + h] !== STANCE.ally) return false;
    for (let e = 0; e < O; e++) if (this.s.stance[this.owner * O + e] === STANCE.war && this.s.stance[h * O + e] === STANCE.war) return true;
    return false;
  }

  /** Enemy planes, as last seen, that would meet a strike on this region: there, and half of those next to it. */
  airDefence(r: number): number {
    const O = this.g.owners.length;
    const planes = (x: number) => {
      let p = 0;
      for (let b = 0; b < O; b++) if (this.s.stance[this.owner * O + b] === STANCE.war) p += this.rd.forces(b, x, TALLY.airmen);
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
      if (v.busy.has(n) || !v.friendlyGround(n) || v.own(n, TALLY.troops) <= 0) return;
      from.push(n);
      str += v.own(n, TALLY.troops) * ATTACK_SHARE;
    });
    if (!from.length || str < RETAKE_ODDS * Math.max(v.enemies[r], 1)) continue;
    for (const n of from) {
      out.push({ owner: v.owner, origin: 'habit', act: { verb: 'take', forms: pick(v.rd, n, 'army', ATTACK_SHARE), to: r } });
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
  for (let r = 0; r < g.regions.length; r++) if (v.friendlyGround(r)) army += v.own(r, TALLY.troops);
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
      const free = Math.min(v.own(r, TALLY.troops) * RESERVE_SHARE, v.friendTroops[r] - need);
      if (free >= MIN_SEND) spare.set(r, free);
    }
  }
  threatened.sort((a, b) => b.deficit - a.deficit);
  for (const { r, deficit } of threatened) {
    let left = deficit;
    const near = [...spare.keys()].sort((a, b) => distanceKm(g, a, r) - distanceKm(g, b, r));
    for (const q of near) {
      if (left <= 0) break;
      if (!v.rd.safePath(q, r, 'army')) continue;
      const send = spare.get(q)!;
      out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms: pick(v.rd, q, 'army', send / v.own(q, TALLY.troops)), to: r } });
      spare.delete(q);
      left -= send;
    }
  }
}

/**
 * If a lane to its own, an ally's or a partner's ports is closed by an enemy navy, the nation's fleets
 * sail at the strongest part of it they can match: escorts, which even a limited war sends for a
 * partner it fights for.
 */
function breakBlockade(v: View, out: Order[]) {
  const { g, s } = v, O = g.owners.length, report = v.rd.report;
  const fleets = g.regions.filter((r) => v.own(r.id, TALLY.sailors) > 0 && !v.busy.has(r.id) && v.enemies[r.id] === 0).map((r) => r.id);
  const total = fleets.reduce((a, r) => a + v.own(r, TALLY.sailors), 0);
  // The fleet it can match that closes the most of its food and energy, or failing that the largest it can match.
  let worst = -1;
  for (const lane of g.lanes) {
    const h = s.holder[lane.to];
    if (h < 0 || !(side(s, O, v.owner, h) || (g.partners[v.owner * O + h] && v.cause[h])) || report.laneOpen[lane.id] > 0.8) continue;
    for (const z of lane.via) {
      if (v.enemies[z] <= 0 || v.incoming.has(z) || total * RESERVE_SHARE * v.P.shipWeight < SORTIE_ODDS * v.enemies[z]) continue;
      if (worst < 0 || v.lifeline[z] > v.lifeline[worst] || (v.lifeline[z] === v.lifeline[worst] && v.enemies[z] > v.enemies[worst])) worst = z;
    }
  }
  if (worst < 0) return;
  for (const r of fleets) out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms: pick(v.rd, r, 'fleet', RESERVE_SHARE), to: worst } });
}

/**
 * Idle air wings strike the biggest enemy force they can see within range that stands on friendly
 * ground or in the seas next to it, such as invaders or a blockading fleet, or on or off the land of
 * a nation fighting the same enemy. A fleet closing their side's food and energy lanes counts for more
 * by the share of them it closes. They never strike land held by a nation at peace with theirs.
 */
function airSupport(v: View, out: Order[], full: boolean) {
  const { g, s } = v, rd = v.rd;
  const striking = new Set(rd.intents.filter((i) => i.status === 'striking').map((i) => i.path[0]));
  // Its own attacks, where its troops are fighting for the ground, get the same cover as its own land.
  const attacking = new Set(rd.intents.filter((i) => i.verb === 'take' && i.status === 'moving').map((i) => i.path[i.at]));
  // So do the enemy air bases it has seen raid its side's ground or its own forces.
  const O = g.owners.length;
  const bombing = new Set(rd.raids.filter((x) => s.stance[v.owner * O + x.by] === STANCE.war && (v.coverGround(x.onto) || ownForces(rd, x.onto) > 0)).map((x) => x.from));
  const targets: number[] = [];
  for (let r = 0; r < g.regions.length; r++) {
    if (v.enemies[r] <= 0) continue;
    const h = s.holder[r];
    if (g.regions[r].kind === 'land' && h >= 0 && h !== v.owner && s.stance[v.owner * O + h] === STANCE.peace) continue;
    let near = v.coverGround(r) || attacking.has(r) || bombing.has(r);
    if (!near && g.regions[r].kind === 'sea') v.eachNeighbour(r, (n) => { if (v.coverGround(n)) near = true; });
    if (near && !rd.strikeUnseen(r)) targets.push(r);
  }
  if (!targets.length) return;
  const worth = (t: number) => v.enemies[t] * (1 + LIFELINE_WEIGHT * v.lifeline[t]);
  for (let r = 0; r < g.regions.length; r++) {
    const planes = v.own(r, TALLY.airmen);
    if (planes * v.P.planeWeight < MIN_SEND || striking.has(r) || v.busy.has(r) || !v.canFlyFrom(r)) continue;
    // A wing does not fly into air defences stronger than itself.
    let best = -1;
    for (const t of targets) {
      if (distanceKm(v.g, r, t) > v.P.airRangeKm || v.airDefence(t) >= planes) continue;
      if (best < 0 || worth(t) > worth(best)) best = t;
    }
    if (best >= 0) out.push({ owner: v.owner, origin: 'habit', act: { verb: 'strike', forms: pick(v.rd, r, 'air'), to: best } });
  }
  if (full) forward(v, targets, striking, out);
}

/**
 * Air wings that have just arrived at an overseas power's hub (Guam), with nothing in range there, fly
 * on to the air base nearest the hub from which they may fly and can reach the fight.
 */
function forward(v: View, targets: readonly number[], striking: ReadonlySet<number>, out: Order[]) {
  const { g } = v, hub = g.owners[v.owner].facts.arrivalRegion?.value ?? -1;
  if (hub < 0 || striking.has(hub) || v.busy.has(hub) || v.own(hub, TALLY.airmen) * v.P.planeWeight < MIN_SEND) return;
  const reaches = (r: number) => targets.some((t) => distanceKm(g, r, t) <= v.P.airRangeKm);
  if (reaches(hub)) return;
  let best = -1;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'land' || !v.canFlyFrom(r) || v.enemies[r] > 0 || !reaches(r) || !hasAirBase(g, r)) continue;
    if (best < 0 || distanceKm(g, hub, r) < distanceKm(g, hub, best)) best = r;
  }
  if (best >= 0) out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms: pick(v.rd, hub, 'air', 1), to: best } });
}

const hasAirBase = (g: Geography, r: number) => {
  if (restOf(g, r, 'airbase') > 0) return true;
  for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) if (g.sites[i].kind === 'airbase') return true;
  return false;
};

/**
 * What a nation fights each enemy for, from why it fights. Land its constitution claims it fights to
 * take; a war it started without such a claim it fights to make the enemy pay; any other war it
 * fights to hold its own, which retake, defend and air support already do.
 */
type Aim = 'take' | 'punish' | 'defend';

/**
 * The aim a nation's habits hold, in the shape the player's will sets: at war in full, to take the
 * capital of the first enemy whose land it claims, else to protect its own capital; at peace, none.
 * Only a change is ordered.
 */
function declareAim(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  let verb: AimVerb | null = null, at = -1;
  for (let e = 0; e < O && verb !== 'take'; e++) {
    if (s.stance[o * O + e] !== STANCE.war || s.commit[o * O + e] !== COMMIT.full) continue;
    if (aimAgainst(w, o, e) === 'take' && g.capital[e] >= 0 && s.holder[g.capital[e]] === e) { verb = 'take'; at = g.capital[e]; }
    else if (g.capital[o] >= 0 && s.holder[g.capital[o]] === o) { verb = 'protect'; at = g.capital[o]; }
  }
  // At peace, a nation that claims a rival's land aims to take some of it while the rival and its
  // backers no longer outmatch it and what it has seen makes the odds look within reach; it drops the
  // aim when either stops being true.
  if (verb === null && !atWarWithAnyone(s, O, o) && s.fellDay[o] < 0) {
    let best = PREPARE_ODDS;
    for (const r of claimedFronts(w, o)) {
      if (deterred(rd, s.holder[r])) continue;
      const x = odds(rd, r);
      if (x >= best) { best = x; verb = 'take'; at = r; }
    }
  }
  if ((verb ? AIM[verb] : AIM.none) === s.aim[o] && (verb === null || s.aimAt[o] === at)) return [];
  return [{ owner: o, origin: 'habit', act: { verb: 'aim', aim: verb, at } }];
}

/** The claimed land o could strike first: its rivals' districts next to its own or just across the water, and their capitals. */
function claimedFronts(w: World, o: number): number[] {
  const g = w.geo, s = w.state, out = new Set<number>();
  const rival = (v: number, e: number) => s.holder[v] === e && g.regions[v].kind === 'land';
  for (let e = 0; e < g.owners.length; e++) {
    if (!claims(g, o, e)) continue;
    if (g.capital[e] >= 0 && s.holder[g.capital[e]] === e) out.add(g.capital[e]);
    for (let r = 0; r < g.regions.length; r++) {
      if (g.regions[r].kind !== 'land' || s.holder[r] !== o) continue;
      for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
        const l = g.links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
        if (l.kind === 'land' && rival(v, e)) out.add(v);
        if (l.kind !== 'coast') continue;
        for (let j = g.adjStart[v]; j < g.adjStart[v + 1]; j++) {
          const m = g.links[g.adjLink[j]], u = m.a === v ? m.b : m.a;
          if (m.kind === 'coast' && rival(u, e) && distanceKm(g, r, u) <= SHORT_CROSSING_KM) out.add(u);
        }
      }
    }
  }
  return [...out];
}

/** Centre to centre, an island this close across one sea zone is in sight of the shore: Kinmen lies 57 km from Quanzhou, Matsu 126 km from Fuzhou, Taiwan itself 230 km and more. A guess. */
const SHORT_CROSSING_KM = 100;

/**
 * Whether the war o would start against e is one it could lose: its military spending, the open measure
 * of its whole power, against e's and that of every ally or partner of e that would come in. A partner
 * comes in when its people would back a war; a nation the game models thinly has no people to ask, so
 * its commitment stands.
 */
function deterred(rd: Reading, e: number): boolean {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  let theirs = 0;
  for (let b = 0; b < O; b++) {
    const backs = b === e || ((s.stance[e * O + b] === STANCE.ally || g.partners[b * O + e]) && s.stance[o * O + b] !== STANCE.ally
      && (g.owners[b].depth === 'thin' || rd.poll(b, KIND.war) >= CONSENT_WAR));
    if (backs) theirs += rd.budget(b);
  }
  return rd.budget(o) < WAR_ODDS * theirs;
}

/** What o can bring against the defenders of the place it aims at, against them, as o has seen it; 0 where it has never looked. */
function odds(rd: Reading, at: number): number {
  const d = rd.obstacles({ verb: 'take', at }).find((x) => x.key === 'defenders');
  if (!d || d.key !== 'defenders' || d.age < 0) return 0;
  return d.value > 0 ? d.against / d.value : Infinity;
}

/**
 * A nation at peace holding an aim to take a rival's land prepares, then starts the war itself, rarely.
 * On the first review after it sets the aim it gathers the reserves around its staging ground there,
 * where the rival can see them. Once it has held the aim through PREP_DAYS, its people would back a war,
 * it is still not deterred and what it has seen gives it the attacker's odds, it resolves to go on
 * START_CHANCE of its weekly reviews. Once resolved it moves with a take from the staging ground as soon
 * as it holds the sea it must cross and the crossing window is open; the war's campaigns follow.
 */
function startWar(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  const at = s.aimAt[o], e = at >= 0 ? s.holder[at] : -1;
  if (s.aim[o] !== AIM.take || e < 0 || s.stance[o * O + e] !== STANCE.peace || atWarWithAnyone(s, O, o)) return [];
  const from = staging(rd, at);
  if (from < 0) return [];
  const arm = linkBetween(g, from, at) >= 0 ? 'army' : 'all';
  if (s.day - s.aimDay[o] <= REVIEW_DAYS) {
    return rd.reserves(from).map((r) => ({ owner: o, origin: 'habit', act: { verb: 'move', forms: pick(rd, r, 'army', BUILDUP_SHARE), to: from } }));
  }
  if (s.day - s.aimDay[o] < PREP_DAYS || warSupport(rd) < CONSENT_WAR || odds(rd, at) < ATTACK_ODDS || deterred(rd, e)) return [];
  if (!resolved(s.seed, o, s.aimDay[o] + PREP_DAYS, s.day)) return [];
  for (const x of rd.obstacles({ verb: 'take', at })) {
    if (x.key === 'warships' && x.against < x.value) return [];
    if (x.key === 'weather' && !x.open) return [];
  }
  return [{ owner: o, origin: 'habit', act: { verb: 'take', forms: pick(rd, from, arm), to: at } }];
}

/**
 * Whether o has resolved to go: START_CHANCE came up at one of its reviews since its preparation ended.
 * The resolve is kept, so a crossing waits for the sea instead of drawing again only in the few weeks
 * its window is open.
 */
function resolved(seed: number, o: number, since: number, day: number): boolean {
  for (let d = day; d >= since; d -= REVIEW_DAYS) if (noise(seed, o, 0, STREAM.start, d) < START_CHANCE) return true;
  return false;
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
/** Odds, as a nation has seen them, at which a claimant starts preparing to take its rival's land. A guess. */
const PREPARE_ODDS = 1.5;
/** Days a claimant holds its aim, preparing, before it may strike: enough for the rival and others to see it coming. A guess. */
const PREP_DAYS = 60;
/** Military spending a nation wants over its rival and the rival's backers together before it starts a war of choice. A guess. */
const WAR_ODDS = 1.5;
/** Share of the troops beside its staging ground a preparing nation gathers there. A guess. */
const BUILDUP_SHARE = 0.5;
/** Chance, at each weekly review with everything in its favour, that it moves now: wars of choice are rare. A guess. */
const START_CHANCE = 0.1;

function aimAgainst(w: World, o: number, e: number): Aim {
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
function campaigns(v: View, out: Order[]) {
  const { s, g } = v, O = g.owners.length;
  for (let e = 0; e < O; e++) {
    if (s.stance[v.owner * O + e] !== STANCE.war || s.commit[v.owner * O + e] !== COMMIT.full) continue;
    const aim = aimAgainst(v.w, v.owner, e);
    if (aim === 'take') {
      blockade(v, e, out);
      clearSeas(v, e, out);
      if (!attack(v, e, out)) land(v, e, out);
    } else if (aim === 'punish') punish(v, e, out);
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
 * nation's idle fleets outweigh two to one first, so the seas a landing needs are held.
 */
function clearSeas(v: View, e: number, out: Order[]) {
  const { g, s } = v;
  if (v.sailing) return;
  const fleets = g.regions.filter((r) => v.own(r.id, TALLY.sailors) > 0 && !v.busy.has(r.id) && v.enemies[r.id] === 0).map((r) => r.id);
  const strength = fleets.reduce((a, r) => a + v.own(r, TALLY.sailors), 0) * RESERVE_SHARE * v.P.shipWeight;
  let target = -1, most = 0;
  for (const z of coastZones(g, s, e)) {
    const enemy = v.rd.forces(e, z, TALLY.sailors) * v.P.shipWeight;
    // A squadron the nation's ships already there outweigh two to one needs no more sent after it.
    if (v.own(z, TALLY.sailors) * v.P.shipWeight >= BLOCKADE_ODDS * enemy) continue;
    if (enemy > most && strength >= BLOCKADE_ODDS * enemy && !v.incoming.has(z)) { most = enemy; target = z; }
  }
  if (target < 0) return;
  for (const r of fleets) out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms: pick(v.rd, r, 'fleet', RESERVE_SHARE), to: target } });
  v.sailing = true;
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
      troops += Math.min(v.own(r, TALLY.troops), v.own(r, TALLY.sailors) * v.P.liftPerShip) * seas;
    }
    // A beachhead must hold against the troops next to it as well as those on it: they arrive overland
    // faster than a second wave by sea.
    const need = Math.max(MIN_SEND, ATTACK_ODDS * (v.enemyTroops[t] + nearby));
    if (!window || troops < need) {
      // Troops enough but too few ships: the target waits for the lift to gather.
      if (port >= 0 && v.own(port, TALLY.troops) * LANDING_SEASON >= need && v.own(port, TALLY.sailors) * v.P.liftPerShip * LANDING_SEASON < need &&
        (short < 0 || v.enemyTroops[t] < v.enemyTroops[short])) { short = t; staging = port; }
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
 * Ships in home ports beyond a landing's reach, with no enemy near, sail to the port where its troops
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
    if (planes * P.planeWeight < MIN_SEND || v.striking.has(r) || v.busy.has(r) || !v.canFlyFrom(r)) continue;
    const use = P.munitionsPerSortie * planes * g.quality[o] * v.rd.readiness(r);
    if (use > spare) break;
    const k = targets.findIndex((t) => kmToPoint(g, r, t.lon, t.lat) <= P.airRangeKm && v.airDefence(t.region) < planes);
    if (k < 0) continue;
    out.push({ owner: o, origin: 'habit', act: { verb: 'strike', forms: pick(v.rd, r, 'air'), to: targets[k].region, site: targets[k].id } });
    targets.splice(k, 1);
    spare -= use;
  }
}

/**
 * US$ of munitions a nation can fire a day on new strikes: what it makes and a season's share of its
 * stock above the reserve it keeps for the decisive battle, less what its strikes already fire. Once
 * an enemy stands on its home land, or its own troops are on their way to take enemy land, it keeps
 * none back.
 */
function munitionsSpare(v: View): number {
  const { g, s, P, rd } = v, o = v.owner, O = g.owners.length;
  if (!g.goods.armed[o]) return Infinity;
  let decisive = rd.intents.some((it) => it.verb === 'take' && it.status === 'moving');
  for (let e = 0; e < O && !decisive; e++) decisive = s.stance[o * O + e] === STANCE.war && invades(rd, e, o);
  const floor = decisive ? 0 : RESERVE.value * g.goods.munitionStock0[o];
  let spare = g.goods.munitionsMade[o] + Math.max(0, s.amount[cell(seatHolder(g, o), KIND.munitions)] - floor) / PACE_DAYS;
  for (const it of rd.intents) {
    if (it.verb !== 'strike' || it.status !== 'striking') continue;
    const r = it.path[0];
    spare -= P.munitionsPerSortie * v.own(r, TALLY.airmen) * g.quality[o] * rd.readiness(r);
  }
  return spare;
}

/** Sea zones touching land a nation holds. */
function coastZones(g: Geography, s: State, o: number): number[] {
  const out: number[] = [];
  for (let z = 0; z < g.regions.length; z++) if (g.regions[z].kind === 'sea' && offCoast(g, s, z, (x) => x === o)) out.push(z);
  return out;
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
 * other, the war can gain it nothing; when it has lost a quarter of its people to enemy rule, its
 * people have turned against the war, or its government has fallen over it, it sues; and when no land
 * has changed hands between them for longer than its patience, the war is a stalemate and it talks.
 */
function peace(rd: Reading, out: Order[], fallen = false) {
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
  for (let b = 0; b < O; b++) {
    if (s.stance[o * O + b] !== STANCE.war || s.offers[o * O + b]) continue;
    // The war is over in all but name when neither side holds the other's land, no enemy stands on
    // ground of this nation, its allies or the nations it fights beside, or in the seas off it, and no
    // attack between them is under way: none of its own, and none it has seen raid or fight its side
    // since the war began or land last changed hands, RAID_DAYS ago or more.
    const beside = (x: number) => side(s, O, o, x) || (x >= 0 && s.stance[o * O + x] === STANCE.peace && s.stance[x * O + b] === STANCE.war);
    let quiet = lost === 0 && s.day - s.front[o * O + b] >= RAID_DAYS && !rd.intents.some((it) => attacking(w, it, (x) => side(s, O, b, x))) &&
      !rd.raids.some((x) => x.by === b && beside(s.holder[x.onto])) &&
      !rd.report.battles.some((x) => x.sides.includes(b) && x.sides.some(beside));
    for (let r = 0; r < g.regions.length && quiet; r++) {
      const h = s.holder[r], home = g.homeOwner[r];
      if (home === b && h === o) quiet = false;
      else if (beside(home) && (h !== home || seen(rd, b, r) > 0)) quiet = false;
      else if (g.regions[r].kind === 'sea' && seen(rd, b, r) > 0 && offCoast(g, s, r, beside)) quiet = false;
      // Its own fleet on station off the enemy's coast is a blockade still at work.
      else if (g.regions[r].kind === 'sea' && rd.own(r, TALLY.sailors) > 0 && offCoast(g, s, r, (x) => x === b)) quiet = false;
    }
    // A nation that entered the war for an ally or partner stays while that nation fights on.
    const entered = !s.started[o * O + b] && !s.started[b * O + o];
    let standsBy = false;
    for (let v = 0; v < O && entered && !standsBy; v++) standsBy = v !== o && s.stance[v * O + b] === STANCE.war && (side(s, O, o, v) || g.partners[o * O + v] === 1);
    const stalled = !standsBy && s.day - s.front[o * O + b] >= patience(rd, b);
    if (suing || quiet || stalled) out.push({ owner: o, origin: 'habit', act: { verb: 'peace', with: b } });
  }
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

/**
 * What a's blockade does to b, as the reader can see it: the share of b's sea lanes shut where it has
 * seen a's fleets on them, and the share of b's food and energy its people go without. Shipping that
 * stops, famine and blackouts are not secrets.
 */
function siege(rd: Reading, a: number, b: number): { closed: number; hunger: number; dark: number } {
  const g = rd.w.geo, s = rd.w.state, report = rd.report;
  let lanes = 0, closed = 0;
  for (const lane of g.lanes) {
    if (s.holder[lane.to] !== b) continue;
    lanes++;
    if (report.laneOpen[lane.id] < 0.5 && lane.via.some((z) => rd.forces(a, z, TALLY.sailors) > 0)) closed++;
  }
  let people = 0, fed = 0, lit = 0;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.homeOwner[r] !== b || s.holder[r] !== b || g.regions[r].kind !== 'land') continue;
    const p = peopleIn(s, r);
    people += p;
    fed += report.foodMet[r] * p;
    lit += report.energyMet[r] * p;
  }
  return { closed: lanes ? closed / lanes : 0, hunger: people ? 1 - fed / people : 0, dark: people ? 1 - lit / people : 0 };
}

/**
 * A partner at war gets a share of the planes at the giver's nearest base, flown to the partner's
 * home airfield with the most planes, as the giver has seen them, and no enemy on it: one gift in the
 * air at a time, and never below the share of its own air force the giver keeps.
 */
function aid(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length, R = g.regions.length;
  const out: Order[] = [];
  const planes = (r: number, x: number) => rd.forces(x, r, TALLY.airmen);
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

/** Whether a sea zone touches land held by a nation on the given side. */
function offCoast(g: Geography, s: State, sea: number, onSide: (x: number) => boolean): boolean {
  for (let k = g.adjStart[sea]; k < g.adjStart[sea + 1]; k++) {
    const l = g.links[g.adjLink[k]], n = l.a === sea ? l.b : l.a;
    if (g.regions[n].kind === 'land' && onSide(s.holder[n])) return true;
  }
  return false;
}

/** Whether a live intent is an attack on a side: a take, a strike, or a fleet bound for its seas. */
function attacking(w: World, it: Intent, onSide: (x: number) => boolean): boolean {
  const { geo: g, state: s } = w;
  if ((it.status !== 'moving' && it.status !== 'striking') || it.verb === 'give') return false;
  const to = it.path[it.path.length - 1];
  if (it.verb === 'move') return g.regions[to].kind === 'sea' && offCoast(g, s, to, onSide);
  return onSide(s.holder[to]);
}

function atWarWithAnyone(s: State, O: number, o: number): boolean {
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) return true;
  return false;
}

/** What the reader believes b has in region r, troops, ships and planes together. */
const seen = (rd: Reading, b: number, r: number) => rd.forces(b, r, TALLY.troops) + rd.forces(b, r, TALLY.sailors) + rd.forces(b, r, TALLY.airmen);

/** The reader's own troops, ships and planes in region r. */
const ownForces = (rd: Reading, r: number) => rd.own(r, TALLY.troops) + rd.own(r, TALLY.sailors) + rd.own(r, TALLY.airmen);

/**
 * Share of the forces a nation has had in the region that it has lost: its forces on the map against
 * those at the snapshot plus the reinforcements that have arrived since.
 */
function forcesLost(rd: Reading): number {
  const { w, o } = rd, g = w.geo, s = w.state;
  let now = 0;
  for (let r = 0; r < g.regions.length; r++) now += ownForces(rd, r);
  const sent = Math.max(0, (g.owners[o].facts.reinforcements?.value ?? 0) - s.amount[cell(seatHolder(g, o), KIND.reservists)]);
  const had = g.personnel0[o] + sent;
  return had > 0 ? Math.max(0, 1 - now / had) : 0;
}

/** Share backing the war over the home land the reader still holds, or -1 where it has no people on the map. */
const warSupport = (rd: Reading) => rd.poll(rd.o, KIND.war);

/** The raids the reader has seen a fly at v's land or at bases v runs. */
function strikesOn(rd: Reading, a: number, v: number): readonly Raid[] {
  const g = rd.w.geo, s = rd.w.state;
  return rd.raids.filter((x) => x.by === a && (s.holder[x.onto] === v || (x.site >= 0 && g.sites[x.site].operator === v)));
}

/**
 * How many of a's air bases the reader has seen bomb v. Raids on v's airfields, and on anywhere v's
 * wings stand, do not count: knocking out the air that threatens a blockade line is an air war over
 * that line, not a campaign on v.
 */
function wingsBombing(rd: Reading, a: number, v: number): number {
  const g = rd.w.geo;
  const airfield = (r: number) => hasAirBase(g, r) || rd.forces(v, r, TALLY.airmen) > 0;
  return strikesOn(rd, a, v).filter((x) => !airfield(x.onto)).length;
}

/** Whether a has troops on v's home land, as the reader last saw, or holds some of it. A blockade alone does not count. */
function invades(rd: Reading, a: number, v: number): boolean {
  const g = rd.w.geo, s = rd.w.state;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.homeOwner[r] !== v || g.regions[r].kind !== 'land') continue;
    if (s.holder[r] === a) return true;
    if (s.holder[r] === v && rd.forces(a, r, TALLY.troops) > 0) return true;
  }
  return false;
}

/** Whether the reader has ships or air wings within strike range of a place: its forces could reach the fight. */
function canReach(rd: Reading, place: number): boolean {
  const g = rd.w.geo;
  for (let r = 0; r < g.regions.length; r++) {
    if (rd.own(r, TALLY.sailors) + rd.own(r, TALLY.airmen) > 0 && distanceKm(g, r, place) <= rd.P.airRangeKm) return true;
  }
  return false;
}

/**
 * What a's war does to v, as the reader can see it: troops ashore, wings bombing, and a blockade
 * weighed by how long it has lasted and how hungry and dark it leaves v's people.
 */
function harm(rd: Reading, a: number, v: number): number {
  const s = rd.w.state;
  let h = invades(rd, a, v) ? INVADED_STAKE : 0;
  h += Math.min(BOMBING_STAKE, WING_STAKE * wingsBombing(rd, a, v));
  const { closed, hunger, dark } = siege(rd, a, v);
  if (closed >= BLOCKADE_SHUT && s.warStart[v] >= 0) h += ((s.day - s.warStart[v]) / 30) * (BLOCKADE_MONTH + HUNGER_MONTH * hunger + DARK_MONTH * dark);
  return h;
}

/**
 * Where a attacks the reader's forces while at peace with it: the holder of a place the reader has
 * seen a raid, or fight a battle in, with its forces standing there, or -1. An attack on troops
 * serving under an ally's command, as US troops in Korea do under Combined Forces Command, is an
 * attack on them.
 */
function endangers(rd: Reading, a: number): number {
  const { w, o } = rd, s = w.state, O = w.geo.owners.length;
  if (s.stance[o * O + a] === STANCE.war) return -1;
  const struck = (to: number) => {
    const h = s.holder[to];
    return h >= 0 && h !== o && s.stance[h * O + a] === STANCE.war && ownForces(rd, to) > 0 ? h : -1;
  };
  for (const x of rd.raids) if (x.by === a && struck(x.onto) >= 0) return struck(x.onto);
  for (const x of rd.report.battles) if (x.sides.includes(a) && struck(x.region) >= 0) return struck(x.region);
  return -1;
}

/**
 * Whether the enemy fights within THREAT_KM of the reader's land: forces of `a` it last saw at sea or
 * on land `a` does not hold. Garrisons on `a`'s own land do not count; only forces sent out do.
 */
function fightsNear(rd: Reading, a: number): boolean {
  const { w, o } = rd, g = w.geo, s = w.state, R = g.regions.length;
  const home: number[] = [];
  for (let r = 0; r < R; r++) if (g.homeOwner[r] === o && g.regions[r].kind === 'land') home.push(r);
  for (let r = 0; r < R; r++) {
    if (s.holder[r] === a || seen(rd, a, r) <= 0) continue;
    if (home.some((h) => distanceKm(g, h, r) <= THREAT_KM)) return true;
  }
  return false;
}

/** Whether a nation has forces standing on the reader's home land, which the reader counts exactly. */
function stationedIn(rd: Reading, v: number): boolean {
  const { w, o } = rd, g = w.geo, s = w.state;
  for (let r = 0; r < g.regions.length; r++) if (g.homeOwner[r] === o && s.holder[r] === o && seen(rd, v, r) > 0) return true;
  return false;
}

/**
 * The entry rule, the same for every AI nation: a weighed judgment of what it has at stake in a war
 * another nation fights, against each such enemy. Its own land or bases struck, or its land invaded,
 * is war in full. Beyond that every reason adds to one stake, LIMITED_STAKE bringing air strikes and
 * fleets to break a blockade, FULL_STAKE war in full beside the nation it fights for:
 *
 *   its own forces under attack where they stand                        ENDANGERED_STAKE
 *   for an ally (ALLY_WEIGHT) or partner (1) within reach of its forces, halved where that
 *   nation started its war with the enemy:
 *     troops ashore on its land, or land held                           INVADED_STAKE
 *     each enemy wing bombing its land, plants and ports, not airfields WING_STAKE, to BOMBING_STAKE
 *     each month most of its sea lanes are shut, more as its people
 *     go hungry and dark                                                 BLOCKADE_MONTH, HUNGER_MONTH, DARK_MONTH
 *   an ally fighting in full from bases on its land, the enemy fighting
 *   near its shores, and a public not turned against war                  HOST_STAKE
 *
 * The reasons for an ally or partner count as far as its own public backs a war, or for a distant
 * power as far as it has not lost much of what it sent. Short of a limited war, it arms a partner (aid).
 */
function enterWars(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  const want = new Int8Array(O), beside = new Int32Array(O).fill(-1);
  const war = warSupport(rd);
  // A distant power at peace has lost nothing in battle: what it no longer has, it gave away as arms.
  const will = war >= 0 ? Math.min(1, war / CONSENT_WAR) : atWarWithAnyone(s, O, o) ? Math.max(0, 1 - forcesLost(rd) / SUE_FORCES) : 1;
  for (let a = 0; a < O; a++) {
    if (a === o || s.stance[o * O + a] === STANCE.ally) continue;
    if (s.stance[o * O + a] === STANCE.war && (strikesOn(rd, a, o).length > 0 || invades(rd, a, o))) { want[a] = COMMIT.full; continue; }
    let stake = 0, most = 0;
    const add = (x: number, v: number) => {
      stake += x;
      if (x > most && v >= 0 && s.stance[o * O + v] !== STANCE.war) { most = x; beside[a] = v; }
    };
    const endangered = endangers(rd, a);
    if (endangered >= 0) add(ENDANGERED_STAKE, endangered);
    for (let v = 0; v < O; v++) {
      if (v === o || v === a || s.stance[a * O + v] !== STANCE.war || s.stance[o * O + v] === STANCE.war) continue;
      const ally = s.stance[o * O + v] === STANCE.ally;
      if ((ally || g.partners[o * O + v]) && g.capital[v] >= 0 && canReach(rd, g.capital[v])) {
        const weight = (ally ? ALLY_WEIGHT : 1) * (s.started[v * O + a] ? STARTED_WEIGHT : 1) * will;
        add(weight * harm(rd, a, v), v);
      }
      if (ally && !s.started[v * O + a] && s.commit[v * O + a] === COMMIT.full && stationedIn(rd, v) && war >= CONSENT_WAR && fightsNear(rd, a)) add(HOST_STAKE, v);
    }
    if (beside[a] < 0 && s.stance[o * O + a] !== STANCE.war) continue;
    want[a] = stake >= FULL_STAKE ? COMMIT.full : stake >= LIMITED_STAKE ? COMMIT.limited : COMMIT.none;
  }
  const out: Order[] = [];
  for (let e = 0; e < O; e++) {
    const now = s.stance[o * O + e] === STANCE.war ? s.commit[o * O + e] : COMMIT.none;
    if (want[e] <= now) continue;
    const level = want[e] as Exclude<Commit, 0>;
    out.push({ owner: o, origin: 'habit', act: beside[e] >= 0 ? { verb: 'enter', against: e, level, beside: beside[e] } : { verb: 'enter', against: e, level } });
  }
  return out;
}
