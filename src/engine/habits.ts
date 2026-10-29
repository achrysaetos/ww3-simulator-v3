// How nations carry on by themselves where no player steps in. Habits decide from what the nation
// has seen (will/read.ts): foreign forces as last seen and rounded, raids as the struck side saw
// them, never another nation's orders. They return the same orders the player gives. The one war of
// choice they start is a claim pressed through an opening (will/will.ts). At war, a nation puts its
// budget on a war footing; its formations hold, counter-attack, patrol or fly support as their
// postures say (postures.ts), which habits do not replace. An AI nation fighting in full also
// campaigns for what it fights for (campaigns): land its constitution claims by blockade, attacks at
// the odds and landings in the crossing window; a war it started by paced strikes on bases. It offers
// or accepts peace on current lines when the war can gain it nothing, is going badly, or has gone
// nowhere for longer than its patience (stalemate). Peace is never made on the player's
// behalf, but a government that has just fallen offers every enemy peace, the player's included:
// the will outlives its governments, not their first acts. At peace, a nation arms a partner that
// is at war.
//
// Entering someone else's war starts none, so habits may do it, and every AI nation decides it by
// the same rule (enterWars), weighing what it has at stake (will/stakes.ts). An attack on a nation is
// war with that nation alone: its treaty allies enter at their next review, naming the treaty, and
// fight only in their theatre. A nation in a limited war fights only as its postures and the strikes
// it may fly allow.

import { TALLY, holds, pickForms, strikeMissiles, type Tally, type TallyKind } from './formations';
import { seaStateIn } from './season';
import { AIM, LANDING_KM, LANDING_SEASON, claims, type AimVerb } from './aims';
import { kmToPoint } from './sites';
import { airDefence, canFlyFrom } from './postures';
import { seedOf } from './beliefs';
import { counterMeasures } from './statecraft';
import { distanceKm, fightingWeight, linkBetween } from './laws/shared';
import type { Params } from './rules';
import type { DayReport } from './report';
import { hopCapacity, type Arm, type Intent, type Order } from './orders';
import { plan } from './plans';
import { RESERVE } from './goods';
import { RAID_DAYS, read, type Reading } from './will/read';
import { BLOCKADE_SHUT, SUE_FORCES, forcesLost, invades, seen, siege, stake, theatre } from './will/stakes';
import { ATTACK_ODDS, REVIEW_DAYS, press } from './will/will';
import { COMMIT, FORCE, FORM, KIND, ROUNDS, SETTING, SETTINGS, STANCE, commitment, debtYears, type Commit, type Geography, type State, type World, peopleIn } from './world';

/** What a habit order sends: the formations making up `share` of an arm's forces at a place that are not already on the way. */
const pick = (rd: Reading, r: number, arm: Arm, share = 1) => pickForms(rd.w, rd.intents, rd.o, r, arm, share);
/** The fleets that fight for the sea: ferries and other fleets with no warships stay in port as lift. */
const warships = (rd: Reading, r: number, share: number) => pick(rd, r, 'fleet', share).filter((x) => holds(rd.w.geo, rd.w.state, x.slot, FORM.warships) > 0);

// Every constant below is a guess: judgement about how governments behave, not data.

/** Most orders one review may give, so a nation shifts its forces over weeks, not at once. */
const MAX_ORDERS = 8;
/** Share of a reserve garrison sent to a threat; the rest stays home. */
const RESERVE_SHARE = 0.5;
/** Smallest group worth sending, in weighted strength; smaller garrisons stay put. */
const MIN_SEND = 2000;
/** Share of each neighbouring garrison that joins a counter-attack. */
const ATTACK_SHARE = 0.8;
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
 * Days without land changing hands after which a nation the war gains nothing offers or accepts peace
 * on current lines. In Korea the sides opened talks in July 1951, weeks after the front settled; a
 * season is a guess.
 */
const IDLE_PATIENCE = 120;
/** The same for a nation holding enemy land, starving the enemy by blockade, or with land to win back: Korea's talks ran two more years. A guess. */
const HOLD_PATIENCE = 360;
/** Share of food and energy (added) a blockaded people must go without for the blockade to bite. A guess. */
const SIEGE_BITES = 0.1;
/** Days a column may take to cross into the ground it attacks: a column slower than that is no attack. A guess. */
const ATTACK_DAYS = 30;
/** Odds of its fleet against the enemy's navy, as last seen, at which a nation blockades. A guess. */
const BLOCKADE_ODDS = 2;
/** Days over which a nation spreads the munitions it holds above its reserve on a strike campaign. A guess. */
const PACE_DAYS = 90;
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
    if (o !== player) orders.push(...declareAim(rd), ...(press(rd)?.orders ?? []));
    if (o !== player) orders.push(...sanctions(w, o), ...counterMeasures(w, o), ...(suing ? [] : enterWars(rd)), ...plan(w, o, report, P));
    if (!atWarWithAnyone(s, O, o)) {
      if (o !== player) orders.push(...aid(rd).slice(0, MAX_ORDERS));
      continue;
    }
    // The player's war is the player's: its formations act only on orders and their postures (postures.ts).
    if (o === player) continue;
    const mine: Order[] = [];
    if (commitment(s, O, o) === COMMIT.full && !suing) warBudget(w, o, P, mine);
    if (!suing) campaigns(new View(rd), mine);
    // Offers of peace are words, not movements: a busy review never crowds them out.
    const talks: Order[] = [];
    peace(rd, talks, suing);
    orders.push(...talks, ...mine.slice(0, MAX_ORDERS));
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
 * What a nation fights each enemy for, from why it fights. Land its constitution claims it fights to
 * take; a war it started without such a claim it fights to make the enemy pay; any other war it
 * fights to hold its own, which its formations' postures do.
 */
type Aim = 'take' | 'punish' | 'defend';

/**
 * The aim a nation's habits hold, in the shape the player's will sets: at war in full, to take the
 * capital of the first enemy whose land it claims, else to protect its own capital; at peace, none
 * but a claim being pressed. Only a change is ordered.
 */
function declareAim(rd: Reading): Order[] {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length;
  let verb: AimVerb | null = null, at = -1;
  for (let e = 0; e < O && verb !== 'take'; e++) {
    if (s.stance[o * O + e] !== STANCE.war || s.commit[o * O + e] !== COMMIT.full) continue;
    if (aimAgainst(w, o, e) === 'take' && g.capital[e] >= 0 && s.holder[g.capital[e]] === e) { verb = 'take'; at = g.capital[e]; }
    else if (g.capital[o] >= 0 && s.holder[g.capital[o]] === o) { verb = 'protect'; at = g.capital[o]; }
  }
  // At peace a take aim is a claim being pressed (will/will.ts), which keeps or drops it itself.
  if (verb === null && s.aim[o] === AIM.take && !atWarWithAnyone(s, O, o)) return [];
  if ((verb ? AIM[verb] : AIM.none) === s.aim[o] && (verb === null || s.aimAt[o] === at)) return [];
  return [{ owner: o, origin: 'habit', act: { verb: 'aim', aim: verb, at } }];
}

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
  for (const r of fleets) out.push({ owner: v.owner, origin: 'habit', act: { verb: 'move', forms: warships(v.rd, r, RESERVE_SHARE), to: target } });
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
  let best = -1, sources: number[] = [], carried = 0;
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
    const window = seas >= LANDING_SEASON;
    const from: number[] = [];
    let troops = 0;
    for (let r = 0; r < g.regions.length; r++) {
      if (g.regions[r].kind !== 'land' || s.holder[r] !== v.owner || v.busy.has(r) || v.committed.has(r)) continue;
      if (v.own(r, TALLY.troops) <= 0 || distanceKm(g, r, t) > LANDING_KM || !g.regions[r].ports) continue;
      if (v.own(r, TALLY.sailors) <= 0) continue;
      from.push(r);
      // Only as many troops sail as the ships in port can lift through today's seas.
      troops += Math.min(v.own(r, TALLY.troops) * seas, v.rd.lift(r, t) * seas);
    }
    // A beachhead must hold against the troops next to it as well as those on it: they arrive overland
    // faster than a second wave by sea.
    const need = Math.max(MIN_SEND, ATTACK_ODDS * (v.enemyTroops[t] + nearby));
    if (!window || troops < need) continue;
    if (best < 0 || v.enemyTroops[t] < v.enemyTroops[best]) { best = t; sources = from; carried = troops; }
  }
  if (best < 0) return;
  for (const r of sources) {
    out.push({ owner: v.owner, origin: 'habit', act: { verb: 'take', forms: pick(v.rd, r, 'landing', 1), to: best } });
    v.committed.add(r);
  }
  v.incoming.set(best, carried);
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
    spare -= P.missilesPerSortie * v.own(r, TALLY.airmen) * g.quality[o] * rd.readiness(r);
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
    // A nation that entered the war for an ally or partner stays while that nation fights on in a war
    // it started or was attacked in; two that both only entered do not hold each other in it.
    const principal = (x: number) => s.started[x * O + b] === 1 || s.started[b * O + x] === 1;
    let standsBy = false;
    for (let v = 0; v < O && !principal(o) && !standsBy; v++) standsBy = v !== o && s.stance[v * O + b] === STANCE.war && principal(v) && (side(s, O, o, v) || g.partners[o * O + v] === 1);
    // Once nobody it entered for fights on, it fights on only for reasons of its own.
    const done = !principal(o) && !standsBy && stake(rd, o, b).level === COMMIT.none;
    const stalled = !standsBy && s.day - s.front[o * O + b] >= patience(rd, b);
    if (suing || quiet || done || stalled) out.push({ owner: o, origin: 'habit', act: { verb: 'peace', with: b } });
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

/** Share backing the war over the home land the reader still holds, or -1 where it has no people on the map. */
const warSupport = (rd: Reading) => rd.poll(rd.o, KIND.war);

/**
 * The entry rule, the same for every AI nation: against each nation it is not allied with, what it has
 * at stake (will/stakes.ts) brings a limited war (air strikes, and fleets to break a blockade) or a full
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
