// The world as one body per nation: national stocks, forces at exact points, and the laws that move them.
// Every number below is a guess unless its comment says sourced or measured.

import theatre from './theatre.json';
import { OWNER_CODE, buildGround, cellOf, centreOf, dist, nearestCell, project, roughCost, route, CELL, GW, GH, type Ground, type Pt } from './geo';
import type { Kit } from '../../../src/ui/kit';

export type Side = 'CHN' | 'TWN' | 'USA';
export type Arm = 'army' | 'fleet' | 'air';
export type Verb = 'move' | 'attack' | 'land' | 'blockade' | 'patrol' | 'cover';
export type Phase = 'idle' | 'march' | 'embark' | 'afloat' | 'landing' | 'offmap';
export type Demand = 'talks' | 'surrender';

export interface Order { verb: Verb; to: Pt; target: number }

type Leg =
  | { kind: 'go'; medium: 'land' | 'sea' | 'air'; path: Pt[] }
  | { kind: 'embark'; hours: number }
  | { kind: 'landing'; hours: number; beach: Pt };

export interface Unit {
  id: number; side: Side; arm: Arm; name: string; kit: Kit; role: 'line' | 'coastal' | 'guard';
  x: number; y: number; px: number; py: number;
  men0: number; crew0: number; frac: number; power0: number;
  folded: string[]; label: string; source: string;
  home: Pt; range: number;
  orders: Order[]; legs: Leg[]; posture: Verb | 'hold';
  phase: Phase; timer: number; waitingLift: boolean;
  supply: number; engaged: boolean; enterHours: number; lift: number;
  seen: { x: number; y: number; t: number } | null; visible: boolean;
  dead: boolean; replanAt: number;
}

export interface Key { name: string; x: number; y: number; weight: number; holder: Side; kinds: string[] }
export interface Lane { name: string; x: number; y: number; share: number; closed: boolean }
export interface Line { t: number; text: string; big: boolean }

export interface Nation { will: number; casualties: number }

export interface State {
  t: number;
  units: Unit[];
  nat: Record<Side, Nation>;
  war: { TWN: boolean; USA: boolean };
  lng: number;
  lanes: Lane[];
  keys: Key[];
  demand: Demand | null;
  liftPool: number; liftTotal: number; liftBack: { men: number; at: number }[];
  chronicle: Line[];
  headline: Line | null;
  over: { text: string; winner: Side } | null;
  crisisAt: number;
  warAt: number;
  ashoreSince: number;
  usEscort: boolean; usWithdrawn: boolean;
  beaches: Pt[];
  front: Float32Array;
  contact: number;
  strain: number;
}

export const START = Date.UTC(2025, 0, 1, 6);
/** Sub-step of the clock in game hours: fixed, so the same orders give the same world. */
export const DT = 1 / 16;

/** km/h on flat ground, open water and in the air (guess: a brigade's road march averaged over halts; 16 knots; cruise). */
const SPEED = { army: 12, fleet: 30, afloat: 20, air: 700 };
/** Reach in km at which forces fight (guess: direct fire and organic artillery; anti-ship missiles cut short for a readable map). */
const REACH = { land: 15, beach: 20, coastal: 60, naval: 80 };
/** Radius in km an air wing covers around its point (guess). */
export const COVER_R = 100;
/** Share of a target's strength lost per hour per unit of attacking power over the target's own (guess, tuned so even brigades grind for three or four days). */
const K = { land: 0.008, beach: 0.016, coastal: 0.015, naval: 0.008, navalLift: 0.015, airAir: 0.015, airGround: 0.002, airSea: 0.003 };
/** A formation below this share of its strength breaks and leaves the map (guess). */
const BREAK = 0.3;
/** Hours to load at a port and to come ashore (guess). */
const EMBARK_H = 6, LAND_H = 4;
/** sourced, rounded: Taiwan holds about 11 days of LNG (widely reported, e.g. Reuters 2022). */
export const LNG_DAYS = 11;
/** Taiwan's will at peace and China's, on a 0 to 100 scale (guess). */
const WILL0 = { TWN: 60, CHN: 50, USA: 60 };
/** Where Taiwan's will gives way, per demand (guess: talks are an easier yes than surrender). */
export const YIELD_AT: Record<Demand, number> = { talks: 25, surrender: 0 };

const KIT_ARMY = (armour: number, people: number): Kit => (armour / Math.max(1, people) > 0.02 ? 'tank' : 'ifv');

export function sideOf(owner: string): Side { return owner as Side; }

interface Raw {
  owner: string; arm: string; name: string; people?: number; armour?: number; artillery?: number; airDefence?: number;
  aircraft?: number; warships?: number; lift?: number; hulls?: number; lon?: number; lat?: number; enterHours?: number;
  role?: string; folded?: string[]; label: string; source: string;
}

/** Combat power per formation (guess): soldiers in thousands, tanks by 25 and guns by 15; a warship each, a white hull at 0.15; aircraft by 5. */
function powerOf(u: Raw): number {
  if (u.role === 'coastal') return 8;
  if (u.arm === 'army') return (u.people ?? 0) / 1000 + (u.armour ?? 0) / 25 + (u.artillery ?? 0) / 15;
  if (u.arm === 'fleet') return (u.warships ?? 0) + (u.hulls ?? 0) * 0.15 + (u.aircraft ?? 0) / 15;
  return (u.aircraft ?? 0) / 5;
}

function kitOf(u: Raw): Kit {
  if (u.role === 'coastal') return 'rocket';
  if (u.arm === 'air') return 'jet';
  if (u.arm === 'fleet') return u.aircraft ? 'carrier' : /Landing|Amphibious/.test(u.name) ? 'amphib' : 'ship';
  if (/Amphibious|Marine/.test(u.name)) return 'amphib';
  return KIT_ARMY(u.armour ?? 0, u.people ?? 1);
}

/** Combat radius in km of an air wing (guess: fighters 900, army helicopters 250, US carrier-and-tanker wings 1,000). */
const rangeOf = (u: Raw) => (u.arm !== 'air' ? 0 : /Army Aviation|Aviation Brigade/.test(u.name) ? 250 : u.owner === 'USA' ? 1000 : 900);

/** The people a formation's losses kill or wound (guess): all of an army; 250 a warship, 30 a white hull and two per airframe for fleets and wings, whose shore staff stay safe. */
const crewOf = (u: Raw) => (u.arm === 'army' ? u.people ?? 0 : 2 * (u.aircraft ?? 0) + 250 * (u.warships ?? 0) + 30 * (u.hulls ?? 0));

export let G: Ground;

export function initState(): State {
  G = buildGround();
  const units: Unit[] = [];
  let liftTotal = 0;
  for (const r of theatre.units as Raw[]) {
    if (r.arm === 'lift') { liftTotal += r.lift ?? 0; continue; }
    if (r.owner === 'CHN') liftTotal += r.lift ?? 0;
    let p = project(r.lon!, r.lat!);
    const crowd = units.filter((u) => u.side === r.owner && dist(u.home, p) < 4).length;
    if (crowd) p = { x: p.x + 10 * Math.cos(crowd * 2.1), y: p.y + 10 * Math.sin(crowd * 2.1) };
    if (r.arm === 'army') p = centreOf(nearestCell(G, p, 'land', 0, OWNER_CODE[r.owner] ?? 0));
    const off = (r.enterHours ?? 0) > 0;
    units.push({
      id: units.length, side: sideOf(r.owner), arm: r.arm as Arm, name: r.name, kit: kitOf(r),
      role: r.role === 'coastal' ? 'coastal' : r.hulls ? 'guard' : 'line',
      x: p.x, y: p.y, px: p.x, py: p.y, men0: r.people ?? 0, crew0: crewOf(r), frac: 1, power0: powerOf(r),
      folded: r.folded ?? [], label: r.label, source: r.source, home: { ...p }, range: rangeOf(r),
      orders: [], legs: [], posture: r.arm === 'air' ? 'cover' : 'hold', phase: off ? 'offmap' : 'idle', timer: 0, waitingLift: false,
      supply: 1, engaged: false, enterHours: r.enterHours ?? 0, lift: 0, seen: null, visible: false, dead: false, replanAt: 0,
    });
  }
  const s: State = {
    t: 0, units,
    nat: { CHN: { will: WILL0.CHN, casualties: 0 }, TWN: { will: WILL0.TWN, casualties: 0 }, USA: { will: WILL0.USA, casualties: 0 } },
    war: { TWN: false, USA: false }, lng: LNG_DAYS, lanes: LANES.map((l) => ({ ...l, ...project(l.lon, l.lat), closed: false })),
    keys: buildKeys(), demand: null, liftPool: liftTotal, liftTotal, liftBack: [], chronicle: [], headline: null, over: null,
    crisisAt: -1, warAt: -1, ashoreSince: -1, usEscort: false, usWithdrawn: false, beaches: [], front: new Float32Array(0), contact: -1, strain: 0,
  };
  for (const u of units) if (u.side !== 'CHN' && u.phase !== 'offmap' && (u.side === 'TWN' || u.arm === 'air')) u.seen = { x: u.x, y: u.y, t: 0 };
  hourly(s);
  return s;
}

/** Taiwan's LNG approaches and the share of its imports each carries (guess, after the Yong-An and Taichung terminals' sizes). */
const LANES = [
  { name: 'Taichung approach', lon: 119.95, lat: 24.35, share: 0.45 },
  { name: 'Kaohsiung approach', lon: 119.85, lat: 22.35, share: 0.45 },
  { name: 'Keelung approach', lon: 122.05, lat: 25.55, share: 0.07 },
  { name: 'Hualien approach', lon: 122.35, lat: 23.85, share: 0.03 },
];
/** km from a lane's point within which a fleet closes or escorts it (guess). */
export const LANE_R = 110;

/**
 * Taiwan's key points, which carry its will: the capital, cities by population, the large ports and
 * the big power plants, merged when within 12 km (cities into cities within 20 km). Weights (guess): the capital 12, 20 shared by city
 * population, ports 3 or 2, 10 shared by plant megawatts.
 */
function buildKeys(): Key[] {
  const sites = theatre.sites.filter((x) => x.owner === 'TWN');
  const pop = sites.filter((x) => x.kind === 'city').reduce((a, x) => a + (x.pop ?? 0), 0);
  const mw = sites.filter((x) => x.kind === 'power').reduce((a, x) => a + (x.mw ?? 0), 0);
  const raw: { name: string; p: Pt; w: number; kind: string; rank: number }[] = [];
  for (const x of sites) {
    const p = project(x.lon, x.lat);
    if (x.kind === 'city') raw.push({ name: x.name, p, w: (x.seat === 'capital' ? 12 : 0) + 20 * (x.pop ?? 0) / pop, kind: 'city', rank: 3e7 + (x.pop ?? 0) });
    else if (x.kind === 'port') raw.push({ name: x.name, p, w: x.harbour === 'large' ? 3 : 2, kind: 'port', rank: 2e7 });
    else if (x.kind === 'power') raw.push({ name: x.name, p, w: 10 * (x.mw ?? 0) / mw, kind: 'power', rank: 1e7 + (x.mw ?? 0) });
  }
  raw.sort((a, b) => b.rank - a.rank);
  const keys: Key[] = [];
  for (const r of raw) {
    const k = keys.find((k) => dist(k, r.p) < (r.kind === 'city' && k.kinds.includes('city') ? 20 : 12));
    if (k) { k.weight += r.w; if (!k.kinds.includes(r.kind)) k.kinds.push(r.kind); continue; }
    keys.push({ name: r.name, x: r.p.x, y: r.p.y, weight: r.w, holder: 'TWN', kinds: [r.kind] });
  }
  for (const k of keys) k.weight = Math.round(k.weight * 10) / 10;
  return keys;
}

export const alive = (u: Unit) => !u.dead && u.phase !== 'offmap';
export const menOf = (u: Unit) => Math.round(u.men0 * u.frac);
export const powerNow = (u: Unit) => u.power0 * u.frac;
const enemies = (s: State, a: Side, b: Side) => a !== b && (a === 'CHN' || b === 'CHN') && s.war[a === 'CHN' ? (b as 'TWN' | 'USA') : (a as 'TWN' | 'USA')];
const onLand = (u: Unit) => u.arm === 'army' && u.phase !== 'afloat';

/** The named place nearest a point, for the chronicle. */
export function placeName(p: Pt): string {
  let best = '', bd = Infinity;
  for (const x of theatre.sites) {
    if (x.kind !== 'city' && x.kind !== 'port') continue;
    const d = dist(p, project(x.lon, x.lat));
    if (d < bd) { bd = d; best = x.name; }
  }
  return bd < 40 ? best : `${Math.round(bd)} km off ${best}`;
}

function say(s: State, text: string, big = false) {
  const line = { t: s.t, text, big };
  s.chronicle.push(line);
  if (big) s.headline = line;
}

// ---- Orders -------------------------------------------------------------------------------------

const MAIN_TWN = () => G.mass[nearestCell(G, project(121.0, 23.8), 'land')];

/** A land cell of landmass `mass` touching the sea, nearest p. */
function nearestCoast(p: Pt, mass: number): Pt {
  const c0 = cellOf(p), cx = c0 % GW, cy = Math.floor(c0 / GW);
  const coastal = (c: number) => {
    if (!G.land[c] || G.mass[c] !== mass) return false;
    const x = c % GW, y = Math.floor(c / GW);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const k = (y + dy) * GW + x + dx;
      if (x + dx >= 0 && y + dy >= 0 && x + dx < GW && y + dy < GH && G.mass[k] === G.ocean) return true;
    }
    return false;
  };
  for (let r = 0; r < 150; r++) {
    let best = -1, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
      const c = y * GW + x;
      if (coastal(c) && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = c; }
    }
    if (best >= 0) return centreOf(best);
  }
  return p;
}

const PORTS: { side: Side; p: Pt }[] = theatre.sites
  .filter((x) => x.kind === 'port' || x.kind === 'naval_base')
  .map((x) => ({ side: sideOf(x.owner), p: project(x.lon, x.lat) }));

/** Legs that carry an army from where it stands to `to`: a march, or a march to a port, a crossing and a landing. */
function armyLegs(u: Unit, to: Pt): Leg[] | null {
  const here = G.mass[nearestCell(G, u, 'land')], there = G.land[cellOf(to)] ? G.mass[cellOf(to)] : 0;
  if (!there) return null;
  if (here === there) {
    const path = route(G, u, to, 'land');
    return path ? [{ kind: 'go', medium: 'land', path }] : null;
  }
  const beach = nearestCoast(to, there);
  let port: Pt | null = null, bd = Infinity;
  for (const pt of PORTS) {
    if (pt.side !== u.side || G.mass[nearestCell(G, pt.p, 'land')] !== here) continue;
    const d = dist(u, pt.p) + dist(pt.p, beach);
    if (d < bd) { bd = d; port = pt.p; }
  }
  const quay = port ? centreOf(nearestCell(G, port, 'land', here)) : nearestCoast(beach, here);
  const toQuay = dist(u, quay) < CELL ? [] : route(G, u, quay, 'land');
  const sea = route(G, quay, beach, 'sea');
  if (!toQuay || !sea) return null;
  const legs: Leg[] = [];
  if (toQuay.length) legs.push({ kind: 'go', medium: 'land', path: toQuay });
  legs.push({ kind: 'embark', hours: EMBARK_H }, { kind: 'go', medium: 'sea', path: sea }, { kind: 'landing', hours: LAND_H, beach });
  if (dist(beach, to) > CELL * 1.5) {
    const inland = route(G, beach, to, 'land');
    if (inland) legs.push({ kind: 'go', medium: 'land', path: inland });
  }
  return legs;
}

function plan(s: State, u: Unit): void {
  const o = u.orders[0];
  u.legs = [];
  if (!o) return;
  let to = o.to;
  if (o.verb === 'attack') {
    const t = s.units[o.target];
    if (!t || t.dead) { u.orders.shift(); plan(s, u); return; }
    const known = u.side === 'CHN' ? (t.visible ? t : t.seen) : t;
    if (known) to = { x: known.x, y: known.y };
    u.replanAt = s.t + 2;
  }
  if (u.arm === 'air') u.legs = [{ kind: 'go', medium: 'air', path: [to] }];
  else if (u.arm === 'fleet') {
    const path = route(G, u, to, 'sea');
    if (path) u.legs = [{ kind: 'go', medium: 'sea', path }];
  } else {
    const legs = armyLegs(u, to);
    if (legs) u.legs = legs;
  }
  if (!u.legs.length) u.orders.shift();
  u.posture = 'hold';
}

/** km from the coast within which an army sent onto the water lands on the nearest shore (guess). */
const SHORE_SNAP = 40;

/** What a right-click at p means for this formation, or null when it can do nothing there. */
export function verbAt(s: State, u: Unit, p: Pt, target: number): Verb | null {
  if (target >= 0) return 'attack';
  const land = G.land[cellOf(p)] === 1;
  if (u.arm === 'air') return 'cover';
  if (u.arm === 'fleet') return s.lanes.some((l) => dist(l, p) < LANE_R) && u.side === 'CHN' ? 'blockade' : 'patrol';
  const c = land ? cellOf(p) : nearestCell(G, p, 'land');
  if (!land && dist(centreOf(c), p) > SHORE_SNAP) return null;
  return G.mass[c] === G.mass[nearestCell(G, u, 'land')] ? 'move' : 'land';
}

/** Give orders to formations: replace their orders, or with `queue` add a waypoint after the last. */
export function command(s: State, ids: number[], p: Pt, target = -1, queue = false): Verb | null {
  let verb: Verb | null = null;
  ids.forEach((id, i) => {
    const u = s.units[id];
    if (!u || !alive(u)) return;
    const v = verbAt(s, u, p, target);
    if (!v) return;
    verb = v;
    const ring = i === 0 ? 0 : 9 + 3 * Math.floor(i / 6), a = i * 2.4;
    let to = target >= 0 ? p : { x: p.x + ring * Math.cos(a), y: p.y + ring * Math.sin(a) };
    if (u.arm === 'army' && !G.land[cellOf(to)]) to = centreOf(nearestCell(G, G.land[cellOf(p)] ? p : to, 'land'));
    if (u.arm === 'fleet' && G.land[cellOf(to)]) to = centreOf(nearestCell(G, to, 'sea'));
    const o: Order = { verb: v, to, target };
    if (queue && (u.orders.length || u.legs.length)) u.orders.push(o);
    else { u.orders = [o]; plan(s, u); }
    if (u.side === 'CHN' && target >= 0) declare(s, s.units[target].side);
  });
  return verb;
}

function declare(s: State, on: Side) {
  if (on === 'CHN' || s.war[on as 'TWN' | 'USA']) return;
  s.war[on as 'TWN' | 'USA'] = true;
  if (s.crisisAt < 0) s.crisisAt = s.t;
  if (s.warAt < 0) s.warAt = s.t;
  say(s, on === 'TWN' ? 'War: China opens fire on Taiwan' : 'War: China and the United States are fighting', true);
}

export function setDemand(s: State, d: Demand) {
  s.demand = d;
  say(s, d === 'talks' ? 'China demands Taiwan accept unification talks' : "China demands Taiwan's surrender", true);
}

// ---- The step -----------------------------------------------------------------------------------

export function step(s: State): void {
  if (s.over) return;
  const t0 = s.t;
  for (const u of s.units) { u.px = u.x; u.py = u.y; }
  move(s);
  fight(s);
  s.t += DT;
  if (Math.floor(s.t) !== Math.floor(t0)) hourly(s);
}

function move(s: State) {
  for (const u of s.units) {
    if (u.phase === 'offmap') {
      if (s.crisisAt >= 0 && s.t >= s.crisisAt + u.enterHours) {
        u.phase = 'idle';
        say(s, `${u.name} arrives from the east`);
        if (s.war.USA || s.usEscort) usOrders(s);
      }
      continue;
    }
    if (u.dead) continue;
    if (u.orders[0]?.verb === 'attack' && s.t >= u.replanAt && u.phase !== 'afloat' && u.phase !== 'landing' && u.phase !== 'embark') plan(s, u);
    const leg = u.legs[0];
    if (!leg) {
      if (u.orders.length) {
        const done = u.orders.shift()!;
        u.posture = done.verb === 'move' || done.verb === 'land' || done.verb === 'attack' ? 'hold' : done.verb;
        if (u.orders.length) plan(s, u);
      }
      u.phase = 'idle';
      continue;
    }
    if (leg.kind === 'embark') {
      if (u.phase !== 'embark') {
        if (s.liftPool < menOf(u)) { u.waitingLift = true; continue; }
        u.waitingLift = false;
        s.liftPool -= menOf(u); u.lift = menOf(u);
        u.phase = 'embark'; u.timer = leg.hours;
      }
      u.timer -= DT;
      if (u.timer <= 0) { u.legs.shift(); u.phase = 'afloat'; }
      continue;
    }
    if (leg.kind === 'landing') {
      if (u.phase !== 'landing') {
        u.phase = 'landing'; u.timer = leg.hours; u.x = leg.beach.x; u.y = leg.beach.y;
        const owner = G.owner[cellOf(leg.beach)];
        if (u.side === 'CHN' && owner === 2) {
          declare(s, 'TWN');
          if (!s.beaches.some((b) => dist(b, leg.beach) < 20)) s.beaches.push({ ...leg.beach });
          say(s, `${short(u)} lands near ${placeName(leg.beach)}`, s.ashoreSince < 0);
        }
      }
      u.timer -= DT * (u.engaged ? 0.5 : 1);
      if (u.timer <= 0) {
        u.legs.shift(); u.phase = 'idle';
        const back = u.lift;
        s.liftBack.push({ men: back, at: s.t + 18 });
        u.lift = 0;
      }
      continue;
    }
    const speed = speedOf(u, leg.medium);
    u.phase = leg.medium === 'sea' && u.arm === 'army' ? 'afloat' : 'march';
    let budget = speed * DT;
    while (budget > 0 && leg.path.length) {
      const w = leg.path[0], d = dist(u, w);
      if (d <= budget) { u.x = w.x; u.y = w.y; leg.path.shift(); budget -= d; }
      else { u.x += (w.x - u.x) * budget / d; u.y += (w.y - u.y) * budget / d; budget = 0; }
    }
    if (!leg.path.length) u.legs.shift();
  }
}

function speedOf(u: Unit, medium: 'land' | 'sea' | 'air'): number {
  if (medium === 'air') return SPEED.air;
  if (medium === 'sea') return u.arm === 'army' ? SPEED.afloat : SPEED.fleet;
  /** guess: a formation in contact moves at 40%; one short of supply slows toward half speed. */
  return SPEED.army / roughCost(G.rug[cellOf(u)]) * (u.engaged ? 0.4 : 1) * (0.5 + 0.5 * u.supply);
}

const short = (u: Unit) => u.name.replace(/ \(.*\)$/, '');

/** Air superiority for `side` at p: +0.4 when it alone has wings over the point, -0.4 when only the enemy does (guess). */
function airMod(s: State, side: Side, p: Pt): number {
  let a = 0, e = 0;
  for (const w of s.units) {
    if (w.arm !== 'air' || !alive(w) || w.legs.length || dist(w, p) > COVER_R) continue;
    const f = powerNow(w) * w.supply;
    if (w.side === side || (side !== 'CHN' && w.side !== 'CHN')) a += f; else if (enemies(s, side, w.side)) e += f;
  }
  return a + e > 0 ? 1 + 0.4 * (a - e) / (a + e) : 1;
}

/** How hard a formation is to hurt where it stands (guess): cities 1.6, rough ground up to 1.5, afloat 0.5, coming ashore 0.7. */
function defence(s: State, u: Unit): number {
  if (u.phase === 'afloat') return 0.5;
  if (u.phase === 'landing') return 0.7;
  if (u.arm !== 'army') return 1;
  if (s.keys.some((k) => k.kinds.includes('city') && dist(k, u) < 6)) return 1.6;
  return 1 + 0.5 * Math.min(1, G.rug[cellOf(u)]);
}

/** Which law applies when a fires on b, and its reach in km, or null when a cannot reach b at all. */
function law(a: Unit, b: Unit): { k: number; reach: number } | null {
  if (a.phase === 'afloat' || a.phase === 'embark' && b.arm !== 'army') return null;
  if (a.arm === 'air') {
    if (a.legs.length) return null;
    if (b.arm === 'air') return b.legs.length ? null : { k: K.airAir, reach: 2 * COVER_R };
    return { k: b.arm === 'fleet' || b.phase === 'afloat' ? K.airSea : K.airGround, reach: COVER_R };
  }
  if (b.arm === 'air') return null;
  if (a.role === 'coastal') return b.arm === 'fleet' || b.phase === 'afloat' ? { k: b.phase === 'afloat' ? K.navalLift : K.coastal, reach: REACH.coastal } : null;
  if (a.arm === 'fleet') {
    if (b.arm === 'fleet') return { k: K.naval, reach: REACH.naval };
    if (b.phase === 'afloat') return { k: K.navalLift, reach: REACH.naval };
    return b.phase === 'landing' ? { k: K.beach * 0.5, reach: REACH.beach } : null;
  }
  if (onLand(a) && b.arm === 'army') {
    if (b.phase === 'afloat' || b.phase === 'landing') return { k: K.beach, reach: REACH.beach };
    return { k: K.land, reach: REACH.land };
  }
  return null;
}

function fight(s: State) {
  const live = s.units.filter(alive);
  const dmg = new Float64Array(s.units.length);
  for (const u of live) u.engaged = false;
  let fresh: [Unit, Unit] | null = null;
  for (const a of live) {
    const targets: { b: Unit; k: number }[] = [];
    let total = 0;
    for (const b of live) {
      if (!enemies(s, a.side, b.side)) continue;
      const l = law(a, b);
      if (!l || dist(a, b) > l.reach) continue;
      targets.push({ b, k: l.k });
      total += powerNow(b);
    }
    if (!targets.length) continue;
    const fire = powerNow(a) * a.supply * airMod(s, a.side, a) * DT;
    for (const { b, k } of targets) {
      dmg[b.id] += k * fire * (powerNow(b) / total) / defence(s, b);
      if (!a.engaged && !b.engaged && a.side === 'CHN' && s.contact < 0) fresh = [a, b];
      b.engaged = true;
    }
    a.engaged = true;
  }
  if (fresh) {
    s.contact = s.t;
    say(s, `Contact: ${short(fresh[0])} meets ${short(fresh[1])} near ${placeName(fresh[1])}`, true);
  }
  for (const u of live) {
    if (!dmg[u.id]) continue;
    const before = u.frac;
    u.frac = Math.max(0, u.frac - dmg[u.id] / u.power0);
    const lost = (before - u.frac) * u.crew0;
    s.nat[u.side].casualties += lost;
    /** guess: half the hulls of troops lost afloat go down with them; the rest sail home. */
    if (u.lift && u.phase === 'afloat') { s.liftTotal -= (u.lift - menOf(u)) / 2; s.liftBack.push({ men: (u.lift - menOf(u)) / 2, at: s.t + 18 }); u.lift = menOf(u); }
    if (u.frac < BREAK) {
      u.dead = true;
      if (u.lift) { s.liftBack.push({ men: u.lift, at: s.t + 18 }); u.lift = 0; }
      const verb = u.arm === 'fleet' ? 'is sunk or scattered' : u.arm === 'air' ? 'is shot out of the sky' : u.phase === 'afloat' ? 'is lost at sea' : 'breaks';
      say(s, `${short(u)} ${verb} near ${placeName(u)}`, u.side === 'CHN' || u.arm === 'army');
    }
  }
}

// ---- Every game hour ------------------------------------------------------------------------------

function hourly(s: State) {
  for (let i = s.liftBack.length - 1; i >= 0; i--) if (s.liftBack[i].at <= s.t) { s.liftPool += s.liftBack[i].men; s.liftBack.splice(i, 1); }
  supply(s);
  lanes(s);
  holdKeys(s);
  fog(s);
  if (s.war.TWN) taiwanAI(s);
  usAI(s);
  will(s);
  field(s);
}

function supply(s: State) {
  const heldPorts = s.keys.filter((k) => k.holder === 'CHN' && k.kinds.includes('port'));
  for (const u of s.units) {
    if (!alive(u)) continue;
    if (u.arm === 'air') { u.supply = Math.max(0.2, Math.min(1, 1.3 - dist(u.home, u) / u.range)); continue; }
    if (u.arm !== 'army' || u.phase === 'afloat') { u.supply = 1; continue; }
    const owner = G.owner[cellOf(u)];
    if ((u.side === 'CHN' && owner === 1) || (u.side === 'TWN' && owner === 2)) { u.supply = u.side === 'TWN' && s.lng <= 0 ? 0.85 : 1; continue; }
    /** guess: a held port feeds 150 km at full; a beach feeds 0.7 within 50 km, fading to nothing at 130 km. */
    let best = 0.25;
    for (const k of heldPorts) best = Math.max(best, Math.min(1, 1 - (dist(k, u) - 150) / 150));
    for (const b of s.beaches) best = Math.max(best, Math.min(0.7, 0.7 * (1 - (dist(b, u) - 50) / 80)));
    u.supply = best;
  }
}

function lanes(s: State) {
  let open = 0;
  for (const l of s.lanes) {
    let blk = 0, esc = 0;
    for (const u of s.units) {
      if (!alive(u) || u.arm !== 'fleet' || u.legs.length || dist(u, l) > LANE_R) continue;
      if (u.side === 'CHN' && (u.posture === 'blockade' || u.posture === 'patrol')) blk += powerNow(u);
      else if (u.side !== 'CHN') esc += powerNow(u);
    }
    const was = l.closed;
    l.closed = blk > 0 && blk > esc;
    if (l.closed && !was) {
      if (s.crisisAt < 0) s.crisisAt = s.t;
      say(s, `China closes the ${l.name}: ${Math.round(l.share * 100)}% of Taiwan's LNG turned back`, !s.lanes.some((x) => x !== l && x.closed));
    } else if (!l.closed && was) say(s, `The ${l.name} reopens`);
    if (!l.closed) open += l.share;
  }
  /** guess: open lanes land up to 1.3 days of LNG a day, so stocks refill slowly once tankers get through. */
  s.lng = Math.max(0, Math.min(LNG_DAYS, s.lng + (open * 1.3 - 1) / 24));
}

function holdKeys(s: State) {
  if (!s.war.TWN) return;
  for (const k of s.keys) {
    const near = { CHN: false, TWN: false }, on = { CHN: false, TWN: false };
    for (const u of s.units) {
      if (!alive(u) || !onLand(u)) continue;
      const side = u.side === 'CHN' ? 'CHN' : 'TWN', d = dist(u, k);
      if (d < 20) near[side] = true;
      if (d < 8) on[side] = true;
    }
    const was = k.holder;
    if (on.CHN && !near.TWN) k.holder = 'CHN';
    else if (on.TWN && !near.CHN) k.holder = 'TWN';
    if (k.holder !== was) say(s, k.holder === 'CHN' ? `China takes ${k.name} (Taiwan's will -${k.weight})` : `Taiwan retakes ${k.name}`, k.weight >= 3);
  }
}

/** China's sensors in km (guess): soldiers see 30, ships 120 (only ships and aircraft beyond 40), wings aloft away from their field 180, four coastal radars 300 (ships and aircraft). */
const RADARS = [[119.8, 25.5], [118.1, 24.4], [116.7, 23.3], [120.9, 27.9]].map(([lon, lat]) => project(lon, lat));

function fog(s: State) {
  const eyes = s.units.filter((u) => u.side === 'CHN' && alive(u));
  for (const u of s.units) {
    if (u.side === 'CHN' || !alive(u)) { u.visible = false; continue; }
    const surface = u.arm !== 'army' || u.phase === 'afloat';
    let seen = surface && RADARS.some((r) => dist(r, u) < 300);
    for (const e of eyes) {
      if (seen) break;
      const d = dist(e, u);
      if (e.arm === 'army') seen = d < 30;
      else if (e.arm === 'fleet') seen = d < (surface ? 120 : 40);
      else seen = d < 180 && Math.hypot(e.x - e.home.x, e.y - e.home.y) > 5;
    }
    u.visible = seen;
    if (seen) u.seen = { x: u.x, y: u.y, t: s.t };
  }
}

/** The armies China has afloat, landing or ashore on Taiwan's ground: what Taiwan and the US react to. */
function threats(s: State): Unit[] {
  return s.units.filter((u) => alive(u) && u.side === 'CHN' && u.arm === 'army' &&
    (u.phase === 'afloat' && u.legs.some((l) => l.kind === 'landing') || G.owner[cellOf(u)] === 2));
}

const landingPoint = (u: Unit): Pt => {
  const l = u.legs.find((x) => x.kind === 'landing');
  return l && l.kind === 'landing' ? l.beach : u;
};

/** Taiwan defends the beaches and counterattacks landings with its nearest brigades; its ships and wings go for the boats. */
function taiwanAI(s: State) {
  const main = MAIN_TWN(), th = threats(s);
  const free = s.units.filter((u) => alive(u) && u.side === 'TWN' && u.arm === 'army' && u.role === 'line' && G.mass[nearestCell(G, u, 'land')] === main);
  const busy = new Set<number>();
  for (const u of free) {
    const o = u.orders[0];
    if (o?.verb === 'attack' && !s.units[o.target].dead && th.includes(s.units[o.target])) busy.add(u.id);
  }
  for (const t of th.sort((a, b) => powerNow(b) - powerNow(a))) {
    let sent = free.filter((u) => busy.has(u.id) && u.orders[0]?.target === t.id).reduce((a, u) => a + powerNow(u), 0);
    const aim = landingPoint(t);
    if (G.mass[nearestCell(G, aim, 'land')] !== main) continue;
    const pool = free.filter((u) => !busy.has(u.id)).sort((a, b) => dist(a, aim) - dist(b, aim));
    for (const u of pool) {
      if (sent >= 1.3 * powerNow(t) || dist(u, aim) > 220) break;
      u.orders = [{ verb: 'attack', to: aim, target: t.id }];
      plan(s, u);
      busy.add(u.id);
      sent += powerNow(u);
    }
  }
  for (const u of free) {
    if (busy.has(u.id) || u.legs.length || dist(u, u.home) < 5) continue;
    u.orders = [{ verb: 'move', to: u.home, target: -1 }];
    plan(s, u);
  }
  const boats = s.units.filter((u) => alive(u) && u.side === 'CHN' && (u.phase === 'afloat' || u.arm === 'fleet'));
  for (const f of s.units) {
    if (!alive(f) || f.side !== 'TWN' || f.arm !== 'fleet') continue;
    const prey = boats.filter((b) => dist(b, f) < 250).sort((a, b) => (a.phase === 'afloat' ? 0 : 1) - (b.phase === 'afloat' ? 0 : 1) || dist(a, f) - dist(b, f))[0];
    if (prey && f.orders[0]?.target !== prey.id) { f.orders = [{ verb: 'attack', to: { x: prey.x, y: prey.y }, target: prey.id }]; plan(s, f); }
  }
  const big = th[0];
  for (const w of s.units) {
    if (!alive(w) || w.side !== 'TWN' || w.arm !== 'air') continue;
    const to = big ? landingPoint(big) : w.home;
    if (dist(w.orders[0]?.to ?? w, to) < 30 || dist(w.home, to) > w.range) continue;
    w.orders = [{ verb: 'cover', to: { ...to }, target: -1 }];
    plan(s, w);
  }
}

/** The United States: escorts when Taiwan's energy is cut, fights when Chinese troops are ashore, by its own will. */
function usAI(s: State) {
  if (s.usWithdrawn) return;
  const ashore = s.units.some((u) => alive(u) && u.side === 'CHN' && onLand(u) && G.owner[cellOf(u)] === 2);
  if (ashore && s.ashoreSince < 0) s.ashoreSince = s.t;
  if (!ashore) s.ashoreSince = -1;
  const w = s.nat.USA.will;
  if (!s.war.USA && s.ashoreSince >= 0 && s.t - s.ashoreSince >= 12 && w >= 45) {
    s.war.USA = true;
    say(s, 'The United States enters the war: Chinese troops are ashore on Taiwan', true);
    usOrders(s);
  } else if (!s.usEscort && !s.war.USA && s.lanes.some((l) => l.closed) && w >= 35 && s.crisisAt >= 0 && s.t - s.crisisAt >= 24) {
    s.usEscort = true;
    say(s, 'The United States sends warships to escort tankers to Taiwan', true);
    usOrders(s);
  }
  if ((s.war.USA || s.usEscort) && w < 30) {
    s.usWithdrawn = true; s.war.USA = false; s.usEscort = false;
    say(s, 'The United States pulls back: its losses outweigh its stake', true);
    for (const u of s.units) if (u.side === 'USA' && alive(u) && u.arm === 'fleet') { u.orders = [{ verb: 'move', to: { x: u.x + 400, y: u.y }, target: -1 }]; plan(s, u); }
  }
}

function usOrders(s: State) {
  const fleets = s.units.filter((u) => u.side === 'USA' && alive(u) && u.arm === 'fleet');
  const closed = s.lanes.filter((l) => l.closed).sort((a, b) => b.share - a.share);
  const china = s.units.filter((u) => u.side === 'CHN' && alive(u) && (u.arm === 'fleet' || u.phase === 'afloat'));
  fleets.forEach((f, i) => {
    let to: Pt;
    if (s.war.USA && china.length) {
      const prey = china.sort((a, b) => dist(a, f) - dist(b, f))[0];
      f.orders = [{ verb: 'attack', to: { x: prey.x, y: prey.y }, target: prey.id }];
      plan(s, f);
      return;
    }
    const lane = closed[i % Math.max(1, closed.length)] ?? s.lanes[1];
    to = { x: lane.x + 40, y: lane.y };
    f.orders = [{ verb: 'patrol', to, target: -1 }];
    plan(s, f);
  });
  if (s.war.USA) {
    const over = s.beaches[0] ?? project(121.0, 23.8);
    for (const w of s.units) if (w.side === 'USA' && alive(w) && w.arm === 'air') { w.orders = [{ verb: 'cover', to: { ...over }, target: -1 }]; plan(s, w); }
  }
}

/** The will each side's people have to go on, eased toward a target over about half a day. */
function will(s: State) {
  const tw = s.nat.TWN, cn = s.nat.CHN, us = s.nat.USA;
  if (s.war.TWN) s.strain += 0.15 / 24; else if (s.lanes.some((l) => l.closed)) s.strain += 0.05 / 24;
  const parts = taiwanParts(s);
  const tTarget = WILL0.TWN + parts.reduce((a, p) => a + p.v, 0);
  const held = s.keys.filter((k) => k.holder === 'CHN').reduce((a, k) => a + k.weight, 0);
  const cTarget = WILL0.CHN - Math.min(35, cn.casualties / 3000) - s.strain - (s.war.USA ? 10 : 0) + 0.4 * held;
  const uTarget = WILL0.USA - Math.min(40, us.casualties / 300) + (s.demand === 'surrender' ? 10 : 0);
  /** guess: will moves a twelfth of the way to its target each hour. */
  tw.will += (tTarget - tw.will) / 12;
  cn.will += (cTarget - cn.will) / 12;
  us.will += (uTarget - us.will) / 12;
  if (s.demand && tw.will <= YIELD_AT[s.demand]) {
    s.over = { winner: 'CHN', text: s.demand === 'talks' ? 'Taiwan accepts unification talks' : 'Taiwan surrenders' };
    say(s, s.over.text, true);
  } else if (cn.will <= 0 && (s.war.TWN || s.lanes.some((l) => l.closed))) {
    s.over = { winner: 'TWN', text: 'China stands down: its people will bear no more' };
    say(s, s.over.text, true);
  }
}

/** What moves Taiwan's will, each a labelled term (all guesses), for the strip and the target alike. */
export function taiwanParts(s: State): { what: string; v: number }[] {
  const held = s.keys.filter((k) => k.holder === 'CHN');
  const parts: { what: string; v: number }[] = [];
  const hw = held.reduce((a, k) => a + k.weight, 0);
  if (hw) parts.push({ what: `${held.length} key ${held.length === 1 ? 'point' : 'points'} held`, v: -hw });
  const short = 1 - s.lng / LNG_DAYS;
  if (short > 0.01) parts.push({ what: s.lng <= 0 ? 'blackouts, no LNG left' : `LNG for ${s.lng.toFixed(1)} days`, v: -(20 * short + (s.lng <= 0 ? 10 : 0)) });
  if (s.nat.TWN.casualties > 100) parts.push({ what: `${fmt(s.nat.TWN.casualties)} of its own lost`, v: -Math.min(25, s.nat.TWN.casualties / 400) });
  /** guess: attack rallies Taiwan by 10, fading with a five-day time constant. */
  if (s.war.TWN) parts.push({ what: 'rallying under attack', v: 10 * Math.exp(-(s.t - s.warAt) / 120) });
  if (s.war.USA) parts.push({ what: 'the United States fights', v: 10 });
  else if (s.usEscort) parts.push({ what: 'US warships escort', v: 5 });
  else if (s.crisisAt >= 0 && !s.usWithdrawn) parts.push({ what: 'US carriers on the way', v: 3 });
  if (s.nat.CHN.casualties > 100) parts.push({ what: `${fmt(s.nat.CHN.casualties)} Chinese lost`, v: Math.min(10, s.nat.CHN.casualties / 4000) });
  return parts;
}

export const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : `${Math.round(n)}`);

// ---- The front ------------------------------------------------------------------------------------

/** km per cell of the influence field, its spread and its reach (guess). */
export const FCELL = 8;
const SIGMA = 25, FREACH = 75;
export const FW = Math.ceil(GW * CELL / FCELL), FH = Math.ceil(GH * CELL / FCELL);

/**
 * The front: where China's armies' pull equals Taiwan's, from strength and distance, only on Taiwan's
 * ground and only at war. Returned as line segments x1 y1 x2 y2 by marching squares over the field.
 */
function field(s: State) {
  if (!s.war.TWN) { s.front = new Float32Array(0); return; }
  const c = new Float32Array(FW * FH), t = new Float32Array(FW * FH);
  const armies = s.units.filter((u) => alive(u) && onLand(u));
  if (!armies.some((u) => u.side === 'CHN' && G.owner[cellOf(u)] === 2)) { s.front = new Float32Array(0); return; }
  const r = Math.ceil(FREACH / FCELL);
  for (const u of armies) {
    const f = u.side === 'CHN' ? c : t, p = powerNow(u), ux = Math.floor(u.x / FCELL), uy = Math.floor(u.y / FCELL);
    for (let y = Math.max(0, uy - r); y <= Math.min(FH - 1, uy + r); y++) for (let x = Math.max(0, ux - r); x <= Math.min(FW - 1, ux + r); x++) {
      const d = Math.hypot((x + 0.5) * FCELL - u.x, (y + 0.5) * FCELL - u.y);
      if (d < FREACH) f[y * FW + x] += p * Math.exp(-(d * d) / (2 * SIGMA * SIGMA));
    }
  }
  const landAt = (x: number, y: number) => G.owner[cellOf({ x: (x + 0.5) * FCELL, y: (y + 0.5) * FCELL })] === 2;
  const seg: number[] = [];
  for (let y = 0; y < FH - 1; y++) for (let x = 0; x < FW - 1; x++) {
    const idx = [y * FW + x, y * FW + x + 1, (y + 1) * FW + x + 1, (y + 1) * FW + x];
    if (idx.some((i) => c[i] + t[i] < 1.5) || !landAt(x, y) || !landAt(x + 1, y) || !landAt(x + 1, y + 1) || !landAt(x, y + 1)) continue;
    const v = idx.map((i) => c[i] - t[i]);
    const corners = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
    const cuts: number[] = [];
    for (let e = 0; e < 4; e++) {
      const a = v[e], b = v[(e + 1) % 4];
      if ((a > 0) === (b > 0)) continue;
      const k = a / (a - b), [x0, y0] = corners[e], [x1, y1] = corners[(e + 1) % 4];
      cuts.push((x0 + (x1 - x0) * k + 0.5) * FCELL, (y0 + (y1 - y0) * k + 0.5) * FCELL);
    }
    if (cuts.length >= 4) seg.push(cuts[0], cuts[1], cuts[2], cuts[3]);
    if (cuts.length === 8) seg.push(cuts[4], cuts[5], cuts[6], cuts[7]);
  }
  s.front = Float32Array.from(seg);
}

