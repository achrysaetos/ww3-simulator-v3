// What each nation knows of the others. A nation counts its own forces, its allies' and every foreign
// soldier on its own ground exactly. Everything else it knows from looks: it sees its own land, the
// shore across the water from its coast (SHORE_KM) and whatever lies within reach of its forces
// (REACH), its allies and partners see for it, the strikes it flies see
// what they hit, the raids it suffers are tracked back to where they flew from, and open sources give every nation a rough order of battle of the others at the
// start. Each look is stored in the nation's picture (State.picture) with its day and manner, so a
// force that moved after the last look is still believed where it was.
// The map and every AI read foreign forces only through the readers at the bottom of this file.
//
// Every constant is a guess unless its note says otherwise.

import { AIM, LANDING_KM, inClaim } from './aims';
import { distanceKm, sameSide, skyNeighbours, skyReaches } from './laws/shared';
import { isSlot, progress } from './sites';
import { EQUIP, FOOTING, FORM, SITE_BUILDS, STANCE, buildCell, siteBase, type Geography, type State, type World } from './world';
import { KIT } from './kit';
import type { DayReport } from './report';
import { TALLY, TALLY_KINDS, aircraftCarried, forceTotal, forcesAt, heldBy, type Tally, type TallyKind } from './formations';
import type { Intent } from './orders';
import { STREAM, noise } from './noise';

/** How a region was last seen, worst to best. Higher looks overwrite lower ones taken the same day. */
export const LOOK = { none: 0, open: 1, strike: 2, watched: 3, recon: 4, own: 5 } as const;
export type Look = (typeof LOOK)[keyof typeof LOOK];
/** What a sighting counts: troops, ships and planes, then armour, artillery and air defence. */
export const SEEN_KINDS = TALLY_KINDS;
// Local copies: hot loops below read these thousands of times a day, and imported bindings cost a getter each.
const SK = SEEN_KINDS;
/** Foreign owners one region's sighting can hold; with more there, the smallest go uncounted. */
export const SLOTS = 4;

/**
 * Each nation's picture of the others. Watchers are every owner, so AI nations and the player decide
 * on the same rules. A region's sighting is up to SLOTS foreign owners with what each seemed to have.
 */
export interface Picture {
  /** Per watcher x region: the day of its latest look there, and how (LOOK). */
  readonly day: Int32Array;
  readonly how: Uint8Array;
  /** Per watcher x region x SLOTS: the foreign owner seen, or -1; slots fill from the front, largest first. */
  readonly who: Int8Array;
  /** Per watcher x region x SLOTS x SEEN_KINDS: what that owner seemed to have, rounded as the look allows. */
  readonly amount: Float32Array;
  /** Per watcher x site: its condition at the latest look at its region. */
  readonly site: Float32Array;
  /** Per watcher x site: for a site a nation can build, how far its work had got at the latest look, 0 to 1. */
  readonly work: Float32Array;
  /** Per watcher x owner: its missiles as last estimated by intelligence, and the day. */
  readonly stock: Float32Array;
  readonly stockDay: Int32Array;
  /** Per owner: 1 while it keeps its picture day by day (see involved). */
  readonly watching: Uint8Array;
  /**
   * Per watcher x region: the latest raid it saw flown from that region onto the ground, forces or
   * bases of itself, an ally or a partner. The day (-1 for none), the striker, the region struck and
   * the site aimed at (-1 for none).
   */
  readonly raidDay: Int32Array;
  readonly raidBy: Int8Array;
  readonly raidOnto: Int32Array;
  readonly raidSite: Int32Array;
  /**
   * Per watcher x region: the foreign troops and sailors it takes as normal there, -1 before its first
   * close look (patrol, radar or strike) counted them; it then settles toward what it sees while the
   * watcher is not ready toward the holder. What it measures a gathering against (rivalSeen).
   */
  readonly base: Float32Array;
}

/** A raid as the struck side saw it: who flew it, from where, onto where, and the site aimed at or -1. */
export interface Raid {
  readonly by: number;
  readonly from: number;
  readonly onto: number;
  readonly site: number;
}

/** Relative error of a count, by how it was seen. Strike damage assessment is coarser than a patrol's count, and a look flown over the place (lookAt) finer. */
export const ERROR: Readonly<Record<Look, number>> = { 0: 0, 1: 0.3, 2: 0.2, 3: 0.1, 4: 0.05, 5: 0 };
/** Significant figures a count is given to, by how it was seen. */
const FIGURES: Readonly<Record<Look, number>> = { 0: 0, 1: 1, 2: 1, 3: 2, 4: 3, 5: 0 };

/** Days a strike may be planned on a sighting: an army marches a day's distance in hours, a fleet farther. */
export const STRIKE_SEEN_DAYS = 3;
/** Days over which the map fades an old sighting to its faintest. */
export const FADE_DAYS = 30;
/** Days between intelligence estimates of a nation's missiles (spies, budgets, open sources). */
const SPY_DAYS = 60;
/** Links out a nation sees from its land and from each kind of force (troops, ships, planes): radar and patrols. */
const REACH = { land: 1, troops: 1, ships: 2, planes: 2 } as const;
/** How far a nation's coast sees across the water to the shore opposite, by eye and coastal radar: Kinmen watches Xiamen 2 km off, Penghu the Fujian coast. */
const SHORE_KM = 150;

export function createPicture(g: Geography): Picture {
  const R = g.regions.length, O = g.owners.length;
  return {
    day: new Int32Array(O * R).fill(-1),
    how: new Uint8Array(O * R),
    who: new Int8Array(O * R * SLOTS).fill(-1),
    amount: new Float32Array(O * R * SLOTS * SEEN_KINDS),
    site: new Float32Array(O * g.sites.length).fill(1),
    work: new Float32Array(O * g.sites.length),
    stock: new Float32Array(O * O),
    stockDay: new Int32Array(O * O).fill(-1),
    watching: new Uint8Array(O),
    raidDay: new Int32Array(O * R).fill(-1),
    raidBy: new Int8Array(O * R).fill(-1),
    raidOnto: new Int32Array(O * R).fill(-1),
    raidSite: new Int32Array(O * R).fill(-1),
    base: new Float32Array(O * R).fill(-1),
  };
}

// ---------------------------------------------------------------------------------------------
// Looking.

/** Per-day working buffers. They carry nothing from one day to the next. */
interface Scratch {
  /** Per region: bit b set where owner b has forces. */
  readonly present: Uint32Array;
  /** Per owner: bits of the owner and its allies, whose forces it knows exactly. */
  readonly friends: Uint32Array;
  /** Per owner: bits of the owner, its allies and its partners, whose looks it records. */
  readonly sharers: Uint32Array;
  /** Per region: the stamp of the latest markLive call that marked it, and the most links that call has yet to spread from it. */
  readonly stamp: Int32Array;
  readonly reach: Int8Array;
  /** Regions holding each owner's land or forces, as a list per owner (CSR). */
  readonly eyeStart: Int32Array;
  readonly eyes: Int32Array;
  readonly fill: Int32Array;
  /** The regions the latest markLive call marked. */
  readonly marked: Int32Array;
  /** Totals of the owners in the sighting being recorded, by slot. */
  readonly totals: Float64Array;
  /** Where sites start in State.amount. */
  readonly sb: number;
  /** Per owner: 1 where it starts keeping its picture today. */
  readonly fresh: Uint8Array;
  /** Per land region, as a list (CSR): the land across the sea zones on its coast within SHORE_KM. Fixed by the map. */
  readonly shoreStart: Int32Array;
  readonly shores: Int32Array;
  /** The homes off the map, which every nation watches. */
  readonly homes: Int32Array;
  /** Per adjacency entry (Geography.adjLink): the region across the link, or -1 for a home, which looks do not spread into. Fixed by the map. */
  readonly across: Int32Array;
}
const scratches = new WeakMap<Geography, Scratch>();
let stampNext = 1;

function scratchOf(g: Geography): Scratch {
  let sc = scratches.get(g);
  if (!sc) {
    const R = g.regions.length, O = g.owners.length;
    sc = {
      present: new Uint32Array(R), friends: new Uint32Array(O), sharers: new Uint32Array(O), stamp: new Int32Array(R), reach: new Int8Array(R),
      eyeStart: new Int32Array(O + 1), eyes: new Int32Array(R * (O + 1)), fill: new Int32Array(O), marked: new Int32Array(R),
      totals: new Float64Array(SLOTS), sb: siteBase(g), fresh: new Uint8Array(O), ...shoresOf(g),
      homes: Int32Array.from(g.regions.filter((r) => r.kind === 'home').map((r) => r.id)),
      across: acrossOf(g),
    };
    scratches.set(g, sc);
  }
  return sc;
}

function acrossOf(g: Geography): Int32Array {
  const out = new Int32Array(g.adjLink.length);
  for (let r = 0; r < g.regions.length; r++) {
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
      out[k] = g.regions[v].kind === 'home' ? -1 : v;
    }
  }
  return out;
}

/** For each land region, the land on the far side of the sea zones its coast touches, within SHORE_KM. */
function shoresOf(g: Geography): { shoreStart: Int32Array; shores: Int32Array } {
  const R = g.regions.length, start = new Int32Array(R + 1), list: number[] = [];
  const coast = (r: number) => {
    const out: number[] = [];
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]];
      if (l.kind === 'coast') out.push(l.a === r ? l.b : l.a);
    }
    return out;
  };
  for (let r = 0; r < R; r++) {
    if (g.regions[r].kind === 'land') {
      const far = new Set<number>();
      for (const z of coast(r)) for (const u of coast(z)) if (u !== r && distanceKm(g, r, u) <= SHORE_KM) far.add(u);
      list.push(...far);
    }
    start[r + 1] = list.length;
  }
  return { shoreStart: start, shores: Int32Array.from(list) };
}

/** Owner bits present per region, each owner's allies, and each owner's eyes: its land and the regions its forces stand in. */
function survey(g: Geography, s: State, t: Tally, sc: Scratch) {
  const R = g.regions.length, O = g.owners.length, a = t.amount;
  for (let o = 0; o < O; o++) {
    let m = 1 << o;
    let shared = 1 << o;
    for (let b = 0; b < O; b++) {
      if (s.stance[o * O + b] === STANCE.ally) m |= 1 << b;
      if (s.stance[o * O + b] === STANCE.ally || g.partners[o * O + b]) shared |= 1 << b;
    }
    sc.friends[o] = m;
    sc.sharers[o] = shared;
  }
  sc.present.fill(0);
  for (let j = 0; j < t.places; j++) {
    const ro = t.placed[j], c = ro * SK;
    if (a[c] + a[c + 1] + a[c + 2] > 0) sc.present[Math.floor(ro / O)] |= 1 << ro % O;
  }
  sc.eyeStart.fill(0);
  for (let r = 0; r < R; r++) {
    const h = s.holder[r], m = sc.present[r];
    if (h >= 0) sc.eyeStart[h + 1]++;
    if (m) for (let o = 0; o < O; o++) if (o !== h && m & (1 << o)) sc.eyeStart[o + 1]++;
  }
  for (let o = 0; o < O; o++) sc.eyeStart[o + 1] += sc.eyeStart[o];
  for (let o = 0; o < O; o++) sc.fill[o] = sc.eyeStart[o];
  for (let r = 0; r < R; r++) {
    const h = s.holder[r], m = sc.present[r];
    if (h >= 0) sc.eyes[sc.fill[h]++] = r;
    if (m) for (let o = 0; o < O; o++) if (o !== h && m & (1 << o)) sc.eyes[sc.fill[o]++] = r;
  }
}

/**
 * Marks what one nation sees today under a fresh stamp, listing the regions in sc.marked: each eye
 * and every region within REACH links of it, the farthest reach of what stands there, and every home
 * off the map, whose ports and airfields satellites and the press watch. Returns how many regions it marked.
 */
function markLive(g: Geography, s: State, t: Tally, sc: Scratch, o: number): number {
  const stamp = stampNext++, O = g.owners.length, a = t.amount;
  let n = 0;
  for (let i = sc.eyeStart[o]; i < sc.eyeStart[o + 1]; i++) {
    const r = sc.eyes[i], c = (r * O + o) * SK;
    const reach = Math.max(s.holder[r] === o ? REACH.land : 0, a[c] > 0 ? REACH.troops : 0, a[c + 1] > 0 ? REACH.ships : 0, a[c + 2] > 0 ? REACH.planes : 0);
    n = spread(g, sc, stamp, r, reach, n);
    if (s.holder[r] === o) for (let i = sc.shoreStart[r]; i < sc.shoreStart[r + 1]; i++) n = spread(g, sc, stamp, sc.shores[i], 0, n);
  }
  for (const h of sc.homes) n = spread(g, sc, stamp, h, 0, n);
  return n;
}

/** Marks region r and the regions within `reach` links of it, appending new ones to sc.marked from n. */
function spread(g: Geography, sc: Scratch, stamp: number, r: number, reach: number, n: number): number {
  if (sc.stamp[r] !== stamp) { sc.stamp[r] = stamp; sc.marked[n++] = r; } else if (sc.reach[r] >= reach) return n;
  sc.reach[r] = reach;
  if (reach <= 0) return n;
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const v = sc.across[k];
    if (v >= 0) n = spread(g, sc, stamp, v, reach - 1, n);
  }
  return n;
}

/** Per region: own, watched (seen by it, an ally or a partner today), or none. What a nation sees right now, not what it remembers. */
export function sight(w: World, t: Tally, owner: number): Uint8Array {
  const g = w.geo, R = g.regions.length, O = g.owners.length, out = new Uint8Array(R);
  if (owner < 0) return out.fill(LOOK.own);
  const sc = scratchOf(g);
  survey(g, w.state, t, sc);
  for (let j = 0; j < O; j++) {
    if (!(sc.sharers[owner] & (1 << j))) continue;
    const n = markLive(g, w.state, t, sc, j);
    for (let i = 0; i < n; i++) {
      const r = sc.marked[i];
      out[r] = Math.max(out[r], w.state.holder[r] === owner ? LOOK.own : LOOK.watched);
    }
  }
  return out;
}

/** A count rounded to `figures` significant figures, without logarithms so every host rounds alike. */
function roundTo(x: number, figures: number): number {
  if (x <= 0) return 0;
  if (figures <= 0) return x;
  let mag = 1;
  while (mag * 10 <= x) mag *= 10;
  for (let f = 1; f < figures && mag >= 10; f++) mag /= 10;
  return Math.round(x / mag) * mag;
}

/**
 * One look by watcher o at region r: what each foreign owner there has, with the look's error, and the
 * condition of the sites there. A look no better than one already taken today changes nothing.
 */
function record(g: Geography, s: State, t: Tally, sc: Scratch, o: number, r: number, how: Look, day: number) {
  const pic = s.picture, R = g.regions.length, O = g.owners.length, k = o * R + r;
  if (pic.day[k] === day && pic.how[k] >= how) return;
  pic.day[k] = day;
  pic.how[k] = how;
  if (how >= LOOK.strike) {
    const S = g.sites.length, sb = sc.sb;
    for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) pic.site[o * S + i] = Math.round(s.amount[sb + i] * 10) / 10;
    for (let b = 0; b < SITE_BUILDS; b++) {
      const i = g.slots[r * SITE_BUILDS + b];
      if (i < 0) continue;
      pic.site[o * S + i] = Math.round(s.amount[sb + i] * 10) / 10;
      pic.work[o * S + i] = Math.round(s.amount[buildCell(g, r, b)] * 10) / 10;
    }
  }
  const base = k * SLOTS, mask = sc.present[r] & ~sc.friends[o];
  if (!mask && pic.who[base] < 0) return;
  for (let i = 0; i < SLOTS; i++) pic.who[base + i] = -1;
  pic.amount.fill(0, base * SK, (base + SLOTS) * SK);
  if (!mask) return;
  const a = t.amount, err = ERROR[how], fig = FIGURES[how];
  const totals = sc.totals;
  for (let b = 0; b < O; b++) {
    if (!(mask & (1 << b))) continue;
    const f = (r * O + b) * SK, total = forceTotal(t, O, r, b);
    let at = 0;
    while (at < SLOTS && pic.who[base + at] >= 0 && totals[at] >= total) at++;
    if (at >= SLOTS) continue;
    for (let i = SLOTS - 1; i > at; i--) {
      pic.who[base + i] = pic.who[base + i - 1];
      totals[i] = totals[i - 1];
      pic.amount.copyWithin((base + i) * SK, (base + i - 1) * SK, (base + i) * SK);
    }
    pic.who[base + at] = b;
    totals[at] = total;
    const scale = 1 + err * (2 * noise(s.seed, o, r, b, day) - 1), out = (base + at) * SK;
    for (let k = 0; k < SK; k++) pic.amount[out + k] = roundTo(a[f + k] * scale, fig);
  }
}

/** A look by o, recorded the same day by o, its allies and its partners. Nobody records looks at its own ground. */
function see(g: Geography, s: State, t: Tally, sc: Scratch, o: number, r: number, how: Look, day: number) {
  const watching = s.picture.watching, O = g.owners.length, sharers = sc.sharers[o];
  for (let j = 0; j < O; j++) {
    if (!(sharers & (1 << j) && watching[j] && s.holder[r] !== j)) continue;
    record(g, s, t, sc, j, r, how, day);
    if (s.picture.base[j * g.regions.length + r] < 0) firstLook(s.picture, j * g.regions.length + r);
  }
}

/** The foreign troops and sailors a watcher's picture holds in a region (k = watcher x region). */
function seenThere(pic: Picture, k: number): number {
  let x = 0;
  for (let i = k * SLOTS; i < (k + 1) * SLOTS && pic.who[i] >= 0; i++) x += pic.amount[i * SK + TALLY.troops] + pic.amount[i * SK + TALLY.sailors];
  return x;
}

/** Keeps the troops and sailors a watcher's first close look at a region counted there. */
function firstLook(pic: Picture, k: number) {
  pic.base[k] = seenThere(pic, k);
}

/** guess: days over which what a nation sees on a rival's land becomes the normal it measures a gathering against, while it is not ready toward that rival: half a year. */
const BASE_DAYS = 180;

/** A watcher neither ready toward nor quarantining a region's holder takes what it sees there, a little each day, as the new normal: a slow change settles in, a sudden gathering stands out. */
function settle(g: Geography, s: State, o: number) {
  const pic = s.picture, R = g.regions.length, O = g.owners.length;
  for (let r = 0; r < R; r++) {
    const k = o * R + r, h = s.holder[r];
    if (pic.base[k] < 0 || h < 0 || h === o || s.footing[o * O + h] === FOOTING.ready || s.footing[o * O + h] === FOOTING.quarantine) continue;
    pic.base[k] += (seenThere(pic, k) - pic.base[k]) / BASE_DAYS;
  }
}

/** Whether o, an ally or a partner keeps its picture, so that what o sees today is recorded. */
function anyWatching(s: State, sc: Scratch, o: number, O: number): boolean {
  for (let j = 0; j < O; j++) if (sc.sharers[o] & (1 << j) && s.picture.watching[j]) return true;
  return false;
}

/**
 * Whether a nation keeps its picture day by day: one that matters now (tense) or whose ally or partner
 * does. The others' pictures decide nothing, so they are left to the peacetime refresh.
 */
function involved(g: Geography, s: State, o: number, player: number): boolean {
  const O = g.owners.length;
  if (tense(g, s, o, player)) return true;
  for (let b = 0; b < O; b++) if (b !== o && (s.stance[o * O + b] === STANCE.ally || g.partners[o * O + b]) && tense(g, s, b, player)) return true;
  return false;
}

/** The player's nation, and any nation holding an aim, on either side of a claim to land, at war, or at a footing above calm toward anyone. */
function tense(g: Geography, s: State, o: number, player: number): boolean {
  const O = g.owners.length;
  if (o === player || s.aim[o] !== AIM.none || inClaim(g, o)) return true;
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war || s.footing[o * O + b] !== FOOTING.calm) return true;
  return false;
}

/**
 * What peacetime intelligence gives a nation of everyone else's standing forces when it starts to keep
 * its picture: a look from open sources at every region.
 */
function refresh(g: Geography, s: State, t: Tally, sc: Scratch, o: number) {
  const R = g.regions.length, O = g.owners.length;
  for (let r = 0; r < R; r++) if (s.holder[r] !== o) record(g, s, t, sc, o, r, LOOK.open, s.day);
  for (let b = 0; b < O; b++) if (b !== o && g.goods.armed[b]) estimateStock(g, s, s.picture, o, b, s.day);
}

/**
 * Today's looks, taken at the end of the day so tomorrow's decisions read them: what each nation
 * sees, the strikes it flew, where forces sent from a home off the map now stand, and every SPY_DAYS an estimate of each armed nation's missiles. Only
 * nations that keep their picture record looks, their own and their allies' and partners'.
 */
export function look(g: Geography, s: State, t: Tally, intents: readonly Intent[], player: number) {
  const sc = scratchOf(g), O = g.owners.length, day = s.day, pic = s.picture;
  let any = false;
  for (let o = 0; o < O; o++) {
    const now = involved(g, s, o, player) ? 1 : 0;
    if (now && !pic.watching[o]) sc.fresh[o] = 1;
    pic.watching[o] = now;
    any ||= now === 1;
  }
  if (!any) return;
  survey(g, s, t, sc);
  for (let o = 0; o < O; o++) {
    if (!sc.fresh[o]) continue;
    sc.fresh[o] = 0;
    refresh(g, s, t, sc, o);
  }
  for (let o = 0; o < O; o++) {
    if (!anyWatching(s, sc, o, O)) continue;
    const n = markLive(g, s, t, sc, o);
    for (let i = 0; i < n; i++) see(g, s, t, sc, o, sc.marked[i], LOOK.watched, day);
  }
  for (const it of intents) {
    if (it.verb !== 'fly' || it.status !== 'flying') continue;
    see(g, s, t, sc, it.owner, it.path[1], LOOK.strike, day);
    if (it.site >= 0 || strikesAt({ geo: g, state: s }, t, it.owner, it.path[1])) raided(g, s, sc, it, day);
  }
  // Forces that set out from a home are followed by the same satellites and press to where they go.
  for (const it of intents) {
    if (it.verb !== 'move' || (it.status !== 'moving' && it.status !== 'arrived') || g.regions[it.path[0]].kind !== 'home') continue;
    for (const i of it.forms) {
      if (!s.forms.alive[i] || g.regions[s.forms.region[i]].kind === 'home') continue;
      for (let o = 0; o < O; o++) if (pic.watching[o]) see(g, s, t, sc, o, s.forms.region[i], LOOK.open, day);
    }
  }
  for (let o = 0; o < O; o++) {
    if (!pic.watching[o]) continue;
    for (let b = 0; b < O; b++) if (b !== o && g.goods.armed[b] && (day + 7 * o + 3 * b) % SPY_DAYS === 0) estimateStock(g, s, pic, o, b, day);
    settle(g, s, o);
  }
}

/**
 * A raid is seen by those it falls on: the holder of the ground struck, the operator of the site aimed
 * at, every nation with forces there, and whoever shares their looks. Radar tracks it back to where it
 * was flown from.
 */
function raided(g: Geography, s: State, sc: Scratch, it: Intent, day: number) {
  const pic = s.picture, R = g.regions.length, O = g.owners.length, from = it.path[0], onto = it.path[1];
  let struck = sc.present[onto];
  if (s.holder[onto] >= 0) struck |= 1 << s.holder[onto];
  if (it.site >= 0 && g.sites[it.site].operator >= 0) struck |= 1 << g.sites[it.site].operator;
  struck &= ~(1 << it.owner);
  if (!struck) return;
  for (let j = 0; j < O; j++) {
    if (j === it.owner || !pic.watching[j] || !(sc.sharers[j] & struck)) continue;
    const k = j * R + from;
    pic.raidDay[k] = day;
    pic.raidBy[k] = it.owner;
    pic.raidOnto[k] = onto;
    pic.raidSite[k] = it.site;
  }
}

function estimateStock(g: Geography, s: State, pic: Picture, o: number, b: number, day: number) {
  const O = g.owners.length;
  const x = heldBy(g, s, b, FORM.missiles);
  pic.stock[o * O + b] = roundTo(x * (1 + ERROR[LOOK.open] * (2 * noise(s.seed, o, b, STREAM.stock, day) - 1)), 1);
  pic.stockDay[o * O + b] = day;
}

/**
 * A look o flies over r (a `fly` order with `look`): the closest there is, recorded by o, its allies
 * and its partners as every look is. Where they had not looked closely at r before, the normal they
 * measure a gathering against is what open sources gave them, not what the look finds.
 */
export function lookAt(w: World, t: Tally, o: number, r: number) {
  const g = w.geo, s = w.state, R = g.regions.length, O = g.owners.length, pic = s.picture, sc = scratchOf(g);
  watch(w, t, o);
  survey(g, s, t, sc);
  for (let j = 0; j < O; j++) if (sc.sharers[o] & (1 << j) && pic.watching[j] && s.holder[r] !== j && pic.base[j * R + r] < 0) firstLook(pic, j * R + r);
  see(g, s, t, sc, o, r, LOOK.recon, s.day);
}

/**
 * Starts o keeping its picture now, from the peacetime refresh, if it is not already: the player's
 * nation as play begins, and a nation planning a strike. Tomorrow's looks keep it while it is involved.
 */
export function watch(w: World, t: Tally, o: number) {
  const g = w.geo, s = w.state;
  if (o < 0 || s.picture.watching[o]) return;
  const sc = scratchOf(g);
  survey(g, s, t, sc);
  refresh(g, s, t, sc, o);
  s.picture.watching[o] = 1;
}

// ---------------------------------------------------------------------------------------------
// Reading. An observer outside the game (o < 0) sees the truth.

/** Whether o counts b's forces exactly: itself, an ally, or anyone for an outside observer. */
const knowsExactly = (w: World, o: number, b: number) => o < 0 || b === o || w.state.stance[o * w.geo.owners.length + b] === STANCE.ally;

/** The day and manner of o's latest look at region r. It watches its own ground every day. */
export function lastLook(w: World, o: number, r: number): { readonly day: number; readonly how: Look } {
  const s = w.state;
  if (o < 0 || s.holder[r] === o) return { day: s.day, how: LOOK.own };
  const k = o * w.geo.regions.length + r;
  return { day: s.picture.day[k], how: s.picture.how[k] as Look };
}

/** Days since o last looked at region r. */
export const lookAge = (w: World, o: number, r: number) => w.state.day - lastLook(w, o, r).day;

/**
 * What o believes owner b has in region r of one tally kind. Exact for its own and its allies' forces and on its own ground;
 * otherwise as last seen, however long ago.
 */
export function believed(w: World, t: Tally, o: number, r: number, b: number, kind: TallyKind): number {
  const g = w.geo, s = w.state, O = g.owners.length;
  if (knowsExactly(w, o, b) || s.holder[r] === o) return forcesAt(t, O, r, b, kind);
  const base = (o * g.regions.length + r) * SLOTS, pic = s.picture;
  for (let i = 0; i < SLOTS && pic.who[base + i] >= 0; i++) if (pic.who[base + i] === b) return pic.amount[(base + i) * SEEN_KINDS + kind];
  return 0;
}

/** What o believes owner b has in region r, troops, ships and planes together. */
export const believedForces = (w: World, t: Tally, o: number, r: number, b: number) =>
  believed(w, t, o, r, b, TALLY.troops) + believed(w, t, o, r, b, TALLY.sailors) + believed(w, t, o, r, b, TALLY.aircraft);

/** What o believes stands in region r of the nations it is at war with, troops, ships and planes together. */
export function believedEnemies(w: World, t: Tally, o: number, r: number): number {
  const s = w.state, O = w.geo.owners.length;
  let n = 0;
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) n += believedForces(w, t, o, r, b);
  return n;
}

/**
 * Whether a mission o flies over r today strikes, rather than covers its sky: over the land of a nation
 * it is at war with, or wherever it last saw enemy forces. Anywhere else, its own ground, an ally's or
 * empty sea, the wings cover the sky.
 */
export function strikesAt(w: World, t: Tally, o: number, r: number): boolean {
  const h = w.state.holder[r];
  return (h >= 0 && w.state.stance[o * w.geo.owners.length + h] === STANCE.war) || believedEnemies(w, t, o, r) > 0;
}

/**
 * The sky over r as o sees it: its side's weight and its enemies', aircraft times quality and air
 * defence launchers at their air cover. Where the sky was fought over today (DayReport.skyLead), o's
 * pilots saw the outcome, and that split is read, with o's side carrying the report's shares. Elsewhere
 * it is reckoned from the picture as the air fight would: aircraft and launchers at r count whole and
 * those next to it half, o's own wings away on missions count only over their targets, and the enemy's
 * as last seen. `extra` is weight o would add over r, a wing it is thinking of sending; `rival` a nation
 * at peace counted as an enemy, the holder of land o aims at. o's side is its allies and every nation
 * fighting one of its enemies (sameSide), so partners in a war share one sky.
 */
export function skySeen(w: World, t: Tally, report: DayReport, intents: readonly Intent[], o: number, r: number, extra = 0, rival = -1): { readonly ours: number; readonly theirs: number } {
  const g = w.geo, s = w.state, O = g.owners.length, lead = report.skyLead[r];
  const mine = (b: number) => b !== rival && sameSide(s, O, o, b), foe = (b: number) => b === rival || s.stance[o * O + b] === STANCE.war;
  if (lead >= 0 && (mine(lead) || foe(lead))) {
    let total = 0;
    for (let b = 0; b < O; b++) if (mine(b) || foe(b)) total += report.skyAir[r * O + b] + report.skySam[r * O + b];
    const share = mine(lead) ? report.skyShare[r] : 1 - report.skyShare[r];
    return { ours: share * total + extra, theirs: (1 - share) * total };
  }
  const cover = KIT[EQUIP.airDefence].airCover.value;
  const away = new Map<number, number>();
  let ours = extra, theirs = 0;
  for (const it of intents) {
    if (it.owner !== o || it.verb !== 'fly' || it.status !== 'flying') continue;
    const planes = aircraftCarried(g, s, it);
    away.set(it.path[0], (away.get(it.path[0]) ?? 0) + planes);
    if (it.path[1] === r) ours += planes * g.quality[o];
    else if (it.site < 0 && skyReaches(g, it.path[1], r) && !strikesAt(w, t, o, it.path[1])) ours += 0.5 * planes * g.quality[o];
  }
  const add = (x: number, share: number) => {
    for (let b = 0; b < O; b++) {
      if (!mine(b) && !foe(b)) continue;
      let planes = believed(w, t, o, x, b, TALLY.aircraft);
      if (b === o) planes = Math.max(0, planes - (away.get(x) ?? 0));
      const weight = share * g.quality[b] * (planes + cover * believed(w, t, o, x, b, TALLY.airDefence));
      if (mine(b)) ours += weight; else theirs += weight;
    }
  };
  add(r, 1);
  skyNeighbours(g, r, (v) => add(v, 0.5));
  return { ours, theirs };
}

/** guess: the share of its side's weight over a sky a nation puts up to be named as holding it with the side's leader. */
const PARTNER_SHARE = 0.1;

/** The other nations of h's side flying over r today with at least PARTNER_SHARE of the side's weight there, strongest first: who holds a joint sky with h. */
export function skyPartners(w: World, report: DayReport, r: number, h: number): number[] {
  const s = w.state, O = w.geo.owners.length, weight = (b: number) => report.skyAir[r * O + b] + report.skySam[r * O + b];
  const side: number[] = [];
  let total = 0;
  for (let b = 0; b < O; b++) if (sameSide(s, O, h, b) && weight(b) > 0) { side.push(b); total += weight(b); }
  return side.filter((b) => b !== h && weight(b) >= PARTNER_SHARE * total).sort((a, b) => weight(b) - weight(a));
}

/** o's side's share of a sky as seen (skySeen), 0 to 1; a sky nobody flies in is o's. */
export const skyShareSeen = (sky: { readonly ours: number; readonly theirs: number }) => (sky.ours + sky.theirs > 0 ? sky.ours / (sky.ours + sky.theirs) : 1);

/** The raids o has seen within the last `days` days, by the region they were flown from. */
export function raidsSeen(w: World, o: number, days: number): Raid[] {
  const pic = w.state.picture, R = w.geo.regions.length, out: Raid[] = [];
  for (let r = 0, k = o * R; r < R; r++, k++) {
    if (pic.raidDay[k] < 0 || w.state.day - pic.raidDay[k] >= days) continue;
    out.push({ by: pic.raidBy[k], from: r, onto: pic.raidOnto[k], site: pic.raidSite[k] });
  }
  return out;
}

/** A site's condition as o last saw it. */
export function siteSeen(w: World, o: number, site: number): number {
  const g = w.geo, s = w.state, r = g.sites[site].region;
  if (o < 0 || s.holder[r] === o || (g.sites[site].operator >= 0 && knowsExactly(w, o, g.sites[site].operator))) return s.amount[siteBase(g) + site];
  return s.picture.site[o * g.sites.length + site];
}

/** How far the work on a site had got when o last saw it: exact where siteSeen is, and 1 for a site of the snapshot. */
export function workSeen(w: World, o: number, site: number): number {
  const g = w.geo, s = w.state, x = g.sites[site];
  if (!isSlot(x) || o < 0 || s.holder[x.region] === o) return progress(g, s, x);
  return s.picture.work[o * g.sites.length + site];
}

/** A nation's missiles as o last estimated them, and the day, or exact for itself and its allies. */
export function stockSeen(w: World, o: number, b: number): { readonly value: number; readonly day: number } {
  const g = w.geo, s = w.state, O = g.owners.length;
  if (knowsExactly(w, o, b)) return { value: heldBy(g, s, b, FORM.missiles), day: s.day };
  return { value: s.picture.stock[o * O + b], day: s.picture.stockDay[o * O + b] };
}

/**
 * Why o cannot plan a strike on region r, or null. Land held by a nation other than o and its allies
 * is a fixed target any map shows. At sea and on friendly ground the only target is forces, so o must
 * have looked there within STRIKE_SEEN_DAYS.
 */
export function strikeUnseen(w: World, o: number, r: number): string | null {
  const h = w.state.holder[r];
  if (w.geo.regions[r].kind === 'land' && h >= 0 && !knowsExactly(w, o, h)) return null;
  const age = lookAge(w, o, r);
  return age <= STRIKE_SEEN_DAYS ? null : `your nation has not seen ${w.geo.regions[r].name} for ${age > 365 ? 'over a year' : `${age} days`}, so there is nothing to aim at`;
}

/** How sure a nation can be of what it has seen, from how fresh and how close its looks are. */
export type Confidence = 'high' | 'moderate' | 'low';

/** A gathering of a rival's forces across from a nation's land, as that nation has seen it. */
export interface RivalSeen {
  /** The rival's region where its troops and sailors gather. */
  readonly from: number;
  /** The nearest land of the nation it threatens, and that nation: the watcher, or an ally or partner of it. */
  readonly at: number;
  readonly for: number;
  readonly troops: number;
  readonly sailors: number;
  /** The troops and sailors the watcher takes as normal there (Picture.base). */
  readonly before: number;
  /** Days since the look. */
  readonly age: number;
  readonly confidence: Confidence;
}

/**
 * How large a rise over the normal counts, as times the normal and at least so many troops and sailors
 * more. guess: half again and a brigade is a gathering, not a garrison's ebb and flow or a count's
 * error; a quarter and a battalion or two is enough to watch; a tenth keeps a nation watching what it
 * already watches (design will.md 4.6).
 */
export const RISE = { gather: [1.5, 5000], watch: [1.25, 2000], still: [1.1, 2000] } as const;
export type Rise = keyof typeof RISE;
/**
 * guess: beyond sight of the shore, troops cross only on ships, so forces gathered there threaten a
 * landing only with a fleet: at least a landing group's crews, about 20,000 sailors. A garrison grown
 * on an island across the strait is no gathering against the far shore.
 */
const FLEET_MIN = 20_000;
/** guess: looks this fresh, by patrol, radar or better, make a nation sure; up to a month, fairly sure. */
const SURE_DAYS = 7, FAIR_DAYS = 30;

/**
 * Per nation, its rivals' land within LANDING_KM of its home land, each with its nearest home region and
 * whether it lies beyond sight of that shore (SHORE_KM): static, so kept per map.
 */
const across = new WeakMap<Geography, Map<number, readonly (readonly [number, number, boolean])[]>>();

function acrossFrom(g: Geography, of: number): readonly (readonly [number, number, boolean])[] {
  let byNation = across.get(g);
  if (!byNation) across.set(g, (byNation = new Map()));
  let out = byNation.get(of);
  if (out) return out;
  const home = g.regions.filter((x) => x.kind === 'land' && g.homeOwner[x.id] === of).map((x) => x.id);
  const list: (readonly [number, number, boolean])[] = [];
  for (const x of g.regions) {
    if (x.kind !== 'land' || g.homeOwner[x.id] === of) continue;
    let near = -1, km = LANDING_KM;
    for (const h of home) {
      const d = distanceKm(g, x.id, h);
      if (d <= km) { km = d; near = h; }
    }
    if (near >= 0) list.push([x.id, near, km > SHORE_KM]);
  }
  byNation.set(of, (out = list));
  return out;
}

/**
 * What `watcher` reads of rival o gathering against the land of `of` (its own unless it names another):
 * of o's land within a landing's reach of it, the region where the troops and sailors the watcher has
 * seen most exceed the normal it measures them against (Picture.base), by at least `rise` (RISE), and
 * beyond sight of the shore only with a fleet (FLEET_MIN). Except to keep watching what it already
 * watches (rise 'still'), it must also outnumber those standing on the threatened land opposite: more
 * troops facing a strong garrison are a stand-off, not a threat. Null when it has seen none. It reads
 * what it has seen, never o's intent.
 */
export function rivalSeen(w: World, t: Tally, watcher: number, o: number, of = watcher, rise: Rise = 'gather'): RivalSeen | null {
  const s = w.state, R = w.geo.regions.length, pic = s.picture, [times, least] = RISE[rise];
  let best: RivalSeen | null = null, most = 0;
  for (const [r, at, far] of acrossFrom(w.geo, of)) {
    const before = pic.base[watcher * R + r];
    if (s.holder[r] !== o || before < 0) continue;
    const troops = believed(w, t, watcher, r, o, TALLY.troops), sailors = believed(w, t, watcher, r, o, TALLY.sailors);
    if ((far && sailors < FLEET_MIN) || (rise !== 'still' && troops + sailors < defending(w, t, watcher, of, at))) continue;
    const more = troops + sailors - before;
    if (more < least || troops + sailors < times * before || more <= most) continue;
    const look = lastLook(w, watcher, r), age = s.day - look.day;
    most = more;
    best = { from: r, at, for: of, troops, sailors, before, age, confidence: age <= SURE_DAYS && look.how >= LOOK.watched ? 'high' : age <= FAIR_DAYS ? 'moderate' : 'low' };
  }
  return best;
}

/** The troops and sailors of `of` and its allies at r, as the watcher knows them. */
function defending(w: World, t: Tally, watcher: number, of: number, r: number): number {
  const s = w.state, O = w.geo.owners.length;
  let x = 0;
  for (let v = 0; v < O; v++) if (v === of || s.stance[of * O + v] === STANCE.ally) x += believed(w, t, watcher, r, v, TALLY.troops) + believed(w, t, watcher, r, v, TALLY.sailors);
  return x;
}

/** The largest gathering of o's that a watcher keeping its picture has seen against its own land, an ally's or a partner's (rivalSeen). */
export function gathering(w: World, t: Tally, watcher: number, o: number, rise: Rise = 'gather'): RivalSeen | null {
  const g = w.geo, s = w.state, O = g.owners.length;
  if (!s.picture.watching[watcher]) return null;
  let best: RivalSeen | null = null;
  for (let v = 0; v < O; v++) {
    if (v === o || (v !== watcher && s.stance[watcher * O + v] !== STANCE.ally && !g.partners[watcher * O + v])) continue;
    const x = rivalSeen(w, t, watcher, o, v, rise);
    if (x && (!best || x.troops + x.sailors - x.before > best.troops + best.sailors - best.before)) best = x;
  }
  return best;
}
