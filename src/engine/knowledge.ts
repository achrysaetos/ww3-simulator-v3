// What each nation knows of the others. A nation counts its own forces, its allies' and every foreign
// soldier on its own ground exactly. Everything else it knows from looks: radar and patrols over the
// ground next to its land and forces (and further out to sea from ships and coasts, and around its air
// wings), its imaging satellites on a revisit cycle that cloud can spoil, the strikes it flies (which
// see what they hit), what partners share with it, and open sources, which give every nation a rough
// order of battle of the others at the start. Each look is stored in the nation's picture (State.picture)
// with its day and manner, so a force that moved after the last look is still believed where it was.
// The map and every AI read foreign forces only through the readers at the bottom of this file.
//
// Every constant is a guess unless its note says otherwise.

import { monthOf } from './season';
import { isSlot, progress } from './sites';
import { EQUIP_KINDS, FORCE_KINDS, MUNITIONS, SITE_BUILDS, STANCE, buildCell, equipBase, forceBase, munitionKind, cell, seatHolder, siteBase, type Geography, type Label, type Owner, type State, type World } from './world';
import type { Intent } from './orders';

/** How a region was last seen, worst to best. Higher looks overwrite lower ones taken the same day. */
export const LOOK = { none: 0, open: 1, orbit: 2, strike: 3, watched: 4, own: 5 } as const;
export type Look = (typeof LOOK)[keyof typeof LOOK];
/** What a sighting counts: troops, ships and planes, then armour, artillery and air defence. */
export const SEEN_KINDS = FORCE_KINDS + EQUIP_KINDS;
// Local copies: hot loops below read these thousands of times a day, and imported bindings cost a getter each.
const FK = FORCE_KINDS, EK = EQUIP_KINDS, SK = SEEN_KINDS;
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
  /** Per watcher x owner x munition: the stock as last estimated by intelligence, and the day. */
  readonly stock: Float32Array;
  readonly stockDay: Int32Array;
  /** Per owner: 1 while it keeps its picture day by day (see involved). */
  readonly watching: Uint8Array;
}

/** Relative error of a count, by how it was seen. Strike damage assessment and orbit are coarser than a patrol's count. */
const ERROR: Readonly<Record<Look, number>> = { 0: 0, 1: 0.3, 2: 0.25, 3: 0.2, 4: 0.1, 5: 0 };
/** Significant figures a count is given to, by how it was seen. */
const FIGURES: Readonly<Record<Look, number>> = { 0: 0, 1: 1, 2: 1, 3: 1, 4: 2, 5: 0 };

/** Days a strike may be planned on a sighting: an army marches a day's distance in hours, a fleet farther. */
export const STRIKE_SEEN_DAYS = 3;
/** Days over which the map fades an old sighting to its faintest. */
export const FADE_DAYS = 30;
/** Days between intelligence estimates of a nation's munition stocks (spies, budgets, open sources). */
const SPY_DAYS = 60;
/** Share of military imaging passes made by radar satellites, which see through cloud. */
const RADAR_SHARE = 0.5;

interface Revisit { readonly days: number; readonly label: Label; readonly note: string }
/**
 * Days between looks from orbit at any one place in the region, for nations with imaging satellites.
 * Satellites are tasked, not wide-area: the box is about ten million km2, so the revisit is set by
 * how many images a constellation takes a day, not by its orbits. All guesses from constellation
 * sizes in the UCS Satellite Database (2023), recalled.
 */
const REVISIT: Readonly<Record<string, Revisit>> = {
  USA: { days: 2, label: 'guess', note: 'NRO KH-11 and radar satellites plus purchased commercial imagery (Maxar, Planet): the largest tasked capacity' },
  CHN: { days: 2, label: 'guess', note: 'Yaogan series, over 100 satellites, plus Jilin-1 commercial imagery' },
  JPN: { days: 4, label: 'guess', note: 'Information Gathering Satellites, about eight optical and radar' },
  KOR: { days: 5, label: 'guess', note: '425 Project: three to five reconnaissance satellites by 2025' },
  RUS: { days: 6, label: 'guess', note: 'Persona, Bars-M and Kondor-FKA: a handful of satellites over a far larger country' },
  IND: { days: 8, label: 'guess', note: 'Cartosat and RISAT, mostly turned toward its own borders' },
  EUU: { days: 7, label: 'guess', note: 'France CSO, Germany SARah, Italy COSMO-SkyMed, mostly turned elsewhere' },
  PAK: { days: 20, label: 'guess', note: 'PRSS-1, one satellite' },
};
/** Revisit for a nation with satellites the table does not list. */
const REVISIT_DEFAULT = 10;

/** Who passes what it sees to whom: every look it takes, the same day. */
const SHARING: readonly { readonly from: string; readonly to: string; readonly label: Label; readonly note: string }[] = [
  { from: 'USA', to: 'JPN', label: 'sourced', note: 'US-Japan alliance; General Security of Military Information Agreement (2007)' },
  { from: 'JPN', to: 'USA', label: 'sourced', note: 'US-Japan alliance; General Security of Military Information Agreement (2007)' },
  { from: 'USA', to: 'KOR', label: 'sourced', note: 'US-ROK Combined Forces Command (1978)' },
  { from: 'KOR', to: 'USA', label: 'sourced', note: 'US-ROK Combined Forces Command (1978)' },
  { from: 'JPN', to: 'KOR', label: 'sourced', note: 'Japan-Korea GSOMIA (2016, restored 2023); trilateral real-time missile warning data from December 2023' },
  { from: 'KOR', to: 'JPN', label: 'sourced', note: 'Japan-Korea GSOMIA (2016, restored 2023); trilateral real-time missile warning data from December 2023' },
  { from: 'USA', to: 'TWN', label: 'guess', note: 'no treaty; the Taiwan Relations Act (1979) and reported intelligence ties. Whether imagery would flow in a war is a guess' },
  { from: 'RUS', to: 'PRK', label: 'guess', note: 'Comprehensive Strategic Partnership treaty (June 2024) and reported help with satellites; whether imagery flows is a guess' },
];

/**
 * Share of days cloud hides the ground from an optical satellite, by month, north and south of 30N.
 * Guesses: the plum rains (meiyu, baiu, changma) cloud June and July; the dry winter monsoon clears the
 * north; southern China and Taiwan stay cloudier all year.
 */
const CLOUD = {
  north: [0.35, 0.4, 0.45, 0.5, 0.55, 0.7, 0.75, 0.6, 0.5, 0.35, 0.35, 0.35],
  south: [0.6, 0.65, 0.7, 0.65, 0.7, 0.8, 0.65, 0.6, 0.55, 0.45, 0.5, 0.55],
} as const;

/** The intelligence a geography carries: each nation's revisit from orbit (0 for none) and who shares with whom. */
export function intelligence(owners: readonly Owner[]): { revisit: Float64Array; shares: Uint8Array } {
  const O = owners.length, revisit = new Float64Array(O), shares = new Uint8Array(O * O);
  const index = new Map(owners.map((o) => [o.iso, o.id]));
  for (const o of owners) if ((o.facts.imagingSatellites?.value ?? 0) > 0) revisit[o.id] = REVISIT[o.iso]?.days ?? REVISIT_DEFAULT;
  for (const x of SHARING) {
    const a = index.get(x.from), b = index.get(x.to);
    if (a !== undefined && b !== undefined) shares[a * O + b] = 1;
  }
  return { revisit, shares };
}

export function createPicture(g: Geography): Picture {
  const R = g.regions.length, O = g.owners.length;
  return {
    day: new Int32Array(O * R).fill(-1),
    how: new Uint8Array(O * R),
    who: new Int8Array(O * R * SLOTS).fill(-1),
    amount: new Float32Array(O * R * SLOTS * SEEN_KINDS),
    site: new Float32Array(O * g.sites.length).fill(1),
    work: new Float32Array(O * g.sites.length),
    stock: new Float32Array(O * O * MUNITIONS),
    stockDay: new Int32Array(O * O).fill(-1),
    watching: new Uint8Array(O),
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
  /** Per region: the watcher whose live sight last marked it (stamp), and how. */
  readonly stamp: Int32Array;
  readonly live: Uint8Array;
  /** Regions holding each owner's land or forces, as a list per owner (CSR). */
  readonly eyeStart: Int32Array;
  readonly eyes: Int32Array;
  readonly fill: Int32Array;
  /** The regions the latest markLive call marked. */
  readonly marked: Int32Array;
  /** Per owner: the nations it shares its looks with (CSR). */
  readonly shareStart: Int32Array;
  readonly shareTo: Int32Array;
  /** Totals of the owners in the sighting being recorded, by slot. */
  readonly totals: Float64Array;
  /** Where forces, kit and sites start in State.amount. */
  readonly fb: number;
  readonly eb: number;
  readonly sb: number;
  /** Per owner: 1 where it starts keeping its picture today. */
  readonly fresh: Uint8Array;
}
const scratches = new WeakMap<Geography, Scratch>();
let stampNext = 1;

function scratchOf(g: Geography): Scratch {
  let sc = scratches.get(g);
  if (!sc) {
    const R = g.regions.length, O = g.owners.length;
    sc = {
      present: new Uint32Array(R), friends: new Uint32Array(O), stamp: new Int32Array(R), live: new Uint8Array(R),
      eyeStart: new Int32Array(O + 1), eyes: new Int32Array(R * (O + 1)), fill: new Int32Array(O), marked: new Int32Array(R),
      shareStart: new Int32Array(O + 1), shareTo: new Int32Array(O * O), totals: new Float64Array(SLOTS), fb: forceBase(g), eb: equipBase(g), sb: siteBase(g), fresh: new Uint8Array(O),
    };
    for (let o = 0, n = 0; o < O; o++) {
      for (let j = 0; j < O; j++) if (g.shares[o * O + j]) sc.shareTo[n++] = j;
      sc.shareStart[o + 1] = n;
    }
    scratches.set(g, sc);
  }
  return sc;
}

/** Owner bits present per region, each owner's allies, and each owner's eyes: its land and the regions its forces stand in. */
function survey(g: Geography, s: State, sc: Scratch) {
  const R = g.regions.length, O = g.owners.length, a = s.amount, fb = sc.fb;
  for (let o = 0; o < O; o++) {
    let m = 1 << o;
    for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.ally) m |= 1 << b;
    sc.friends[o] = m;
  }
  sc.eyeStart.fill(0);
  for (let r = 0; r < R; r++) {
    let m = 0;
    for (let o = 0, c = fb + r * O * FK; o < O; o++, c += FK) if (a[c] + a[c + 1] + a[c + 2] > 0) m |= 1 << o;
    sc.present[r] = m;
    const h = s.holder[r];
    if (h >= 0) sc.eyeStart[h + 1]++;
    for (let o = 0; o < O; o++) if (o !== h && m & (1 << o)) sc.eyeStart[o + 1]++;
  }
  for (let o = 0; o < O; o++) sc.eyeStart[o + 1] += sc.eyeStart[o];
  for (let o = 0; o < O; o++) sc.fill[o] = sc.eyeStart[o];
  for (let r = 0; r < R; r++) {
    const h = s.holder[r], m = sc.present[r];
    if (h >= 0) sc.eyes[sc.fill[h]++] = r;
    for (let o = 0; o < O; o++) if (o !== h && m & (1 << o)) sc.eyes[sc.fill[o]++] = r;
  }
}

/**
 * Marks what one nation sees today under a fresh stamp, listing the regions in sc.marked: its own
 * land, and from each eye the neighbouring regions; ships and coasts two sea zones out, and air wings
 * two regions out of any kind. Returns how many regions it marked.
 */
function markLive(g: Geography, s: State, sc: Scratch, o: number): number {
  const stamp = stampNext++, O = g.owners.length, fb = sc.fb, regions = g.regions, links = g.links;
  let n = 0;
  for (let i = sc.eyeStart[o]; i < sc.eyeStart[o + 1]; i++) {
    const r = sc.eyes[i];
    if (sc.stamp[r] !== stamp) { sc.stamp[r] = stamp; sc.live[r] = LOOK.watched; sc.marked[n++] = r; }
    if (s.holder[r] === o) sc.live[r] = LOOK.own;
    const planes = s.amount[fb + (r * O + o) * FK + 2] > 0;
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
      if (sc.stamp[v] !== stamp) { sc.stamp[v] = stamp; sc.live[v] = LOOK.watched; sc.marked[n++] = v; }
      const sea = regions[v].kind === 'sea';
      if (!planes && !sea) continue;
      for (let k2 = g.adjStart[v]; k2 < g.adjStart[v + 1]; k2++) {
        const l2 = links[g.adjLink[k2]], u = l2.a === v ? l2.b : l2.a;
        if (sc.stamp[u] === stamp || (!planes && regions[u].kind !== 'sea')) continue;
        sc.stamp[u] = stamp; sc.live[u] = LOOK.watched; sc.marked[n++] = u;
      }
    }
  }
  return n;
}

/** Per region: own, watched (seen by patrols and radar today), or none. What a nation sees right now, not what it remembers. */
export function sight(w: World, owner: number): Uint8Array {
  const g = w.geo, R = g.regions.length, out = new Uint8Array(R);
  if (owner < 0) return out.fill(LOOK.own);
  const sc = scratchOf(g);
  survey(g, w.state, sc);
  const n = markLive(g, w.state, sc, owner);
  for (let i = 0; i < n; i++) out[sc.marked[i]] = sc.live[sc.marked[i]];
  return out;
}

/** A deterministic number in [0, 1) from four integers. */
function hash01(a: number, b: number, c: number, d: number): number {
  let h = Math.imul(a + 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (b + 0x7f4a7c15), 0xc2b2ae35);
  h = Math.imul(h ^ (c + 0x165667b1), 0x27d4eb2f);
  h = Math.imul(h ^ (d + 0x61c88647), 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** A count rounded to `figures` significant figures, without logarithms so every host rounds alike. */
function roundTo(x: number, figures: number): number {
  if (x <= 0) return 0;
  if (figures <= 0) return x;
  let mag = 1;
  while (mag * 10 <= x) mag *= 10;
  if (figures >= 2 && mag >= 10) mag /= 10;
  return Math.round(x / mag) * mag;
}

/**
 * One look by watcher o at region r: what each foreign owner there has, with the look's error, and the
 * condition of the sites there. A look no better than one already taken today changes nothing.
 */
function record(g: Geography, s: State, sc: Scratch, o: number, r: number, how: Look, day: number) {
  const pic = s.picture, R = g.regions.length, O = g.owners.length, k = o * R + r;
  if (pic.day[k] === day && pic.how[k] >= how) return;
  pic.day[k] = day;
  pic.how[k] = how;
  if (how >= LOOK.orbit) {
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
  const a = s.amount, fb = sc.fb, eb = sc.eb, err = ERROR[how], fig = FIGURES[how];
  const totals = sc.totals;
  for (let b = 0; b < O; b++) {
    if (!(mask & (1 << b))) continue;
    const f = fb + (r * O + b) * FK, total = a[f] + a[f + 1] + a[f + 2];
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
    const scale = 1 + err * (2 * hash01(o, r, b, day) - 1), e = eb + (r * O + b) * EK, out = (base + at) * SK;
    for (let f2 = 0; f2 < FK; f2++) pic.amount[out + f2] = roundTo(a[f + f2] * scale, fig);
    for (let e2 = 0; e2 < EK; e2++) pic.amount[out + FK + e2] = roundTo(a[e + e2] * scale, fig);
  }
}

/** A look by o, passed the same day to every watching nation o shares with. Nobody records looks at its own ground. */
function see(g: Geography, s: State, sc: Scratch, o: number, r: number, how: Look, day: number) {
  const watching = s.picture.watching;
  if (watching[o] && s.holder[r] !== o) record(g, s, sc, o, r, how, day);
  for (let i = sc.shareStart[o]; i < sc.shareStart[o + 1]; i++) {
    const j = sc.shareTo[i];
    if (watching[j] && s.holder[r] !== j) record(g, s, sc, j, r, how, day);
  }
}

/** Share of today's passes from orbit that cloud spoils at a latitude. */
function cloudLoss(lat: number, month: number): number {
  return (lat >= 30 ? CLOUD.north : CLOUD.south)[month] * (1 - RADAR_SHARE);
}

/**
 * Whether a nation keeps its picture day by day: the player's nation, and any nation at war or whose
 * ally or partner is. The others' pictures decide nothing, so they are left to the peacetime refresh.
 */
function involved(g: Geography, s: State, o: number, player: number): boolean {
  const O = g.owners.length;
  if (o === player) return true;
  for (let b = 0; b < O; b++) {
    if (s.stance[o * O + b] === STANCE.war) return true;
    if (b === o || (s.stance[o * O + b] !== STANCE.ally && !g.partners[o * O + b])) continue;
    for (let e = 0; e < O; e++) if (s.stance[b * O + e] === STANCE.war) return true;
  }
  return false;
}

/** Whether o has eyes in orbit, its own or a partner's that shares with it. */
function hasOrbit(g: Geography, o: number): boolean {
  const O = g.owners.length;
  if (g.revisit[o] > 0) return true;
  for (let k = 0; k < O; k++) if (g.shares[k * O + o] && g.revisit[k] > 0) return true;
  return false;
}

/**
 * What peacetime intelligence gives a nation of everyone else's standing forces when it starts to keep
 * its picture: a look at every region from orbit where it has eyes there, else from open sources.
 */
function refresh(g: Geography, s: State, sc: Scratch, o: number) {
  const R = g.regions.length, O = g.owners.length, how = hasOrbit(g, o) ? LOOK.orbit : LOOK.open;
  for (let r = 0; r < R; r++) if (s.holder[r] !== o) record(g, s, sc, o, r, how, s.day);
  for (let b = 0; b < O; b++) if (b !== o && g.goods.armed[b]) estimateStock(g, s, s.picture, o, b, s.day);
}

/**
 * Today's looks, taken at the end of the day so tomorrow's decisions read them: patrols and radar over
 * what each nation sees, the strikes it flew, its satellites' passes where cloud allows, and every
 * SPY_DAYS an estimate of each armed nation's munitions. Only nations that keep their picture look.
 */
export function look(g: Geography, s: State, intents: readonly Intent[], player: number) {
  const sc = scratchOf(g), R = g.regions.length, O = g.owners.length, day = s.day, pic = s.picture;
  let any = false;
  for (let o = 0; o < O; o++) {
    const now = involved(g, s, o, player) ? 1 : 0;
    if (now && !pic.watching[o]) sc.fresh[o] = 1;
    pic.watching[o] = now;
    any ||= now === 1;
  }
  if (!any) return;
  survey(g, s, sc);
  for (let o = 0; o < O; o++) {
    if (!sc.fresh[o]) continue;
    sc.fresh[o] = 0;
    refresh(g, s, sc, o);
  }
  for (let o = 0; o < O; o++) {
    if (!pic.watching[o] && sc.shareStart[o] === sc.shareStart[o + 1]) continue;
    const n = markLive(g, s, sc, o);
    for (let i = 0; i < n; i++) if (sc.live[sc.marked[i]] === LOOK.watched) see(g, s, sc, o, sc.marked[i], LOOK.watched, day);
  }
  for (const it of intents) if (it.verb === 'strike' && it.status === 'striking') see(g, s, sc, it.owner, it.path[1], LOOK.strike, day);
  const month = Math.min(11, Math.floor(monthOf(day)));
  for (let o = 0; o < O; o++) {
    const T = g.revisit[o];
    if (T <= 0) continue;
    for (let r = (((-(day + 13 * o)) % T) + T) % T; r < R; r += T) {
      if (hash01(o, r, day, 7) < cloudLoss(g.regions[r].lat, month)) continue;
      see(g, s, sc, o, r, LOOK.orbit, day);
    }
  }
  for (let o = 0; o < O; o++) {
    if (!pic.watching[o]) continue;
    for (let b = 0; b < O; b++) if (b !== o && g.goods.armed[b] && (day + 7 * o + 3 * b) % SPY_DAYS === 0) estimateStock(g, s, pic, o, b, day);
  }
}

function estimateStock(g: Geography, s: State, pic: Picture, o: number, b: number, day: number) {
  const O = g.owners.length;
  for (let m = 0; m < MUNITIONS; m++) {
    const x = s.amount[cell(seatHolder(g, b), munitionKind(m))];
    pic.stock[(o * O + b) * MUNITIONS + m] = roundTo(x * (1 + ERROR[LOOK.open] * (2 * hash01(o, b, m, day) - 1)), 1);
  }
  pic.stockDay[o * O + b] = day;
}

/**
 * Starts o keeping its picture now, from the peacetime refresh, if it is not already: the player's
 * nation as play begins, and a nation planning a strike. Tomorrow's looks keep it while it is involved.
 */
export function watch(w: World, o: number) {
  const g = w.geo, s = w.state;
  if (o < 0 || s.picture.watching[o]) return;
  const sc = scratchOf(g);
  survey(g, s, sc);
  refresh(g, s, sc, o);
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
 * What o believes owner b has in region r: kind 0-2 the forces (troops, ships, planes), 3-5 the kit
 * (armour, artillery, air defence). Exact for its own and its allies' forces and on its own ground;
 * otherwise as last seen, however long ago.
 */
export function believed(w: World, o: number, r: number, b: number, kind: number): number {
  const g = w.geo, s = w.state, O = g.owners.length;
  if (knowsExactly(w, o, b) || s.holder[r] === o) {
    return kind < FORCE_KINDS ? s.amount[forceBase(g) + (r * O + b) * FORCE_KINDS + kind] : s.amount[equipBase(g) + (r * O + b) * EQUIP_KINDS + kind - FORCE_KINDS];
  }
  const base = (o * g.regions.length + r) * SLOTS, pic = s.picture;
  for (let i = 0; i < SLOTS && pic.who[base + i] >= 0; i++) if (pic.who[base + i] === b) return pic.amount[(base + i) * SEEN_KINDS + kind];
  return 0;
}

/** What o believes owner b has in region r, troops, ships and planes together. */
export const believedForces = (w: World, o: number, r: number, b: number) => believed(w, o, r, b, 0) + believed(w, o, r, b, 1) + believed(w, o, r, b, 2);

/** What o believes stands in region r of the nations it is at war with, troops, ships and planes together. */
export function believedEnemies(w: World, o: number, r: number): number {
  const s = w.state, O = w.geo.owners.length;
  let t = 0;
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) t += believedForces(w, o, r, b);
  return t;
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

/** A nation's munition stock as o last estimated it, and the day, or exact for itself and its allies. */
export function stockSeen(w: World, o: number, b: number, m: number): { readonly value: number; readonly day: number } {
  const g = w.geo, s = w.state, O = g.owners.length;
  if (knowsExactly(w, o, b)) return { value: s.amount[cell(seatHolder(g, b), munitionKind(m))], day: s.day };
  return { value: s.picture.stock[(o * O + b) * MUNITIONS + m], day: s.picture.stockDay[o * O + b] };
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
