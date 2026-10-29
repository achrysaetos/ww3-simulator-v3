// How nations carry on by themselves where no player steps in. Habits decide from what the nation
// has seen (will/read.ts): foreign forces as last seen and rounded, raids as the struck side saw
// them, never another nation's orders. They return the same orders the player gives. The one war of
// choice they start is a claim pressed through an opening (will/will.ts). Its budget follows its
// footing (will/will.ts react, which also answers a buildup it sees at peace), and its formations'
// postures follow its footing and its wars (will/will.ts stand); the postures then act as they do for
// the player (postures.ts). An AI nation fighting in full also campaigns for what it fights for
// (will/campaign.ts). It offers or accepts peace on current lines when the war can gain it nothing,
// is going badly, or has gone nowhere for longer than its patience (stalemate). Peace is never made on
// the player's behalf, but a government that has just fallen offers every enemy peace, the player's
// included: the will outlives its governments, not their first acts. At peace, a nation arms a
// partner that is at war.
//
// Entering someone else's war starts none, so habits may do it, and every AI nation decides it by
// the same rule (enterWars), weighing what it has at stake (will/stakes.ts). An attack on a nation is
// war with that nation alone: its treaty allies enter at their next review, naming the treaty, and
// fight only in their theatre. A nation in a limited war fights only as its postures and the strikes
// it may fly allow.

import { TALLY, pickForms, type Tally } from './formations';
import { AIM, type AimVerb } from './aims';
import { seedOf } from './beliefs';
import { counterMeasures } from './statecraft';
import { distanceKm } from './laws/shared';
import type { Params } from './rules';
import type { DayReport } from './report';
import type { Arm, Intent, Order } from './orders';
import { plan } from './plans';
import { RAID_DAYS, read, type Reading } from './will/read';
import { BLOCKADE_SHUT, SUE_FORCES, forcesLost, seen, siege, stake } from './will/stakes';
import { REVIEW_DAYS, press, react, stand } from './will/will';
import { aimAgainst, campaign, offCoast } from './will/campaign';
import { COMMIT, KIND, STANCE, type Commit, type State, type World, peopleIn } from './world';

/** What a habit order sends: the formations making up `share` of an arm's forces at a place that are not already on the way. */
const pick = (rd: Reading, r: number, arm: Arm, share = 1) => pickForms(rd.w, rd.intents, rd.o, r, arm, share);

// Every constant below is a guess: judgement about how governments behave, not data.

/** Most orders one review may give, so a nation shifts its forces over weeks, not at once. */
const MAX_ORDERS = 8;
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
export function decide(w: World, t: Tally, intents: readonly Intent[], report: DayReport, P: Params, player: number): Order[] {
  const g = w.geo, s = w.state, O = g.owners.length;
  const orders: Order[] = [];
  for (const ev of report.politics) if (ev.kind === 'lost' || ev.kind === 'toppled' || ev.kind === 'coup') newGovernment(w, ev.owner, player, orders);
  for (let o = 0; o < O; o++) {
    if ((s.day + o) % REVIEW_DAYS !== 0) {
      // At war a nation sets its formations' postures daily: a war begun yesterday is fought today.
      if (o !== player && atWarWithAnyone(s, O, o)) orders.push(...stand(read(w, t, o, report, intents, P)));
      continue;
    }
    // A government brought down by the crisis it is still in seeks peace: it enters no war, raises no
    // war budget, attacks and strikes nothing, and only holds its ground while it sues. For the
    // player's nation this stops only the habits; every order the player gives still goes out.
    const suing = s.fellDay[o] >= 0;
    const rd = read(w, t, o, report, intents, P);
    if (o !== player) orders.push(...declareAim(rd), ...(press(rd)?.orders ?? []));
    if (o !== player) orders.push(...sanctions(w, o), ...counterMeasures(w, o), ...(suing ? [] : [...enterWars(rd), ...react(rd)]), ...stand(rd), ...plan(w, o, report, P));
    if (!atWarWithAnyone(s, O, o)) {
      if (o !== player) orders.push(...aid(rd).slice(0, MAX_ORDERS));
      continue;
    }
    // The player's war is the player's: its formations act only on orders and their postures (postures.ts).
    if (o === player) continue;
    const mine = suing ? [] : campaign(rd);
    // Offers of peace are words, not movements: a busy review never crowds them out.
    const talks: Order[] = [];
    peace(rd, talks, suing);
    orders.push(...talks, ...mine.slice(0, MAX_ORDERS));
  }
  return orders;
}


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
