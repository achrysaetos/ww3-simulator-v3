// Postures: what a formation does when no order says otherwise. Each arm has two, the first its
// default: an army holds or counter-attacks, a fleet stays in port or patrols, an air wing defends or
// supports the troops fighting. A posture never acts by itself. Each day `standing` turns the postures
// of a nation at war into ordinary orders (origin 'posture'), read from its picture, which `issue`
// handles like any other and the map draws. So nothing moves or fires unless an order or a posture
// shown on its token says so, for the player and every AI nation alike.

import { FORCE, FORM, MAX_FORMATIONS, STANCE, formCell, type Geography, type State, type World } from './world';
import { START_READINESS, TALLY, TALLY_KINDS, peopleOf, type Formations, type Tally, type TallyKind } from './formations';
import { distanceKm, fightingWeight, friendly, landStrength } from './laws/shared';
import { read, type Reading } from './will/read';
import type { Params } from './rules';
import type { DayReport } from './report';
import { REST_BACK, REST_DAYS, restingOf, type FormRef, type Intent, type Order } from './orders';

/** Per arm (FORCE order: army, fleet, air), its postures; the first is every formation's default. */
export const POSTURES = [['hold', 'counter'], ['port', 'patrol'], ['defend', 'support']] as const;
export type PostureName = (typeof POSTURES)[number][number];

export const postureOf = (f: Formations, i: number): PostureName => POSTURES[f.arm[i]][f.posture[i]];
/** Its index among the arm's postures, or -1 where the arm has no such posture. */
export const postureIndex = (arm: number, name: PostureName) => (POSTURES[arm] as readonly string[]).indexOf(name);

/** What each posture does, in the words the token's toast uses. */
export const POSTURE_SAYS: Record<PostureName, string> = {
  hold: 'holds where it stands',
  counter: 'counter-attacks enemy troops next to it on its side\'s ground, or on its nation\'s land they took, when they look weaker',
  port: 'stays in port and lends its ships to orders sailing from there',
  patrol: 'goes after enemy warships in its waters and the next when it looks a match for them',
  defend: 'defends the skies over its base and strikes nothing',
  support: 'strikes the enemy in battles its side fights within reach',
};

/**
 * guess: how many times its troops, as seen, a counter-attack wants to gather against the enemy it
 * attacks. Half or less is "weaker" by a margin a commander would trust; the habit it replaced used 2.
 */
const COUNTER_ODDS = 2;

/**
 * Odds in troops, the way commanders' rules of thumb count them, as odds in fighting strength as
 * battles weigh it: the defender's edge on its own ground is already in the strength it is reckoned
 * at (laws/shared strengthOf), so 3:1 in troops is 2:1 in strength.
 */
export const inStrength = (P: Params, odds: number) => odds / P.defenderBonus;

/**
 * Forces as o reckons them, by owner: troops and kit, and readiness weighed by troops. Its own and
 * its allies' it knows exactly, an enemy's as last seen; a foreign force's readiness, which it cannot
 * see, it takes as a new formation's. `strength` weighs them as a battle in one region would.
 */
export class Force {
  private readonly by = new Map<number, { a: Float64Array; ready: number }>();
  constructor(readonly rd: Reading) {}

  private of(b: number) {
    let x = this.by.get(b);
    if (!x) this.by.set(b, (x = { a: new Float64Array(TALLY_KINDS), ready: 0 }));
    return x;
  }

  /** `share` of b's troops and kit standing in region n. */
  region(b: number, n: number, share: number): this {
    const x = this.of(b), rd = this.rd;
    for (let k = 0; k < TALLY_KINDS; k++) if (k !== TALLY.sailors && k !== TALLY.aircraft) x.a[k] += share * rd.forces(b, n, k as TallyKind);
    x.ready += share * rd.forces(b, n, TALLY.troops) * (b === rd.o ? rd.readiness(n) : START_READINESS);
    return this;
  }

  /** o's own formations, whole. */
  forms(slots: readonly number[]): this {
    const g = this.rd.w.geo, s = this.rd.w.state, x = this.of(this.rd.o);
    for (const i of slots) {
      const p = peopleOf(g, s, i);
      x.a[TALLY.troops] += p;
      x.a[TALLY.armour] += s.amount[formCell(g, i, FORM.armour)];
      x.a[TALLY.artillery] += s.amount[formCell(g, i, FORM.artillery)];
      x.a[TALLY.airDefence] += s.amount[formCell(g, i, FORM.airDefence)];
      x.ready += p * s.forms.readiness[i];
    }
    return this;
  }

  get troops(): number {
    let n = 0;
    for (const x of this.by.values()) n += x.a[TALLY.troops];
    return n;
  }

  /** Their readiness, weighed by troops. */
  get readiness(): number {
    let n = 0, r = 0;
    for (const x of this.by.values()) { n += x.a[TALLY.troops]; r += x.ready; }
    return n > 0 ? r / n : 0;
  }

  /**
   * What they would fight with in region r, by the battle's own weighing (laws/shared strengthOf):
   * attacking, or holding it; with `troops`, as if the force were scaled to that many, kit and all.
   */
  strength(r: number, troops = this.troops, holding = false): number {
    const g = this.rd.w.geo, scale = this.troops > 0 ? troops / this.troops : 0, a = new Float64Array(TALLY_KINDS);
    let str = 0;
    for (const [b, x] of [...this.by].sort((p, q) => p[0] - q[0])) {
      if (x.a[TALLY.troops] <= 0) continue;
      for (let k = 0; k < TALLY_KINDS; k++) a[k] = x.a[k] * scale;
      str += landStrength(g, this.rd.P, r, a, g.quality[b] * (x.ready / x.a[TALLY.troops]), holding);
    }
    return str;
  }
}

/** The given owners' troops in region r as o has seen them. */
export function seenAt(rd: Reading, owners: readonly number[], r: number): Force {
  const f = new Force(rd);
  for (const b of owners) f.region(b, r, 1);
  return f;
}

/** guess: a patrol sails at enemy warships it matches, as seen, one for one. */
const PATROL_ODDS = 1;

/**
 * The standing orders o's postures give today: counter-attacks from ground next to enemy troops on
 * its side's land or on its own land the enemy took, patrols at enemy warships in the next waters,
 * and strikes in support of yesterday's battles. Only a nation at war has any, and none while a
 * fallen government sues for peace (laws/politics). A formation already on a live order is left to
 * it. A support strike whose battle has ended is stood down by restating the posture, which ends the
 * orders it gave.
 */
export function standing(w: World, t: Tally, P: Params, intents: readonly Intent[], report: DayReport, o: number): Order[] {
  const g = w.geo, s = w.state, f = s.forms, O = g.owners.length;
  const out = [...evacuations(w, intents, report, o), ...rejoin(w, intents, o)];
  let war = false;
  for (let b = 0; b < O && !war; b++) war = s.stance[o * O + b] === STANCE.war;
  if (!war || s.fellDay[o] >= 0) return out;
  const rd = read(w, t, o, report, intents, P);
  const busy = new Set<number>(), flying = new Set<number>();
  for (const it of rd.intents) {
    if (it.status === 'flying') flying.add(it.path[0]);
    if (it.status !== 'moving') continue;
    for (const i of it.forms) busy.add(i);
    for (const r of it.split) busy.add(r.slot);
  }
  for (const i of restingOf(s, rd.intents).keys()) busy.add(i);
  const by: number[][][] = [[], [], []];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== o || f.posture[i] === 0 || busy.has(i)) continue;
    (by[f.arm[i]][f.region[i]] ??= []).push(i);
  }
  counter(rd, by[FORCE.troops], out);
  patrol(rd, by[FORCE.ships], out);
  support(rd, by[FORCE.planes], flying, out);
  return out;
}

/**
 * Evacuation: troops aboard o's fleets at sea that no order is taking anywhere (yesterday's beaten
 * landings, and any left aboard), sail home with the fleet that carries them, to the port its landing
 * sailed from or else the nearest port o holds. So do the ships of a landing beaten off at sea with
 * nobody left aboard, and the lift of a landing that has ended anywhere off o's own land, to fetch the
 * next wave. Every nation's, at war or not, so nobody stays at sea.
 */
function evacuations(w: World, intents: readonly Intent[], report: DayReport, o: number): Order[] {
  const g = w.geo, f = w.state.forms, carried = new Set<number>();
  for (const it of intents) if (it.owner === o && it.status === 'moving') for (const i of it.forms) carried.add(i);
  const sailing = new Set(carried);
  for (const e of report.evacuations) if (e.owner === o) for (const i of e.forms) carried.delete(i);
  const aboard = new Map<number, number[]>();
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    const k = f.aboard[i];
    if (k < 0 || !f.alive[i] || f.owner[i] !== o || carried.has(i) || g.regions[f.region[i]].kind !== 'sea') continue;
    aboard.set(k, [...(aboard.get(k) ?? []), i]);
  }
  const last = new Map<number, Intent>();
  for (const it of intents) if (it.owner === o) for (const i of it.forms) last.set(i, it);
  for (const [i, it] of last) {
    if (it.beach < 0 || it.status === 'moving' || !f.alive[i] || f.owner[i] !== o || f.arm[i] !== FORCE.ships) continue;
    const at = f.region[i], sea = g.regions[at].kind === 'sea', lift = w.state.amount[formCell(g, i, FORM.lift)] > 0;
    if (((sea && it.status === 'impossible') || (lift && (sea || g.homeOwner[at] !== o))) && !aboard.has(i)) aboard.set(i, []);
  }
  const out: Order[] = [];
  for (const [fleet, troops] of aboard) {
    // A fleet on an order sails it.
    if (sailing.has(fleet)) continue;
    const home = homePort(w, intents, o, fleet);
    if (home >= 0) out.push({ owner: o, origin: 'posture', act: { verb: 'move', forms: refs(f, [...troops, fleet]), to: home } });
  }
  return out;
}

/**
 * Formations of o that have rested, back to REST_BACK or out for REST_DAYS, go back to where their rest
 * order set out from while their side still holds it, under that order's origin. Every nation's, at
 * war or not; the move it gives is their latest order, so it is given once.
 */
function rejoin(w: World, intents: readonly Intent[], o: number): Order[] {
  const s = w.state, f = s.forms, O = w.geo.owners.length, latest = new Map<number, Intent>();
  for (const it of intents) if (it.owner === o && (it.status === 'moving' || it.status === 'arrived')) for (const i of it.forms) latest.set(i, it);
  const back = new Map<Intent, number[]>();
  for (const [i, it] of latest) {
    const from = it.path[0], h = s.holder[from];
    if (!it.rest || it.status !== 'arrived' || it.path.length < 2 || !f.alive[i] || f.region[i] !== it.path[it.path.length - 1]) continue;
    if (f.readiness[i] < REST_BACK && s.day - it.issuedDay <= REST_DAYS) continue;
    if (h < 0 || !friendly(s, O, o, h)) continue;
    back.set(it, [...(back.get(it) ?? []), i]);
  }
  return [...back].map(([it, slots]) => ({ owner: o, origin: it.origin, act: { verb: 'move', forms: refs(f, slots), to: it.path[0] } }));
}

/** Where o's fleet takes troops it carries home: back to the port its last landing sailed from, or else the nearest port o holds. */
export function homePort(w: World, intents: readonly Intent[], o: number, fleet: number): number {
  const g = w.geo, it = [...intents].reverse().find((x) => x.owner === o && x.beach >= 0 && x.forms.includes(fleet));
  const port = it ? it.path[it.path.findIndex((r) => g.regions[r].kind === 'sea') - 1] : undefined;
  return port !== undefined && w.state.holder[port] === o && g.regions[port].ports > 0 ? port : nearestPort(w, o, w.state.forms.region[fleet]);
}

const refs = (f: Formations, slots: readonly number[]): FormRef[] => slots.map((i) => ({ slot: i, gen: f.gen[i] }));
const people = (rd: Reading, slots: readonly number[]) => slots.reduce((a, i) => a + peopleOf(rd.w.geo, rd.w.state, i), 0);

/** The nations o is at war with. */
const enemiesOf = (s: State, O: number, o: number) => Array.from({ length: O }, (_, b) => b).filter((b) => s.stance[o * O + b] === STANCE.war);

/** Enemy fighting weight in r as o last saw it. */
function enemyAt(rd: Reading, enemies: readonly number[], r: number): { weight: number; troops: number; sailors: number } {
  const g = rd.w.geo;
  let weight = 0, troops = 0, sailors = 0;
  for (const b of enemies) {
    const tr = rd.forces(b, r, TALLY.troops), sa = rd.forces(b, r, TALLY.sailors);
    weight += fightingWeight(g, rd.P, r, tr, sa, rd.forces(b, r, TALLY.aircraft));
    troops += tr;
    sailors += sa;
  }
  return { weight, troops, sailors };
}

function neighbours(g: Geography, r: number, fn: (n: number, link: number) => void) {
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
    if (g.regions[v].kind !== 'home') fn(v, g.adjLink[k]);
  }
}

/**
 * Counter: where enemy troops, as seen, stand on its side's ground, or hold land of its own nation,
 * the counter formations on its side's ground next to it, over land, attack together when the
 * strength they would fight with there reaches COUNTER_ODDS against them: as many of them, the biggest
 * first, as reach those odds. Those already facing an enemy where they stand fight there instead.
 */
function counter(rd: Reading, at: readonly number[][], out: Order[]) {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length, enemies = enemiesOf(s, O, o);
  const used = new Set<number>();
  for (let n = 0; n < g.regions.length; n++) {
    if (g.regions[n].kind !== 'land') continue;
    const h = s.holder[n], ours = h >= 0 && friendly(s, O, o, h), lost = g.homeOwner[n] === o && h >= 0 && enemies.includes(h);
    if (!ours && !lost) continue;
    const enemy = enemyAt(rd, enemies, n);
    if (ours && enemy.troops < 1) continue;
    const from: number[] = [], force = new Force(rd);
    neighbours(g, n, (m, link) => {
      const here = at[m];
      if (!here || used.has(m) || g.links[link].kind !== 'land' || s.holder[m] < 0 || !friendly(s, O, o, s.holder[m]) || enemyAt(rd, enemies, m).troops >= 1) return;
      from.push(m);
      force.forms(here);
    });
    const want = inStrength(rd.P, COUNTER_ODDS) * Math.max(seenAt(rd, enemies, n).strength(n, undefined, !ours), 1);
    if (!from.length || force.strength(n) < want) continue;
    // As many formations go as reach the odds, the biggest first; the rest stay where they stand.
    const sent = new Force(rd), go = new Map<number, number[]>();
    const each = from.flatMap((m) => at[m].map((i) => ({ m, i }))).sort((a, b) => peopleOf(g, s, b.i) - peopleOf(g, s, a.i) || a.i - b.i);
    for (const { m, i } of each) {
      if (sent.troops > 0 && sent.strength(n) >= want) break;
      sent.forms([i]);
      go.set(m, [...(go.get(m) ?? []), i]);
    }
    for (const m of from) {
      used.add(m);
      const forms = go.get(m);
      if (forms) out.push({ owner: o, origin: 'posture', act: { verb: ours ? 'move' : 'take', forms: refs(s.forms, forms), to: n } });
    }
  }
}

/**
 * Patrol: the patrol fleets standing in one place sail together at the strongest enemy squadron seen
 * in the next waters that they match PATROL_ODDS to one by fighting weight, where the enemy does not
 * hold the sky as seen (Reading.sky). A patrol already at sea fights an enemy squadron there on the same odds,
 * and otherwise makes for the nearest port its side holds.
 */
function patrol(rd: Reading, at: readonly number[][], out: Order[]) {
  const { w, o, P } = rd, g = w.geo, s = w.state, enemies = enemiesOf(s, g.owners.length, o);
  // A squadron under an enemy sky is a fight with the enemy's air force too.
  const fair = (z: number, own: number) => own >= PATROL_ODDS * enemyAt(rd, enemies, z).weight && rd.sky(z) > 1 - P.skyHold;
  for (let r = 0; r < at.length; r++) {
    const here = at[r];
    if (!here) continue;
    const own = P.shipWeight * people(rd, here);
    if (g.regions[r].kind === 'sea' && enemyAt(rd, enemies, r).sailors >= 1) {
      const port = fair(r, own) ? -1 : nearestPort(w, o, r);
      if (port >= 0) out.push({ owner: o, origin: 'posture', act: { verb: 'move', forms: refs(s.forms, here), to: port } });
      continue;
    }
    let best = -1, most = 0;
    neighbours(g, r, (z) => {
      if (g.regions[z].kind !== 'sea') return;
      const seen = enemyAt(rd, enemies, z).sailors;
      if (seen >= 1 && seen > most && fair(z, own)) { most = seen; best = z; }
    });
    if (best >= 0) out.push({ owner: o, origin: 'posture', act: { verb: 'move', forms: refs(s.forms, here), to: best } });
  }
}

/** The port o holds nearest to r, on its own land if it holds one there, or -1. */
function nearestPort(w: World, o: number, r: number): number {
  const g = w.geo, s = w.state;
  let best = -1, km = Infinity, home = false;
  for (const x of g.regions) {
    if (x.kind !== 'land' || x.ports <= 0 || s.holder[x.id] !== o) continue;
    const d = distanceKm(g, r, x.id), own = g.homeOwner[x.id] === o;
    if ((own && !home) || (own === home && d < km)) { km = d; best = x.id; home = own; }
  }
  return best;
}

/**
 * Support: the support wings at one base strike, from the picture, the enemy in the biggest of
 * yesterday's battles that its side fought within reach, where its side would hold at least half the
 * sky with them over it, as seen. Once no battle its side fights stands where a support strike is flying, the posture is
 * restated for the wings flying it, which ends the strike.
 */
function support(rd: Reading, at: readonly number[][], flying: ReadonlySet<number>, out: Order[]) {
  const { w, o, P } = rd, g = w.geo, s = w.state, O = g.owners.length, enemies = enemiesOf(s, O, o);
  const fights = rd.report.battles.filter((b) => b.sides.some((x) => friendly(s, O, o, x)) && b.sides.some((x) => enemies.includes(x)) && !rd.strikeUnseen(b.region));
  const fought = new Set(fights.map((b) => b.region));
  for (const it of rd.intents) {
    if (it.origin !== 'posture' || it.status !== 'flying' || fought.has(it.path[1])) continue;
    if (it.forms.length) out.push({ owner: o, origin: 'posture', act: { verb: 'posture', forms: refs(s.forms, it.forms), posture: 'support' } });
  }
  for (let r = 0; r < at.length; r++) {
    const here = at[r];
    if (!here || flying.has(r) || !canFlyFrom(g, s, o, r)) continue;
    const planes = here.reduce((a, i) => a + s.amount[formCell(g, i, FORM.aircraft)], 0) * g.quality[o];
    let best = -1, most = 0;
    for (const b of fights) {
      if (distanceKm(g, r, b.region) > P.airRangeKm || rd.sky(b.region, planes) < 1 / 2) continue;
      const e = enemyAt(rd, enemies, b.region).weight;
      if (e > most) { most = e; best = b.region; }
    }
    if (best >= 0) out.push({ owner: o, origin: 'posture', act: { verb: 'fly', forms: refs(s.forms, here), to: best } });
  }
}

/**
 * Where o's air wings may fly from: its own land, the sea (a carrier, or Guam's wing), and an ally's
 * land once that ally is at war with one of its enemies too. An ally at peace has not let its bases
 * be used: the US flies combat missions from Japan only after consultation (1960 exchange of notes).
 */
export function canFlyFrom(g: Geography, s: State, o: number, r: number): boolean {
  const h = s.holder[r], O = g.owners.length;
  if (g.regions[r].kind === 'sea' || h === o) return true;
  if (h < 0 || s.stance[o * O + h] !== STANCE.ally) return false;
  for (let e = 0; e < O; e++) if (s.stance[o * O + e] === STANCE.war && s.stance[h * O + e] === STANCE.war) return true;
  return false;
}
