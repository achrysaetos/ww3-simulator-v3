// The world as one body per nation: national stocks, forces at exact points, sites that can be hit, and the laws
// that move them. Every number below is a guess unless its comment says sourced or measured.

import theatre from './theatre.json';
import { OWNER_CODE, buildGround, cellOf, centreOf, dist, nearestCell, project, roughCost, route, CELL, GW, GH, type Ground, type Pt } from './geo';
import type { Kit } from '../../../src/ui/kit';
import { closeBattles, joinBattle, type Battle } from './battle';
import { aiTurn } from './ai';
import { will, type Offer, type Wills } from './will';

export type Side = 'CHN' | 'TWN' | 'USA' | 'JPN';
export type Arm = 'army' | 'fleet' | 'air' | 'missile' | 'lift' | 'tanker';
export type Verb = 'move' | 'attack' | 'land' | 'blockade' | 'patrol' | 'cover' | 'strike' | 'salvo' | 'rebase';
export type Phase = 'idle' | 'march' | 'embark' | 'afloat' | 'landing' | 'offmap';
export type Demand = 'talks' | 'surrender';
export type Foe = 'TWN' | 'USA' | 'JPN';

/** What an order aims at: a unit, a site, or only a point. */
export interface Order { verb: Verb; to: Pt; unit: number; site: number }

type Leg =
  | { kind: 'go'; medium: 'land' | 'sea' | 'air'; path: Pt[] }
  | { kind: 'embark'; hours: number; quay: Pt }
  | { kind: 'landing'; hours: number; beach: Pt; port: boolean };

export interface Seen { x: number; y: number; t: number }

export interface Unit {
  id: number; side: Side; arm: Arm; name: string; kit: Kit; role: 'line' | 'coastal' | 'guard' | 'reserve' | 'garrison';
  x: number; y: number; px: number; py: number;
  men0: number; crew0: number; frac: number; power0: number; aircraft0: number; lift0: number;
  folded: string[]; label: string; source: string;
  home: Pt; field: number; range: number;
  orders: Order[]; legs: Leg[]; posture: Verb | 'hold' | 'withdraw';
  phase: Phase; timer: number; waitingLift: boolean;
  supply: number; engaged: boolean; enterHours: number;
  carrying: number; carriers: number[];
  sorties: number; reload: number;
  seen: Seen | null; visible: boolean; tseen: Seen | null; tvisible: boolean;
  dead: boolean; replanAt: number; battle: number;
}

export type SiteKind = 'city' | 'port' | 'power' | 'airfield' | 'sam';
export interface Site {
  id: number; name: string; kind: SiteKind; kinds: SiteKind[]; owner: Side; x: number; y: number;
  weight: number; holder: Side; health: number; launchers: number; struck: number;
}
export interface Lane { name: string; x: number; y: number; port: number }
export interface Line { t: number; text: string; big: boolean }
export interface Salvo { from: Pt; to: Pt; t: number; side: Side }
export type Wake = 'contact' | 'battle' | 'will' | 'decision';
export interface Pending { kind: 'escort'; tanker: number; escort: number; lane: string; t: number }

export interface State {
  t: number;
  units: Unit[];
  sites: Site[];
  lanes: Lane[];
  casualties: Record<Side, number>;
  war: Record<Foe, boolean>;
  wills: Wills;
  lng: number;
  demand: Demand | null;
  missiles: number; interceptors: number;
  liftLost: number;
  chronicle: Line[];
  headline: Line | null;
  over: { text: string; winner: Side | 'none' } | null;
  crisisAt: number; warAt: number; ashoreSince: number; alertAt: number; ready: number;
  usEscort: boolean; usWithdrawn: boolean; japanBasing: boolean;
  beaches: { x: number; y: number; t: number }[];
  front: Float32Array;
  battles: Battle[];
  salvos: Salvo[];
  offer: Offer | null;
  pending: Pending | null;
  wake: { why: Wake; text: string } | null;
  nextTanker: number; tankerSeq: number;
  lastContact: number; lastGain: number; offerAt: number; strikes: { kadena: number; usShips: number; cities: number; power: number };
}

export const START = Date.UTC(2025, 0, 1, 6);
/** Sub-step of the clock in game hours: fixed, so the same orders give the same world. */
export const DT = 1 / 16;

/** km/h on flat ground, open water and in the air (guess: a road march averaged over halts; 16 knots; cruise). */
const SPEED = { army: 12, fleet: 30, afloat: 20, air: 700, lift: 28, tanker: 26 };
/** Reach in km at which forces fight (guess: direct fire plus the group's artillery; anti-ship missiles cut short for a readable map). */
const REACH = { land: 22, beach: 22, coastal: 60, naval: 80 };
/** km two opposing tokens keep apart on the same surface, so they never overlap on the map (guess, a little inside REACH). */
const SEP = { land: 18, sea: 22 };
/** Radius in km an air wing covers around its point (guess). */
export const COVER_R = 100;
/** Radius in km a SAM battery covers against aircraft and missiles (guess: PAC-3 and Tien Kung III class). */
export const SAM_R = 130;
/** Share of a target's strength lost per hour per unit of attacking power over the target's own (guess, tuned so even groups grind for days). */
const K = { land: 0.008, beach: 0.016, coastal: 0.015, naval: 0.008, navalLift: 0.015, airAir: 0.015, airSea: 0.003 };
/**
 * Multipliers on the guesses that most decide a war, for the robustness runs of the plan spread gate (all 1 in play):
 * land and beach lethality, air-to-air and SAM lethality, and how fast each people's will moves with losses.
 */
export const TUNE = { land: 1, air: 1, will: 1 };

/** A formation below this share of its strength breaks and leaves the map (guess). */
export const BREAK = 0.3;
/** Hours to load at a quay, to come ashore over a beach, and to unload in a held port (guess). */
const EMBARK_H = 6, LAND_H = 4, PORT_H = 2;
/** sourced, rounded: Taiwan holds about 11 days of LNG (widely reported, e.g. Reuters 2022). */
export const LNG_DAYS = 11;
/**
 * A tanker every 30 hours carrying 1.3 days of Taiwan's gas (sourced, rounded: about 20 Mt a year arrives in roughly
 * 280 cargoes, so one cargo is about 1.3 days of use and one arrives about every 31 hours).
 */
const TANKER_EVERY = 30, CARGO_DAYS = 1.3;
/** Where Taiwan's will gives way, per demand (guess: talks are an easier yes than surrender). */
export const YIELD_AT: Record<Demand, number> = { talks: 25, surrender: 0 };
/** The Rocket Force's theatre stock and one salvo (guess: the order of published SRBM estimates; a few brigades' launchers once). */
export const MISSILES0 = 1000, SALVO = 80;
/** Taiwan's interceptors (guess: PAC-3 and Tien Kung III, order of published buys). */
export const INTERCEPTORS0 = 600;
/** Hours a rocket brigade needs to reload (guess). */
const RELOAD_H = 4;
/** Health one missile that gets through takes from a site (guess: 60 hits close a runway for a day). */
const HIT: Record<SiteKind, number> = { airfield: 0.015, sam: 0.015, port: 0.01, power: 0.012, city: 0.004 };
/** Health a site regains a day when its owner holds it (guess: runways patched in a day, plants and ports slower, launchers rarely). */
const REPAIR: Record<SiteKind, number> = { airfield: 0.35, sam: 0.03, port: 0.06, power: 0.08, city: 0.1 };
/** Taiwan's readiness at peace and the hours it takes to close most of the gap once it is alerted (guess). */
const READY0 = 0.55, READY_H = 48;

const KIT_ARMY = (armour: number, people: number): Kit => (armour / Math.max(1, people) > 0.015 ? 'tank' : 'ifv');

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
  if (u.arm === 'air') return (u.aircraft ?? 0) / 5;
  /** guess: a lift group of 10,000 troops takes as much sinking as two warships. */
  if (u.arm === 'lift') return (u.lift ?? 0) / 5000;
  return 0;
}

function kitOf(u: Raw): Kit {
  if (u.role === 'coastal' || u.arm === 'missile') return 'rocket';
  if (u.arm === 'air') return 'jet';
  if (u.arm === 'lift') return 'amphib';
  if (u.arm === 'fleet') return u.aircraft ? 'carrier' : 'ship';
  if (/Amphibious|Marine/.test(u.name)) return 'amphib';
  return KIT_ARMY(u.armour ?? 0, u.people ?? 1);
}

/** Combat radius in km (guess: fighters 900, army helicopters 250, US carrier-and-tanker wings 1,000; DF-11A and DF-15B 700, DF-16 and DF-17 1,800, rounded from public ranges). */
function rangeOf(u: Raw): number {
  if (u.arm === 'missile') return /DF-16|DF-17/.test(u.name) ? 1800 : 700;
  if (u.arm !== 'air') return 0;
  return /Army Aviation|Aviation Brigade/.test(u.name) ? 250 : u.owner === 'USA' ? 1000 : 900;
}

/** The people a formation's losses kill or wound (guess): all of an army; 250 a warship, 30 a white hull and two per airframe; a lift group's crews at one per 20 troops carried. */
const crewOf = (u: Raw) => (u.arm === 'army' ? u.people ?? 0 : u.arm === 'lift' ? (u.lift ?? 0) / 20 : 2 * (u.aircraft ?? 0) + 250 * (u.warships ?? 0) + 30 * (u.hulls ?? 0));

/** Taiwan's mobile reserve: the armoured groups it holds back to throw at the main landing (guess, after the corps' armour). */
const RESERVE = /Hsinchu armour|586th Armored|Chiayi and Tainan/;

export let G: Ground;

export function initState(): State {
  G = buildGround();
  const sites = buildSites();
  const units: Unit[] = [];
  for (const r of theatre.units as Raw[]) {
    let p = project(r.lon!, r.lat!);
    const crowd = units.filter((u) => u.side === r.owner && dist(u.home, p) < 4).length;
    if (crowd) p = { x: p.x + 10 * Math.cos(crowd * 2.1), y: p.y + 10 * Math.sin(crowd * 2.1) };
    if (r.arm === 'army' || r.arm === 'missile') p = centreOf(nearestCell(G, p, 'land', 0, OWNER_CODE[r.owner] ?? 0));
    if (r.arm === 'lift') p = centreOf(nearestCell(G, p, 'sea'));
    const off = (r.enterHours ?? 0) > 0;
    const field = r.arm === 'air' ? nearestSite(sites, p, 'airfield', r.owner as Side, 25) : -1;
    const role = r.role === 'coastal' ? 'coastal' : r.hulls ? 'guard' : r.owner === 'TWN' && r.arm === 'army' ? (RESERVE.test(r.name) ? 'reserve' : 'garrison') : 'line';
    units.push({
      id: units.length, side: r.owner as Side, arm: r.arm as Arm, name: r.name, kit: kitOf(r), role,
      x: p.x, y: p.y, px: p.x, py: p.y, men0: r.people ?? 0, crew0: crewOf(r), frac: 1, power0: powerOf(r),
      aircraft0: r.aircraft ?? 0, lift0: r.arm === 'lift' ? r.lift ?? 0 : 0,
      folded: r.folded ?? [], label: r.label, source: r.source, home: { ...p }, field, range: rangeOf(r),
      orders: [], legs: [], posture: r.arm === 'air' ? 'cover' : 'hold', phase: off ? 'offmap' : 'idle', timer: 0, waitingLift: false,
      supply: 1, engaged: false, enterHours: r.enterHours ?? 0, carrying: -1, carriers: [],
      sorties: 2 * (r.aircraft ?? 0), reload: 0,
      seen: null, visible: false, tseen: null, tvisible: false, dead: false, replanAt: 0, battle: -1,
    });
  }
  const s: State = {
    t: 0, units, sites,
    lanes: LANES.map((l) => ({ name: l.name, ...project(l.lon, l.lat), port: nearestSite(sites, project(l.portLon, l.portLat), 'port', 'TWN', 30) })),
    casualties: { CHN: 0, TWN: 0, USA: 0, JPN: 0 },
    war: { TWN: false, USA: false, JPN: false },
    wills: { CHN: 50, TWN: 60, USA: 55, JPN: 40 },
    lng: LNG_DAYS, demand: null, missiles: MISSILES0, interceptors: INTERCEPTORS0, liftLost: 0,
    chronicle: [], headline: null, over: null,
    crisisAt: -1, warAt: -1, ashoreSince: -1, alertAt: -1, ready: READY0,
    usEscort: false, usWithdrawn: false, japanBasing: false,
    beaches: [], front: new Float32Array(0), battles: [], salvos: [], offer: null, pending: null, wake: null,
    nextTanker: 6, tankerSeq: 0, lastContact: -99, lastGain: 0, offerAt: -999, strikes: { kadena: 0, usShips: 0, cities: 0, power: 0 },
  };
  for (const u of units) {
    if (u.side !== 'CHN' && u.phase !== 'offmap' && (u.side === 'TWN' || u.arm === 'air')) u.seen = { x: u.x, y: u.y, t: 0 };
    if (u.side === 'CHN') u.tseen = { x: u.x, y: u.y, t: 0 };
  }
  hourly(s);
  return s;
}

/** Taiwan's two LNG approaches and the terminal port each feeds (sourced: the Taichung and Yong-An receiving terminals; points by guess). */
const LANES = [
  { name: 'Taichung approach', lon: 119.95, lat: 24.35, portLon: 120.5, portLat: 24.27 },
  { name: 'Kaohsiung approach', lon: 119.85, lat: 22.35, portLon: 120.28, portLat: 22.6 },
];
/** km from a lane's point within which a fleet closes or escorts it (guess). */
export const LANE_R = 110;

function nearestSite(sites: Site[], p: Pt, kind: SiteKind, owner: Side, within: number): number {
  let best = -1, bd = within;
  for (const x of sites) if (x.kinds.includes(kind) && x.owner === owner && dist(x, p) < bd) { bd = dist(x, p); best = x.id; }
  return best;
}

/**
 * The sites that matter: Taiwan's key points (the capital, cities by population, big ports and power plants, merged within
 * 12 km, cities into cities within 20 km), which carry its will; and the military points anyone can strike: airfields that
 * host a wing and Taiwan's SAM batteries. Weights (guess): the capital 12, 20 shared by city population, ports 3 or 2,
 * 10 shared by plant megawatts; military points carry no will.
 */
/** Fujian fields within easy reach of the strait that China's wings can move up to (sourced: OurAirports military fields). */
const FORWARD_FIELDS = ['Fuzhou Air Base', 'Huian Air Base', 'Longtian Air Base', 'Quanzhou Jinjiang International Airport'];

function buildSites(): Site[] {
  const all = theatre.sites as { kind: string; name: string; owner: string; lon: number; lat: number; pop?: number; seat?: string; harbour?: string; mw?: number; launchers?: number }[];
  const tw = all.filter((x) => x.owner === 'TWN');
  const pop = tw.filter((x) => x.kind === 'city').reduce((a, x) => a + (x.pop ?? 0), 0);
  const mw = tw.filter((x) => x.kind === 'power').reduce((a, x) => a + (x.mw ?? 0), 0);
  const raw: { name: string; p: Pt; w: number; kind: SiteKind; rank: number }[] = [];
  for (const x of tw) {
    const p = project(x.lon, x.lat);
    if (x.kind === 'city') raw.push({ name: x.name, p, w: (x.seat === 'capital' ? 12 : 0) + 20 * (x.pop ?? 0) / pop, kind: 'city', rank: 3e7 + (x.pop ?? 0) });
    else if (x.kind === 'port') raw.push({ name: x.name, p, w: x.harbour === 'large' ? 3 : 2, kind: 'port', rank: 2e7 });
    else if (x.kind === 'power') raw.push({ name: x.name, p, w: 10 * (x.mw ?? 0) / mw, kind: 'power', rank: 1e7 + (x.mw ?? 0) });
  }
  raw.sort((a, b) => b.rank - a.rank);
  const sites: Site[] = [];
  const add = (name: string, p: Pt, kind: SiteKind, owner: Side, weight: number, launchers = 0) =>
    sites.push({ id: sites.length, name, kind, kinds: [kind], owner, x: p.x, y: p.y, weight, holder: owner, health: 1, launchers, struck: -1 });
  for (const r of raw) {
    const k = sites.find((k) => dist(k, r.p) < (r.kind === 'city' && k.kinds.includes('city') ? 20 : 12));
    if (k) { k.weight += r.w; if (!k.kinds.includes(r.kind)) k.kinds.push(r.kind); continue; }
    add(r.name, r.p, r.kind, 'TWN', r.w);
  }
  for (const k of sites) k.weight = Math.round(k.weight * 10) / 10;
  for (const x of all) {
    if (x.kind === 'sam') add(x.name, project(x.lon, x.lat), 'sam', 'TWN', 0, x.launchers ?? 0);
    if (x.kind !== 'airport') continue;
    const p = project(x.lon, x.lat);
    const hosts = (theatre.units as Raw[]).some((u) => u.arm === 'air' && dist(project(u.lon!, u.lat!), p) < 6);
    if ((hosts || FORWARD_FIELDS.includes(x.name)) && !sites.some((k) => k.kind === 'airfield' && dist(k, p) < 8)) add(x.name.replace(/ International Airport \/ /, ', ').replace(/ \(.*\)/, ''), p, 'airfield', x.owner as Side, 0);
  }
  return sites;
}

export const alive = (u: Unit) => !u.dead && u.phase !== 'offmap';
export const menOf = (u: Unit) => Math.round(u.men0 * u.frac);
export const powerNow = (u: Unit) => u.power0 * u.frac;
export const aircraftOf = (u: Unit) => u.aircraft0 * u.frac;
export const liftOf = (u: Unit) => u.lift0 * u.frac;
export const foeOf = (side: Side): Foe | null => (side === 'CHN' ? null : side);
export const atWar = (s: State, a: Side, b: Side) => a !== b && (a === 'CHN' || b === 'CHN') && s.war[(a === 'CHN' ? b : a) as Foe];
/** guess: a field below half its health cannot launch; wings on it sit until the runways are patched. */
const FIELD_MIN = 0.5;
/**
 * A wing that cannot fly: the US from Kadena while Japan withholds basing, Japan's own wing until Japan is at war, and
 * any wing sitting on a field too cratered to launch from.
 */
export const grounded = (s: State, u: Unit) => u.arm === 'air' && (
  (u.side === 'USA' && u.field >= 0 && !s.japanBasing && !s.war.JPN) || (u.side === 'JPN' && !s.war.JPN) ||
  (u.field >= 0 && s.sites[u.field].health < FIELD_MIN && dist(u, u.home) < 30));
export const onLand = (u: Unit) => u.arm === 'army' && u.phase !== 'afloat';
export const short = (u: Unit) => u.name.replace(/ \(.*\)$/, '');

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

export function say(s: State, text: string, big = false) {
  const line = { t: s.t, text, big };
  s.chronicle.push(line);
  if (big) s.headline = line;
}

export function wake(s: State, why: Wake, text: string) {
  if (!s.wake) s.wake = { why, text };
}

// ---- Orders -------------------------------------------------------------------------------------

export const MAIN_TWN = () => G.mass[nearestCell(G, project(121.0, 23.8), 'land')];

/** A land cell of landmass `mass` touching the open sea, nearest p. */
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
  .map((x) => ({ side: x.owner as Side, p: project(x.lon, x.lat) }));

/** km from a port China holds within which a landing unloads at the quay instead of over a beach (guess). */
const PORT_SNAP = 25;

/** Legs that carry an army from where it stands to `to`: a march, or a march to a quay, loading, a crossing and a landing. */
function armyLegs(s: State, u: Unit, to: Pt): Leg[] | null {
  const here = G.mass[nearestCell(G, u, 'land')], there = G.land[cellOf(to)] ? G.mass[cellOf(to)] : 0;
  if (!there) return null;
  if (here === there) {
    const path = route(G, u, to, 'land');
    return path ? [{ kind: 'go', medium: 'land', path }] : null;
  }
  const held = s.sites.find((k) => k.kinds.includes('port') && k.holder === 'CHN' && k.owner !== 'CHN' && dist(k, to) < PORT_SNAP);
  const beach = held ? centreOf(nearestCell(G, held, 'land', there)) : nearestCoast(to, there);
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
  legs.push({ kind: 'embark', hours: EMBARK_H, quay }, { kind: 'go', medium: 'sea', path: sea }, { kind: 'landing', hours: held ? PORT_H : LAND_H, beach, port: !!held });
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
  if (o.unit >= 0) {
    const t = s.units[o.unit];
    if (!t || t.dead) { u.orders.shift(); plan(s, u); return; }
    const known = u.side === 'CHN' ? (t.visible ? t : t.seen) : t.side === 'CHN' ? (t.tvisible ? t : t.tseen) : t;
    if (known) to = { x: known.x, y: known.y };
    u.replanAt = s.t + 2;
  }
  if (o.verb === 'salvo') { u.legs = []; return; }
  if (u.arm === 'air') u.legs = [{ kind: 'go', medium: 'air', path: [to] }];
  else if (u.arm === 'fleet' || u.arm === 'lift' || u.arm === 'tanker') {
    const path = route(G, u, to, 'sea');
    if (path) u.legs = [{ kind: 'go', medium: 'sea', path }];
  } else if (u.arm === 'army') {
    const legs = armyLegs(s, u, to);
    if (legs) u.legs = legs;
  }
  if (!u.legs.length) u.orders.shift();
  u.posture = 'hold';
}

/** km from the coast within which an army sent onto the water lands on the nearest shore (guess). */
const SHORE_SNAP = 40;

/** What a drop at p means for this formation, or null when it can do nothing there. */
export function verbAt(s: State, u: Unit, p: Pt, unit: number, site: number): Verb | null {
  if (u.arm === 'missile') return site >= 0 && dist(u, s.sites[site]) <= u.range ? 'salvo' : null;
  if (u.arm === 'air') return site >= 0 && s.sites[site].owner === u.side ? (s.sites[site].kind === 'airfield' && site !== u.field ? 'rebase' : 'cover') : site >= 0 || unit >= 0 ? 'strike' : 'cover';
  if (unit >= 0) return u.arm === 'lift' || u.arm === 'tanker' ? null : 'attack';
  const land = G.land[cellOf(p)] === 1;
  if (u.arm === 'fleet') return land ? null : s.lanes.some((l) => dist(l, p) < LANE_R) && u.side === 'CHN' ? 'blockade' : 'patrol';
  if (u.arm === 'lift') return land ? null : 'move';
  const c = land ? cellOf(p) : nearestCell(G, p, 'land');
  if (!land && dist(centreOf(c), p) > SHORE_SNAP) return null;
  return G.mass[c] === G.mass[nearestCell(G, u, 'land')] ? 'move' : 'land';
}

/** The nations an order would put China at war with that it is not at war with yet. */
export function opensWar(s: State, verb: Verb, p: Pt, unit: number, site: number): Foe[] {
  const out = new Set<Foe>();
  if (unit >= 0) out.add(foeOf(s.units[unit].side) ?? 'TWN');
  if (site >= 0 && s.sites[site].owner !== 'CHN') {
    const x = s.sites[site];
    if (x.owner === 'JPN') { out.add('USA'); out.add('JPN'); } else out.add(foeOf(x.owner) ?? 'TWN');
  }
  if (verb === 'land' && G.owner[cellOf(p)] === OWNER_CODE.TWN) out.add('TWN');
  if (verb === 'land' && G.owner[nearestCell(G, p, 'land')] === OWNER_CODE.TWN) out.add('TWN');
  return [...out].filter((f) => !s.war[f]);
}

/** Give orders to formations: replace their orders, or with `queue` add a waypoint after the last. */
export function command(s: State, ids: number[], p: Pt, unit = -1, site = -1, queue = false): Verb | null {
  let verb: Verb | null = null;
  ids.forEach((id, i) => {
    const u = s.units[id];
    if (!u || !alive(u) || u.carrying >= 0) return;
    const v = verbAt(s, u, p, unit, site);
    if (!v) return;
    verb = v;
    const ring = i === 0 || unit >= 0 || site >= 0 ? 0 : 12 + 4 * Math.floor(i / 6), a = i * 2.4;
    let to = { x: p.x + ring * Math.cos(a), y: p.y + ring * Math.sin(a) };
    if (u.arm === 'army' && !G.land[cellOf(to)]) to = centreOf(nearestCell(G, G.land[cellOf(p)] ? p : to, 'land'));
    if ((u.arm === 'fleet' || u.arm === 'lift') && G.land[cellOf(to)]) to = centreOf(nearestCell(G, to, 'sea'));
    if (u.side === 'CHN' && v !== 'land') for (const f of opensWar(s, v, p, unit, site)) declare(s, f);
    const o: Order = { verb: v, to, unit, site };
    if (v === 'salvo') { fireSalvo(s, u, site); return; }
    if (queue && (u.orders.length || u.legs.length)) u.orders.push(o);
    else { u.orders = [o]; plan(s, u); if (u.posture === 'withdraw') u.posture = 'hold'; }
  });
  return verb;
}

export function declare(s: State, on: Foe) {
  if (s.war[on]) return;
  s.war[on] = true;
  if (s.crisisAt < 0) s.crisisAt = s.t;
  if (s.warAt < 0) s.warAt = s.t;
  alert(s);
  const text = { TWN: 'War: China opens fire on Taiwan', USA: 'War: China and the United States are fighting', JPN: 'War: Japan and China are fighting' }[on];
  say(s, text, true);
}

export function setDemand(s: State, d: Demand) {
  s.demand = d;
  say(s, d === 'talks' ? 'China demands Taiwan accept unification talks' : "China demands Taiwan's surrender", true);
}

/** Taiwan learns a blow is coming: its readiness starts to climb toward full. */
export function alert(s: State) {
  if (s.alertAt >= 0) return;
  s.alertAt = s.t;
  if (s.crisisAt < 0) s.crisisAt = s.t;
  say(s, "Taiwan's forces go on alert");
}

// ---- Strikes ----------------------------------------------------------------------------------------

/** One Rocket Force salvo at a site: interceptors take a share if a battery covers it, the rest wreck what they hit. */
export function fireSalvo(s: State, u: Unit, site: number) {
  const x = s.sites[site];
  if (u.reload > 0 || s.missiles <= 0) { u.orders = [{ verb: 'salvo', to: { x: x.x, y: x.y }, unit: -1, site }]; return; }
  const n = Math.min(SALVO, s.missiles);
  s.missiles -= n;
  u.reload = RELOAD_H;
  u.orders = [];
  const cover = shield(s, x);
  const stopped = Math.min(Math.round(n * cover), Math.floor(s.interceptors / 1.5));
  if (x.owner === 'TWN') s.interceptors -= Math.round(stopped * 1.5);
  const hits = n - stopped;
  x.health = Math.max(0, x.health - hits * HIT[x.kind]);
  x.struck = s.t;
  s.salvos.push({ from: { x: u.x, y: u.y }, to: { x: x.x, y: x.y }, t: s.t, side: 'CHN' });
  if (x.kind === 'airfield') for (const w of s.units) {
    if (w.arm !== 'air' || !alive(w) || w.field !== x.id || dist(w, w.home) > 30) continue;
    /** guess: a hit on a field catches aircraft on the ground; Taiwan's are half sheltered. */
    const caught = Math.min(0.5, hits / 200) * (w.side === 'TWN' ? 0.5 : 1);
    hurt(s, w, caught * w.power0);
  }
  if (x.owner === 'JPN') s.strikes.kadena += 1;
  if (x.kinds.includes('city') && x.kind === 'city') s.strikes.cities += 1;
  if (x.kinds.includes('power')) s.strikes.power += 1;
  alert(s);
  say(s, `Rocket Force fires ${n} missiles at ${x.name}: ${stopped} intercepted, ${x.kind === 'airfield' ? 'runways' : x.kind === 'sam' ? 'launchers' : x.kind === 'port' ? 'quays' : x.kind === 'power' ? 'the plant' : 'the city'} at ${Math.round(x.health * 100)}%`, x.owner === 'JPN');
}

/** The share of incoming missiles the defenders can stop over a site (guess: up to 45% under a full battery, 30% at Kadena). */
function shield(s: State, p: Pt & { owner?: Side }): number {
  return p.owner === 'JPN' ? 0.3 : 0.45 * samCover(s, p);
}

/** A wing's strike lands: it wrecks a site or hurts a formation, then the wing turns for home. */
function strike(s: State, w: Unit, o: Order) {
  const sup = w.supply, planes = aircraftOf(w);
  w.sorties = Math.max(0, w.sorties - planes * 0.5);
  if (o.site >= 0) {
    const x = s.sites[o.site];
    /** guess: 50 aircraft take 0.3 off a site's health. */
    x.health = Math.max(0, x.health - planes * 0.006 * sup);
    x.struck = s.t;
    say(s, `${short(w)} strikes ${x.name}: ${Math.round(x.health * 100)}% left`);
  } else if (o.unit >= 0) {
    const t = s.units[o.unit];
    if (alive(t) && dist(t, w) < COVER_R) {
      /** guess: a strike does 0.4 of the wing's power in damage, less against a dug-in or sheltered target. */
      hurt(s, t, 0.4 * powerNow(w) * sup / defence(s, t));
      say(s, `${short(w)} strikes ${short(t)} near ${placeName(t)}`);
    }
  }
  w.orders = [{ verb: 'move', to: { ...w.home }, unit: -1, site: -1 }];
  plan(s, w);
}

/** A wing lands at a new field and makes it home; its crews and stores catch up, so it starts with no sorties ready. */
function rebase(s: State, w: Unit, site: number) {
  const k = s.sites[site];
  w.home = { x: k.x, y: k.y }; w.field = site; w.sorties = 0; w.posture = 'cover';
  say(s, `${short(w)} moves up to ${k.name}`);
}

/** Take `power` worth of strength off a formation, with the crew it kills, sunk lift and broken units. */
export function hurt(s: State, u: Unit, power: number) {
  if (!alive(u) || power <= 0) return;
  const before = u.frac;
  u.frac = Math.max(0, u.frac - power / Math.max(1e-6, u.power0 || 1));
  lost(s, u, before);
}

function lost(s: State, u: Unit, before: number) {
  const gone = before - u.frac;
  if (gone <= 0) return;
  s.casualties[u.side] += gone * u.crew0;
  if (u.arm === 'army' && u.phase === 'afloat') for (const id of u.carriers) {
    const c = s.units[id], b = c.frac;
    c.frac = Math.max(0, c.frac * u.frac / before);
    s.liftLost += (b - c.frac) * c.lift0;
    s.casualties.CHN += (b - c.frac) * c.crew0;
  }
  if (u.arm === 'lift') s.liftLost += gone * u.lift0;
  if (u.frac < BREAK) breakUnit(s, u);
}

function breakUnit(s: State, u: Unit) {
  if (u.dead) return;
  u.dead = true;
  for (const id of u.carriers) { const c = s.units[id]; c.carrying = -1; c.dead = true; s.liftLost += liftOf(c); }
  u.carriers = [];
  if (u.arm === 'tanker') return;
  const verb = u.arm === 'fleet' || u.arm === 'lift' ? 'is sunk or scattered' : u.arm === 'air' ? 'is shot out of the sky' : u.phase === 'afloat' ? 'is lost at sea with its ships' : 'breaks';
  say(s, `${short(u)} ${verb} near ${placeName(u)}`, u.side === 'CHN' || u.arm === 'army');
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

/** Tokens that hold ground and so never overlap an enemy of the same kind: armies ashore, and warships. */
const solid = (u: Unit): 'land' | 'sea' | null => (u.arm === 'army' && u.phase !== 'afloat' && u.phase !== 'embark' ? 'land' : u.arm === 'fleet' ? 'sea' : null);

/** True when standing at p would put u closer than SEP to an enemy token it is at war with, on the same surface. */
function crowded(s: State, u: Unit, p: Pt): boolean {
  const m = solid(u);
  if (!m) return false;
  const sep = SEP[m];
  for (const o of s.units) {
    if (solid(o) !== m || !alive(o) || !atWar(s, u.side, o.side)) continue;
    if (Math.abs(o.x - p.x) < sep && Math.abs(o.y - p.y) < sep && dist(o, p) < sep && dist(o, p) < dist(o, u)) return true;
  }
  return false;
}

function move(s: State) {
  for (const u of s.units) {
    if (u.phase === 'offmap') {
      if (s.crisisAt >= 0 && s.t >= s.crisisAt + u.enterHours) { u.phase = 'idle'; say(s, `${u.name} arrives from the east`); }
      continue;
    }
    if (u.dead || u.carrying >= 0) continue;
    if (u.reload > 0) u.reload -= DT;
    if (u.orders[0]?.verb === 'salvo') { if (u.reload <= 0) fireSalvo(s, u, u.orders[0].site); continue; }
    if (grounded(s, u)) continue;
    if (u.orders[0]?.unit >= 0 && s.t >= u.replanAt && u.phase !== 'afloat' && u.phase !== 'landing' && u.phase !== 'embark') plan(s, u);
    const o = u.orders[0];
    const leg = u.legs[0];
    if (!leg && u.arm === 'tanker') continue;
    if (!leg) {
      if (o) {
        if (o.verb === 'strike') { strike(s, u, o); continue; }
        if (o.verb === 'rebase') { rebase(s, u, o.site); u.orders.shift(); u.phase = 'idle'; continue; }
        const done = u.orders.shift()!;
        u.posture = done.verb === 'move' || done.verb === 'land' || done.verb === 'attack' ? (u.posture === 'withdraw' ? 'withdraw' : 'hold') : done.verb;
        if (u.orders.length) plan(s, u);
      }
      if (u.phase !== 'idle' && u.arm === 'army' && u.posture === 'withdraw' && !u.engaged) u.posture = 'hold';
      u.phase = 'idle';
      continue;
    }
    if (leg.kind === 'embark') { embark(s, u, leg); continue; }
    if (leg.kind === 'landing') { land(s, u, leg); continue; }
    const speed = speedOf(u, leg.medium);
    u.phase = leg.medium === 'sea' && u.arm === 'army' ? 'afloat' : 'march';
    let budget = speed * DT;
    while (budget > 0 && leg.path.length) {
      const w = leg.path[0], d = dist(u, w);
      const nx = d <= budget ? w.x : u.x + (w.x - u.x) * budget / d, ny = d <= budget ? w.y : u.y + (w.y - u.y) * budget / d;
      if (crowded(s, u, { x: nx, y: ny })) { budget = 0; break; }
      if (d <= budget) { u.x = w.x; u.y = w.y; leg.path.shift(); budget -= d; }
      else { u.x = nx; u.y = ny; budget = 0; }
    }
    if (!leg.path.length) u.legs.shift();
    for (const id of u.carriers) { const c = s.units[id]; c.px = c.x; c.py = c.y; c.x = u.x; c.y = u.y; }
  }
}

/** The open-sea point where ships meet troops loading at a quay. */
const berth = (quay: Pt) => centreOf(nearestCell(G, quay, 'sea'));

/** An army at the quay calls the nearest free lift groups to it, waits for them, and loads. */
function embark(s: State, u: Unit, leg: Extract<Leg, { kind: 'embark' }>) {
  if (u.phase !== 'embark') {
    if (!u.carriers.length) {
      const taken = new Set(s.units.flatMap((x) => (x.dead ? [] : x.carriers)));
      const free = s.units.filter((c) => c.side === u.side && c.arm === 'lift' && alive(c) && c.carrying < 0 && !taken.has(c.id))
        .sort((a, b) => dist(a, leg.quay) - dist(b, leg.quay));
      let cap = 0;
      const pick: Unit[] = [];
      for (const c of free) { if (cap >= menOf(u)) break; pick.push(c); cap += liftOf(c); }
      if (cap < menOf(u)) { u.waitingLift = true; return; }
      for (const c of pick) { c.orders = [{ verb: 'move', to: berth(leg.quay), unit: -1, site: -1 }]; plan(s, c); }
      u.carriers = pick.map((c) => c.id);
    }
    const out = u.carriers.map((id) => s.units[id]).filter((c) => dist(c, berth(leg.quay)) > 6);
    u.waitingLift = out.length > 0;
    if (u.waitingLift) return;
    for (const id of u.carriers) { const c = s.units[id]; c.carrying = u.id; c.orders = []; c.legs = []; }
    u.phase = 'embark'; u.timer = leg.hours;
  }
  u.timer -= DT;
  if (u.timer <= 0) { u.legs.shift(); u.phase = 'afloat'; }
}

/** Coming ashore over a beach or through a held port; the ships then sail home. */
function land(s: State, u: Unit, leg: Extract<Leg, { kind: 'landing' }>) {
  if (u.phase !== 'landing') {
    u.phase = 'landing'; u.timer = leg.hours;
    const near = s.units.filter((o) => o.side !== u.side && alive(o) && onLand(o) && dist(o, leg.beach) < SEP.land).sort((a, b) => dist(a, leg.beach) - dist(b, leg.beach))[0];
    let p = leg.beach;
    if (near) {
      const d = Math.max(1, dist(near, p)), q = { x: near.x + (p.x - near.x) * SEP.land / d, y: near.y + (p.y - near.y) * SEP.land / d };
      if (G.land[cellOf(q)]) p = q;
    }
    u.x = p.x; u.y = p.y;
    if (u.side === 'CHN' && G.owner[cellOf(leg.beach)] === OWNER_CODE.TWN) {
      declare(s, 'TWN');
      if (!leg.port && !s.beaches.some((b) => dist(b, leg.beach) < 20)) s.beaches.push({ ...leg.beach, t: s.t });
      say(s, `${short(u)} ${leg.port ? 'unloads at' : 'lands near'} ${placeName(leg.beach)}`, s.ashoreSince < 0);
    }
  }
  u.timer -= DT * (u.engaged ? 0.5 : 1);
  if (u.timer <= 0) {
    u.legs.shift(); u.phase = 'idle';
    for (const id of u.carriers) {
      const c = s.units[id];
      c.carrying = -1;
      c.orders = [{ verb: 'move', to: { ...c.home }, unit: -1, site: -1 }];
      plan(s, c);
    }
    u.carriers = [];
  }
}

function speedOf(u: Unit, medium: 'land' | 'sea' | 'air'): number {
  if (medium === 'air') return SPEED.air;
  if (medium === 'sea') return u.arm === 'army' ? SPEED.afloat : u.arm === 'lift' ? SPEED.lift : u.arm === 'tanker' ? SPEED.tanker : SPEED.fleet;
  /** guess: a formation in contact moves at 40%; one short of supply slows toward half speed. */
  return SPEED.army / roughCost(G.rug[cellOf(u)]) * (u.engaged ? 0.4 : 1) * (0.5 + 0.5 * u.supply);
}

/** Helicopter brigades do not fight for the air and count a third as much over a battle (guess). */
const fighter = (w: Unit) => w.range >= 500;

/** A wing on station: away from its field, not in transit, not grounded. */
const onStation = (s: State, w: Unit) => w.arm === 'air' && alive(w) && !w.legs.length && !grounded(s, w) && w.sorties > 0;

/**
 * Air over a point for `side`: its wings on station there against the enemy's (guess: up to 1.5 when one side alone holds the
 * air, down to 0.5). Taiwan's SAM batteries do not fly; they thin out Chinese wings over the point, by up to 70% under a full battery.
 */
export function airMod(s: State, side: Side, p: Pt): number {
  let a = 0, e = 0;
  const mine = (x: Side) => x === side || (side !== 'CHN' && x !== 'CHN');
  const denied = s.war.TWN ? 1 - 0.7 * samCover(s, p) : 1;
  for (const w of s.units) {
    if (!onStation(s, w) || Math.abs(w.x - p.x) > COVER_R || dist(w, p) > COVER_R) continue;
    const f = powerNow(w) * w.supply * (fighter(w) ? 1 : 0.3) * (w.side === 'CHN' ? denied : 1);
    if (mine(w.side)) a += f; else if (atWar(s, side, w.side)) e += f;
  }
  return a + e > 0 ? 1 + 0.5 * (a - e) / (a + e) : 1;
}

/** How strongly Taiwan's batteries cover a point: the best battery's health while interceptors last. */
export function samCover(s: State, p: Pt): number {
  if (s.interceptors <= 0) return 0;
  let best = 0;
  for (const b of s.sites) if (b.kind === 'sam' && b.holder === 'TWN' && dist(b, p) < SAM_R) best = Math.max(best, b.health);
  return best;
}

/** How hard a formation is to hurt where it stands (guess): cities 1.6, rough ground up to 1.5, afloat 0.5, coming ashore 0.7, pulling back 1.5. */
export function defence(s: State, u: Unit): number {
  if (u.phase === 'afloat') return 0.5;
  if (u.phase === 'landing') return 0.7;
  if (u.arm !== 'army') return 1;
  const back = u.posture === 'withdraw' ? 1.5 : 1;
  if (s.sites.some((k) => k.kinds.includes('city') && Math.abs(k.x - u.x) < 8 && dist(k, u) < 8)) return 1.6 * back;
  return (1 + 0.5 * Math.min(1, G.rug[cellOf(u)])) * back;
}

/** Taiwan's readiness: fire scales with it, so a blow before Taiwan is ready lands harder. */
export const readiness = (s: State, u: Unit) => (u.side === 'TWN' && u.arm === 'army' ? s.ready : 1);

/** Which law applies when a fires on b, and its reach in km, or null when a cannot reach b at all. */
function law(a: Unit, b: Unit): { k: number; reach: number } | null {
  if (a.phase === 'afloat' || a.phase === 'embark' || a.arm === 'lift' || a.arm === 'tanker' || a.arm === 'missile' || a.arm === 'air') return null;
  if (b.arm === 'air' || b.arm === 'missile' || b.arm === 'tanker' || b.carrying >= 0) return null;
  if (a.role === 'coastal') return b.arm === 'fleet' || b.arm === 'lift' || b.phase === 'afloat' ? { k: b.phase === 'afloat' || b.arm === 'lift' ? K.navalLift : K.coastal, reach: REACH.coastal } : null;
  if (a.arm === 'fleet') {
    if (b.arm === 'fleet') return { k: K.naval, reach: REACH.naval };
    if (b.phase === 'afloat' || b.arm === 'lift') return { k: K.navalLift, reach: REACH.naval };
    return b.phase === 'landing' ? { k: K.beach * 0.5 * TUNE.land, reach: REACH.beach } : null;
  }
  if (onLand(a) && b.arm === 'army') {
    if (b.phase === 'afloat') return null;
    if (b.phase === 'landing') return { k: K.beach * TUNE.land, reach: REACH.beach };
    return { k: K.land * TUNE.land, reach: REACH.land };
  }
  return null;
}

function fight(s: State) {
  const live = s.units.filter(alive);
  const dmg = new Float64Array(s.units.length);
  for (const u of live) u.engaged = false;
  let fresh: [Unit, Unit] | null = null;
  for (const a of live) {
    if (a.arm === 'air') { airFight(s, a, live, dmg); continue; }
    const targets: { b: Unit; k: number }[] = [];
    let total = 0;
    for (const b of live) {
      if (!atWar(s, a.side, b.side)) continue;
      const l = law(a, b);
      if (!l || Math.abs(a.x - b.x) > l.reach || dist(a, b) > l.reach) continue;
      targets.push({ b, k: l.k });
      total += powerNow(b);
    }
    if (!targets.length) continue;
    const air = airMod(s, a.side, a), ready = readiness(s, a), out = a.posture === 'withdraw' ? 0.3 : 1;
    const fire = powerNow(a) * a.supply * air * ready * out * DT;
    for (const { b, k } of targets) {
      const d = k * fire * (powerNow(b) / total) / defence(s, b);
      dmg[b.id] += d;
      if (onLand(a) && b.arm === 'army') joinBattle(s, a, b, air, ready);
      if (!fresh && s.t - s.lastContact > 12) fresh = [a, b];
      b.engaged = true;
    }
    a.engaged = true;
  }
  if (fresh) {
    const [a, b] = fresh, text = `Contact: ${short(a)} meets ${short(b)} near ${placeName(b)}`;
    wake(s, 'contact', text);
    say(s, text);
  }
  if (live.some((u) => u.engaged)) s.lastContact = s.t;
  for (const u of live) if (dmg[u.id]) hurt(s, u, dmg[u.id]);
}

/** A wing on station fights enemy wings near it and bleeds to SAM batteries over it; at home it is safe from batteries. */
function airFight(s: State, w: Unit, live: Unit[], dmg: Float64Array) {
  if (!onStation(s, w)) return;
  const away = dist(w, w.home) > 30;
  for (const e of live) {
    if (!fighter(w) || e.arm !== 'air' || !atWar(s, w.side, e.side) || !onStation(s, e) || dist(w, e) > 2 * COVER_R) continue;
    if (!away && dist(e, e.home) <= 30) continue;
    dmg[e.id] += K.airAir * TUNE.air * powerNow(w) * w.supply * DT;
    w.engaged = e.engaged = true;
  }
  if (w.side !== 'CHN' || !s.war.TWN || !away) return;
  for (const b of s.sites) {
    if (b.kind !== 'sam' || b.holder !== 'TWN' || b.health <= 0.05 || s.interceptors <= 0 || dist(b, w) > SAM_R) continue;
    /** guess: a full battery of 50 launchers kills 1.2% of a wing over it an hour, two interceptors spent per aircraft. */
    const share = 0.012 * TUNE.air * b.health * b.launchers / 50 * DT;
    dmg[w.id] += share * w.power0;
    s.interceptors = Math.max(0, s.interceptors - 2 * share * w.aircraft0);
    w.engaged = true;
  }
}

// ---- Every game hour ------------------------------------------------------------------------------

function hourly(s: State) {
  supply(s);
  sorties(s);
  repair(s);
  tankers(s);
  holdKeys(s);
  fog(s);
  buildup(s);
  aiTurn(s);
  closeBattles(s);
  will(s);
  field(s);
  s.salvos = s.salvos.filter((x) => s.t - x.t < 3);
}

function supply(s: State) {
  const heldPorts = s.sites.filter((k) => k.holder === 'CHN' && k.owner !== 'CHN' && k.kinds.includes('port'));
  const blackout = s.lng <= 0 || powerLeft(s) < 0.5;
  for (const u of s.units) {
    if (!alive(u)) continue;
    if (u.arm === 'air') { u.supply = Math.max(0.2, Math.min(1, 1.3 - dist(u.home, u) / u.range)); continue; }
    if (u.arm !== 'army' || u.phase === 'afloat') { u.supply = 1; continue; }
    const owner = G.owner[cellOf(u)];
    if ((u.side === 'CHN' && owner === 1) || (u.side === 'TWN' && owner === 2)) { u.supply = u.side === 'TWN' && blackout ? 0.85 : 1; continue; }
    /** guess: a held port feeds 150 km at its health, fading to nothing at 300; a beach feeds 0.8 within 50 km at first and only 0.3 after four days. */
    let best = 0.2;
    for (const k of heldPorts) best = Math.max(best, (0.4 + 0.6 * k.health) * Math.min(1, 1 - (dist(k, u) - 150) / 150));
    for (const b of s.beaches) best = Math.max(best, beachSupply(s, b) * Math.min(1, 1 - (dist(b, u) - 50) / 80));
    u.supply = best;
  }
}

export const beachSupply = (s: State, b: { t: number }) => 0.8 - 0.5 * Math.min(1, (s.t - b.t) / 96);

/** Share of Taiwan's big power plants still running (by weight). */
export function powerLeft(s: State): number {
  let all = 0, up = 0;
  for (const k of s.sites) if (k.kinds.includes('power')) { all += k.weight; up += k.weight * (k.holder === 'TWN' ? k.health : 0); }
  return all ? up / all : 1;
}

/** Wings fly sorties out of their field's health: covering far away spends faster than the field can turn them round. */
const FIELD_CAP = 120;

function sorties(s: State) {
  for (const w of s.units) {
    if (w.arm !== 'air' || !alive(w)) continue;
    const planes = aircraftOf(w), field = w.field >= 0 ? s.sites[w.field] : null, health = field ? field.health : 1;
    const atHome = dist(w, w.home) < 30;
    /** guess: two sorties an aircraft a day from a whole field; a wing on station far out spends half again as many. */
    const crowd = field ? s.units.filter((x) => x.field === w.field && alive(x)).reduce((a, x) => a + aircraftOf(x), 0) : planes;
    /** guess: a field turns round up to 120 aircraft at full rate; more than that share its crews. */
    const share = Math.min(1, FIELD_CAP / Math.max(1, crowd));
    if (atHome) w.sorties = Math.min(2 * planes, w.sorties + planes * 2 / 24 * health * share);
    else if (!w.legs.length) w.sorties -= planes * 2 / 24 * (0.5 + dist(w, w.home) / w.range);
    if (w.sorties <= 0 && !atHome && w.orders[0]?.to !== w.home) {
      w.sorties = 0;
      w.orders = [{ verb: 'move', to: { ...w.home }, unit: -1, site: -1 }];
      plan(s, w);
      if (w.side === 'CHN') say(s, `${short(w)} is out of sorties and turns for home`);
    }
  }
}

function repair(s: State) {
  for (const k of s.sites) if (k.holder === k.owner && k.health < 1) k.health = Math.min(1, k.health + REPAIR[k.kind] / 24);
  if (s.alertAt >= 0) s.ready += (1 - s.ready) / READY_H;
}

/** Tankers sail for Taiwan's terminals; a blockading fleet turns them back unless US warships escort the approach. */
function tankers(s: State) {
  if (s.t >= s.nextTanker) {
    s.nextTanker += TANKER_EVERY;
    const lane = s.lanes[s.tankerSeq++ % s.lanes.length], port = s.sites[lane.port];
    const from = project(lane.name.startsWith('Taichung') ? 118.8 : 121.2, 20.6);
    const id = s.units.length;
    s.units.push({
      id, side: 'TWN', arm: 'tanker', name: `LNG tanker ${s.tankerSeq}`, kit: 'ship', role: 'line', x: from.x, y: from.y, px: from.x, py: from.y,
      men0: 30, crew0: 30, frac: 1, power0: 1, aircraft0: 0, lift0: 0, folded: [], label: 'guess', source: 'a cargo every 30 h', home: from, field: -1, range: 0,
      orders: [{ verb: 'move', to: centreOf(nearestCell(G, port, 'sea')), unit: -1, site: lane.port }], legs: [], posture: 'hold', phase: 'idle', timer: 0, waitingLift: false,
      supply: 1, engaged: false, enterHours: 0, carrying: -1, carriers: [], sorties: 0, reload: 0, seen: null, visible: false, tseen: null, tvisible: false, dead: false, replanAt: 0, battle: -1,
    });
    plan(s, s.units[id]);
  }
  s.lng = Math.max(0, s.lng - 1 / 24);
  for (const t of s.units) {
    if (t.arm !== 'tanker' || t.dead) continue;
    const o = t.orders[0];
    if (!o) { t.dead = true; continue; }
    if (o.site >= 0 && !t.legs.length) {
      const port = s.sites[o.site];
      const got = port.holder === 'TWN' ? CARGO_DAYS * port.health : 0;
      s.lng = Math.min(LNG_DAYS, s.lng + got);
      if (s.crisisAt >= 0) say(s, got > 0.05 ? `${t.name} unloads at ${port.name}: ${got.toFixed(1)} days of gas` : `${t.name} cannot unload at ${port.name}`);
      t.dead = true;
      continue;
    }
    if (o.site < 0) continue;
    const lane = s.lanes.find((l) => dist(l, t) < LANE_R);
    if (!lane) continue;
    const block = blockade(s, lane), escort = escortOf(s, lane);
    if (!block) continue;
    if (escort && s.pending?.tanker !== t.id && !(t as Unit & { passed?: boolean }).passed) {
      if (!s.pending) {
        s.pending = { kind: 'escort', tanker: t.id, escort: escort.id, lane: lane.name, t: s.t };
        wake(s, 'decision', `A tanker under US escort enters the ${lane.name}`);
        say(s, `${t.name} enters the ${lane.name} under US escort: let it pass or fire on the American ship`, true);
      }
      continue;
    }
    if (escort) continue;
    t.orders = [{ verb: 'move', to: { ...t.home }, unit: -1, site: -1 }];
    plan(s, t);
    if (s.crisisAt < 0) s.crisisAt = s.t;
    say(s, `China turns back ${t.name} in the ${lane.name}`, !s.chronicle.some((l) => l.text.startsWith('China turns back')));
  }
  if (s.pending && s.t - s.pending.t >= 3) letPass(s);
}

/** A Chinese fleet blockading inside the approach. */
export const blockade = (s: State, l: Lane) => s.units.find((u) => u.side === 'CHN' && u.arm === 'fleet' && alive(u) && !u.legs.length && (u.posture === 'blockade' || u.posture === 'patrol') && dist(u, l) < LANE_R) ?? null;
/** A US fleet escorting inside the approach. */
export const escortOf = (s: State, l: Lane) => s.units.find((u) => u.side === 'USA' && u.arm === 'fleet' && alive(u) && !u.legs.length && dist(u, l) < LANE_R) ?? null;

/** The player's answer to an escorted tanker: let it through. */
export function letPass(s: State) {
  const p = s.pending;
  if (!p) return;
  (s.units[p.tanker] as Unit & { passed?: boolean }).passed = true;
  s.pending = null;
  say(s, `China lets the escorted tanker through the ${p.lane}`);
}

/** The player's answer to an escorted tanker: fire on the American escort, which is war with the United States. */
export function fireOnEscort(s: State) {
  const p = s.pending;
  if (!p) return;
  s.pending = null;
  s.strikes.usShips += 1;
  declare(s, 'USA');
  const t = s.units[p.tanker], e = s.units[p.escort];
  hurt(s, t, t.power0);
  hurt(s, e, 0.15 * e.power0);
  say(s, `China fires on the US escort in the ${p.lane}; the tanker burns`, true);
}

function holdKeys(s: State) {
  if (!s.war.TWN) return;
  for (const k of s.sites) {
    if (k.owner !== 'TWN') continue;
    const near = { CHN: false, TWN: false }, on = { CHN: false, TWN: false };
    for (const u of s.units) {
      if (!alive(u) || !onLand(u) || u.phase === 'landing') continue;
      if (Math.abs(u.x - k.x) > 20 || Math.abs(u.y - k.y) > 20) continue;
      const side = u.side === 'CHN' ? 'CHN' : 'TWN', d = dist(u, k);
      if (d < 20) near[side] = true;
      if (d < 10) on[side] = true;
    }
    const was = k.holder;
    if (on.CHN && !near.TWN) k.holder = 'CHN';
    else if (on.TWN && !near.CHN) k.holder = 'TWN';
    if (k.holder === was) continue;
    if (k.holder === 'CHN') s.lastGain = s.t;
    if (k.weight > 0) say(s, k.holder === 'CHN' ? `China takes ${k.name}${k.weight ? ` (Taiwan's will -${k.weight})` : ''}` : `Taiwan retakes ${k.name}`, k.weight >= 3);
    else if (k.kind === 'airfield' || k.kind === 'sam') say(s, k.holder === 'CHN' ? `China overruns ${k.name}` : `Taiwan retakes ${k.name}`);
  }
}

/**
 * What each side sees (guess): China by its forces and coastal radars, Taiwan by its own radars and the US and
 * Taiwanese watch on the Fujian coast. Soldiers see 30 km; ships 120 km for ships and aircraft and 40 km for troops; wings
 * aloft 180 km; radars 300 km for ships and aircraft. Taiwan also sees Chinese troops within 60 km of the Fujian coast.
 */
const CHN_RADARS = [[119.8, 25.5], [118.1, 24.4], [116.7, 23.3], [120.9, 27.9]].map(([lon, lat]) => project(lon, lat));
const TWN_RADARS = [[121.0, 24.55], [120.2, 23.0], [121.6, 24.0], [119.6, 23.6]].map(([lon, lat]) => project(lon, lat));
const FUJIAN_COAST = [[119.5, 25.9], [118.6, 24.9], [117.9, 24.3], [119.0, 25.4], [120.2, 27.0], [117.1, 23.6]].map(([lon, lat]) => project(lon, lat));

function fog(s: State) {
  for (const watcher of ['CHN', 'TWN'] as const) {
    const eyes = s.units.filter((u) => alive(u) && (watcher === 'CHN' ? u.side === 'CHN' : u.side === 'TWN' || u.side === 'USA') && u.arm !== 'tanker' && u.arm !== 'missile');
    const radars = watcher === 'CHN' ? CHN_RADARS : TWN_RADARS;
    for (const u of s.units) {
      const enemy = watcher === 'CHN' ? u.side !== 'CHN' : u.side === 'CHN';
      if (!enemy || !alive(u) || u.arm === 'tanker' || u.carrying >= 0) { if (watcher === 'CHN') u.visible = false; else u.tvisible = false; continue; }
      const surf = u.arm !== 'army' && u.arm !== 'missile' || u.phase === 'afloat';
      let seen = surf && radars.some((r) => dist(r, u) < 300);
      if (!seen && watcher === 'TWN' && (u.arm === 'army' || u.arm === 'lift')) seen = FUJIAN_COAST.some((c) => dist(c, u) < 60);
      for (const e of eyes) {
        if (seen) break;
        const d = dist(e, u);
        if (e.arm === 'army') seen = d < 30;
        else if (e.arm === 'fleet' || e.arm === 'lift') seen = d < (surf ? 120 : 40);
        else if (e.arm === 'air') seen = d < 180 && dist(e, e.home) > 5;
      }
      if (watcher === 'CHN') { u.visible = seen; if (seen) u.seen = { x: u.x, y: u.y, t: s.t }; }
      else { u.tvisible = seen; if (seen) u.tseen = { x: u.x, y: u.y, t: s.t }; }
    }
  }
}

/** Taiwan reads a buildup from what it sees: troops loading or waiting at Fujian quays, lift groups at sea, a blockade. */
function buildup(s: State) {
  if (s.alertAt >= 0) return;
  const loading = s.units.filter((u) => u.side === 'CHN' && alive(u) && u.tvisible && (u.waitingLift || u.phase === 'embark' || u.phase === 'afloat' || u.arm === 'lift' && u.legs.length)).length;
  const blockading = s.lanes.some((l) => blockade(s, l));
  /** guess: six or more groups seen massing on the Fujian coast read as an invasion coming. */
  const massing = s.units.filter((u) => u.side === 'CHN' && u.arm === 'army' && alive(u) && u.tvisible && FUJIAN_COAST.some((c) => dist(c, u) < 60)).length;
  if (loading >= 2 || blockading || massing >= 6) alert(s);
}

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
  const armies = s.units.filter((u) => alive(u) && onLand(u));
  if (!armies.some((u) => u.side === 'CHN' && G.owner[cellOf(u)] === 2)) { s.front = new Float32Array(0); return; }
  const c = new Float32Array(FW * FH), t = new Float32Array(FW * FH);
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

export const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : `${Math.round(n)}`);
