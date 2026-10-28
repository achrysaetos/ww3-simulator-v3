// Formations: the named units every soldier, sailor and airman belongs to.
//
// A region's force cells stay the truth: battles, strikes, supply, recruits and reinforcements change
// the cells as they always did, and every reader counts them through the day's tally. Formations
// divide each (region, owner, force kind) group among named units. Each day after the laws, reconcile() makes the
// formations in every group add up to its cells again: losses fall on all of them in proportion, and
// new people top up the formations below their full strength before the rest joins the group's
// garrison. A move carries whole formations; a share of a place is made of whole formations and, for
// the last of it, a detachment split off one.
//
// Formations sit in preallocated typed arrays so that saves, forks and fingerprints copy them like the
// rest of the state. A dead slot has alive 0 and is reused.

import { EQUIP_KINDS, FORCE_KINDS, equipBase, forceBase, type EquipKind, type Geography, type Label, type State } from './world';

/** What a tally counts for each (region, owner): its people by service, then its heavy kit in systems, in EQUIP order. */
export const TALLY = { troops: 0, sailors: 1, airmen: 2, armour: 3, artillery: 4, airDefence: 5 } as const;
export const TALLY_KINDS = 6;
export type TallyKind = (typeof TALLY)[keyof typeof TALLY];

/**
 * The forces and kit standing in each (region, owner), counted after each day's writes. Every reader
 * counts forces here and never in the cells, so where forces are held can change behind it. It is
 * scratch: rebuilt after the step applies its reactions and when a game is opened, never saved.
 */
export interface Tally {
  /** [(region * owners + owner) * TALLY_KINDS + kind]. */
  readonly amount: Float64Array;
  /** Per (region, owner), 0 to 1: the state's own readiness, which the laws change during the day. */
  readonly readiness: Float64Array;
}

export const createTally = (g: Geography, s: State): Tally => ({ amount: new Float64Array(g.regions.length * g.owners.length * TALLY_KINDS), readiness: s.readiness });

/** Count today's force and kit cells into the tally. */
export function tallyOf(g: Geography, s: State, out: Tally) {
  const a = s.amount, t = out.amount;
  for (let f = forceBase(g), e = equipBase(g), o = 0; o < t.length; f += FORCE_KINDS, e += EQUIP_KINDS, o += TALLY_KINDS) {
    t[o] = a[f];
    t[o + 1] = a[f + 1];
    t[o + 2] = a[f + 2];
    t[o + 3] = a[e];
    t[o + 4] = a[e + 1];
    t[o + 5] = a[e + 2];
  }
}

export const forcesAt = (t: Tally, O: number, r: number, o: number, k: TallyKind) => t.amount[(r * O + o) * TALLY_KINDS + k];
/** The tally kind counting one kind of kit. */
export const kitKind = (e: EquipKind) => (TALLY.armour + e) as TallyKind;
export const kitAt = (t: Tally, O: number, r: number, o: number, e: EquipKind) => t.amount[(r * O + o) * TALLY_KINDS + kitKind(e)];
/** Troops, sailors and airmen together. */
export function forceTotal(t: Tally, O: number, r: number, o: number): number {
  const i = (r * O + o) * TALLY_KINDS, a = t.amount;
  return a[i] + a[i + 1] + a[i + 2];
}

/** A formation from the snapshot: a sourced army unit, or a fleet or air wing named for its base region. */
export interface FormationDef {
  readonly name: string;
  /** The larger command it belongs to ("71st Group Army"), or ''. */
  readonly parent: string;
  readonly owner: number;
  /** Its force kind: FORCE.troops for an army unit, ships for a fleet, planes for an air wing. */
  readonly arm: number;
  readonly label: Label;
  readonly source: string;
}

/** How a formation got its name: from the snapshot, split off one, or gathered in a region. */
export const NAMING = { def: 0, detachment: 1, garrison: 2 } as const;

/** Most formations alive at once. The snapshot fields about 700; splits and garrisons take the rest. */
export const MAX_FORMATIONS = 4096;

export interface Formations {
  readonly alive: Uint8Array;
  readonly owner: Int16Array;
  readonly region: Int32Array;
  /** Force kind: troops, ships or planes. */
  readonly arm: Uint8Array;
  /** Its people: troops, sailors or aircrew and ground crew. */
  readonly people: Float64Array;
  /** [f * EQUIP_KINDS + e]: armour, artillery and air defence systems; army formations only. */
  readonly kit: Float64Array;
  /** People at full strength, which new recruits top it up to. */
  readonly full: Float64Array;
  readonly naming: Uint8Array;
  /** For NAMING.def and detachment: the def index; for garrison: the region it was gathered in. */
  readonly nameOf: Int32Array;
  /** Days of battle its people have lived through, on average: new people dilute it. */
  readonly seasoned: Float32Array;
  /** How many formations have held this slot: a record names a formation by slot and generation. */
  readonly gen: Uint32Array;
}

export function createFormations(): Formations {
  const M = MAX_FORMATIONS;
  return {
    alive: new Uint8Array(M), owner: new Int16Array(M), region: new Int32Array(M), arm: new Uint8Array(M),
    people: new Float64Array(M), kit: new Float64Array(M * EQUIP_KINDS), full: new Float64Array(M),
    naming: new Uint8Array(M), nameOf: new Int32Array(M), seasoned: new Float32Array(M), gen: new Uint32Array(M),
  };
}

const ARM_WORD = ['garrison', 'fleet', 'air wing'] as const;

/**
 * What the player reads: "179th Combined Arms Brigade", "Detachment of 179th Combined Arms Brigade", "Fuzhou garrison",
 * for troops gathered on foreign ground "Taichung task force", and at sea "East China Sea fleet off Zhoushan".
 */
export function formationName(g: Geography, f: Formations, i: number): string {
  if (f.naming[i] === NAMING.garrison) {
    const at = g.regions[f.nameOf[i]], word = g.homeOwner[at.id] === f.owner[i] || f.arm[i] !== 0 ? ARM_WORD[f.arm[i]] : 'task force';
    return at.kind === 'sea' ? at.name.replace(at.province, `${at.province} ${word}`) : `${at.name} ${word}`;
  }
  const name = g.formations[f.nameOf[i]].name;
  return f.naming[i] === NAMING.detachment ? `Detachment of ${name}` : name;
}

/** The command a formation belongs to, or ''. */
export const formationParent = (g: Geography, f: Formations, i: number) => (f.naming[i] === NAMING.garrison ? '' : g.formations[f.nameOf[i]].parent);

function claim(f: Formations): number {
  const i = f.alive.indexOf(0);
  if (i < 0) throw new Error(`more than ${MAX_FORMATIONS} formations`);
  f.alive[i] = 1;
  f.gen[i]++;
  f.people[i] = f.full[i] = f.seasoned[i] = 0;
  f.kit.fill(0, i * EQUIP_KINDS, (i + 1) * EQUIP_KINDS);
  return i;
}

export function addFormation(f: Formations, owner: number, region: number, arm: number, people: number, naming: number, nameOf: number): number {
  const i = claim(f);
  f.owner[i] = owner;
  f.region[i] = region;
  f.arm[i] = arm;
  f.people[i] = f.full[i] = people;
  f.naming[i] = naming;
  f.nameOf[i] = nameOf;
  return i;
}

/** Split `people` off formation i as a detachment of it, with its share of the kit; returns the new one. */
export function split(f: Formations, i: number, people: number): number {
  const share = f.people[i] > 0 ? Math.min(1, people / f.people[i]) : 0;
  const j = addFormation(f, f.owner[i], f.region[i], f.arm[i], f.people[i] * share, f.naming[i] === NAMING.garrison ? NAMING.garrison : NAMING.detachment, f.nameOf[i]);
  f.full[j] = f.full[i] * share;
  f.full[i] -= f.full[j];
  f.seasoned[j] = f.seasoned[i];
  f.people[i] -= f.people[j];
  for (let e = 0; e < EQUIP_KINDS; e++) {
    const k = f.kit[i * EQUIP_KINDS + e] * share;
    f.kit[j * EQUIP_KINDS + e] = k;
    f.kit[i * EQUIP_KINDS + e] -= k;
  }
  return j;
}

/** The live formations of an owner in a region, of the given force kinds, in index order. */
export function formationsAt(f: Formations, region: number, owner: number, arms?: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (f.alive[i] && f.region[i] === region && f.owner[i] === owner && (!arms || arms.includes(f.arm[i]))) out.push(i);
  }
  return out;
}

/**
 * Whole formations making up `share` of what the owner has of one force kind in a region, splitting a
 * detachment off the last so the total is exact. The share is of everything there, but formations in
 * `busy` (already on the way somewhere) are not taken, so two orders never send the same people.
 * Smallest first, so a part of a place goes as its small units, and big formations stay whole.
 */
export function pickShare(f: Formations, region: number, owner: number, arm: number, share: number, busy: ReadonlySet<number>): number[] {
  const all = formationsAt(f, region, owner, [arm]);
  const here = all.filter((i) => !busy.has(i));
  const idle = here.reduce((a, i) => a + f.people[i], 0);
  let want = Math.min(idle, Math.max(0, Math.min(1, share)) * all.reduce((a, i) => a + f.people[i], 0));
  if (want <= 0) return [];
  if (want >= idle * (1 - 1e-9)) return here;
  here.sort((a, b) => f.people[a] - f.people[b] || a - b);
  const out: number[] = [];
  for (const i of here) {
    if (want <= 0) break;
    if (f.people[i] <= want * (1 + 1e-9)) {
      out.push(i);
      want -= f.people[i];
    } else {
      out.push(split(f, i, want));
      want = 0;
    }
  }
  return out;
}

/** Below this many people a formation is gone: its last few join whatever else stands there. */
const DEAD = 1;
/** guess: fewer newcomers than this join the formations already there instead of forming a garrison. */
const NEW_GARRISON = 100;

/**
 * Make the formations of every (region, owner, force kind) group add up to its cells, and their kit to
 * its kit cells. Losses shrink every formation in the group in proportion. Gains top up formations below
 * full strength, in proportion to what each lacks, and the rest joins the group's garrison, made if
 * there is none. A detachment standing idle beside the formation it came from rejoins it.
 */
export function reconcile(g: Geography, s: State, t: Tally, busy: ReadonlySet<number> = new Set(), only = -1) {
  const f = s.forms, O = g.owners.length, counted = t.amount;
  const groups = new Map<number, number[]>();
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || (only >= 0 && f.region[i] !== only)) continue;
    const key = (f.region[i] * O + f.owner[i]) * FORCE_KINDS + f.arm[i];
    const list = groups.get(key);
    if (list) list.push(i); else groups.set(key, [i]);
  }
  for (const list of groups.values()) rejoin(f, list, busy);
  // A group's key is (region * owners + owner) * FORCE_KINDS + force kind. Groups with formations first, then forces with none yet.
  for (const [key, list] of groups) fit(g, s, t, key, list);
  const [p0, p1] = only >= 0 ? [only * O, (only + 1) * O] : [0, g.regions.length * O];
  for (let ro = p0; ro < p1; ro++) {
    const at = ro * TALLY_KINDS, key = ro * FORCE_KINDS;
    if (counted[at] >= DEAD && !groups.has(key)) fit(g, s, t, key, []);
    if (counted[at + 1] >= DEAD && !groups.has(key + 1)) fit(g, s, t, key + 1, []);
    if (counted[at + 2] >= DEAD && !groups.has(key + 2)) fit(g, s, t, key + 2, []);
  }
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.people[i] < DEAD) f.alive[i] = 0;
}

function fit(g: Geography, s: State, t: Tally, key: number, list: number[]) {
  const O = g.owners.length, k = key % FORCE_KINDS, ro = (key - k) / FORCE_KINDS, o = ro % O, r = (ro - o) / O;
  fitPeople(s.forms, list, t.amount[ro * TALLY_KINDS + k], o, r, k);
  if (k === 0) fitKit(s.forms, t.amount, ro * TALLY_KINDS + TALLY.armour, list);
}

function fitPeople(f: Formations, list: number[], total: number, o: number, r: number, k: number) {
  let sum = 0;
  for (const i of list) sum += f.people[i];
  if (total <= sum) {
    const x = sum > 0 ? total / sum : 0;
    for (const i of list) f.people[i] *= x;
    return;
  }
  let gain = total - sum, short = 0;
  for (const i of list) short += Math.max(0, f.full[i] - f.people[i]);
  if (short > 0) {
    const x = Math.min(1, gain / short);
    for (const i of list) grow(f, i, Math.max(0, f.full[i] - f.people[i]) * x);
    gain -= Math.min(gain, short);
  }
  if (gain <= 0) return;
  let home = -1;
  for (const i of list) if (f.naming[i] === NAMING.garrison) { home = i; break; }
  if (home < 0 && gain < NEW_GARRISON && sum > 0) {
    const x = gain / sum;
    for (const i of list) grow(f, i, f.people[i] * x);
    return;
  }
  if (home < 0) list.push((home = addFormation(f, o, r, k, 0, NAMING.garrison, r)));
  grow(f, home, gain);
  f.full[home] = Math.max(f.full[home], f.people[home]);
}

/** A group's kit cells shared among its army formations: in proportion to what each holds, or to its people where none holds any. */
function fitKit(f: Formations, tally: Float64Array, at: number, list: readonly number[]) {
  for (let e = 0; e < EQUIP_KINDS; e++) {
    const total = tally[at + e];
    let held = 0, people = 0;
    for (const i of list) { held += f.kit[i * EQUIP_KINDS + e]; people += f.people[i]; }
    for (const i of list) {
      const w = held > 0 ? f.kit[i * EQUIP_KINDS + e] / held : people > 0 ? f.people[i] / people : 0;
      f.kit[i * EQUIP_KINDS + e] = total * w;
    }
  }
}

/** New people join formation i, green: its experience is shared over more of them. */
function grow(f: Formations, i: number, people: number) {
  if (people <= 0) return;
  f.seasoned[i] *= f.people[i] / (f.people[i] + people);
  f.people[i] += people;
}

function rejoin(f: Formations, list: number[], busy: ReadonlySet<number>) {
  for (const i of list) {
    if (!f.alive[i] || busy.has(i) || f.naming[i] === NAMING.def) continue;
    for (const j of list) {
      if (j === i || !f.alive[j] || busy.has(j) || f.nameOf[j] !== f.nameOf[i]) continue;
      const kin = f.naming[i] === NAMING.garrison ? f.naming[j] === NAMING.garrison && j < i : f.naming[j] === NAMING.def || (f.naming[j] === NAMING.detachment && j < i);
      if (kin) { merge(f, i, j); break; }
    }
  }
  let n = 0;
  for (const i of list) if (f.alive[i]) list[n++] = i;
  list.length = n;
}

/** Formation i joins formation j. */
function merge(f: Formations, i: number, j: number) {
  const all = f.people[i] + f.people[j];
  if (all > 0) f.seasoned[j] = (f.seasoned[i] * f.people[i] + f.seasoned[j] * f.people[j]) / all;
  f.people[j] += f.people[i];
  f.full[j] += f.full[i];
  for (let e = 0; e < EQUIP_KINDS; e++) f.kit[j * EQUIP_KINDS + e] += f.kit[i * EQUIP_KINDS + e];
  f.alive[i] = 0;
}

/** A named army unit as data-build/out/world.json lists it. */
export interface RawFormation { owner: string; name: string; region: number; troops: number; label: Label; source: string }

const ZH_DIGITS: Record<string, number> = { 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const ZH_BRIGADES: Record<string, string> = { 合成: 'Combined Arms Brigade', 空中突击: 'Air Assault Brigade', 特种作战: 'Special Operations Brigade', 工程防化: 'Engineer and Chemical Defence Brigade' };

/** 一七九 or 一百七十九 as 179. */
function zhNumber(s: string): number {
  if (!/[十百]/.test(s)) return [...s].reduce((n, c) => n * 10 + (ZH_DIGITS[c] ?? 0), 0);
  let n = 0, digit = 0;
  for (const c of s) {
    if (c === '百') { n += (digit || 1) * 100; digit = 0; } else if (c === '十') { n += (digit || 1) * 10; digit = 0; } else digit = ZH_DIGITS[c] ?? 0;
  }
  return n + digit;
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** "71st Group Army, 合成第一七九旅" as the unit "179th Combined Arms Brigade" in "71st Group Army". */
export function englishName(raw: string): { name: string; parent: string } {
  const comma = raw.indexOf(', ');
  const parent = comma > 0 ? raw.slice(0, comma) : '';
  const own = comma > 0 ? raw.slice(comma + 2) : raw;
  const m = /^(.+?)第([〇一二三四五六七八九十百]+)旅$/.exec(own);
  if (m && ZH_BRIGADES[m[1]]) return { name: `${ordinal(zhNumber(m[2]))} ${ZH_BRIGADES[m[1]]}`, parent };
  return parent && /^\d/.test(own) ? { name: own, parent } : { name: raw, parent: '' };
}

/**
 * US units where open sources base them (data-build/scripts/us_forces.py), matched to the force rows by
 * the nearest base that fields that arm. Names sourced from the same reports; which region holds which a measurement.
 */
const US_UNITS: readonly { lon: number; lat: number; names: readonly [string, string, string] }[] = [
  { lon: 127.7, lat: 26.3, names: ['III Marine Expeditionary Force', 'White Beach naval facility', '18th Wing, Kadena'] },
  { lon: 139.6, lat: 35.4, names: ['US Army Japan, Camp Zama', '7th Fleet, Yokosuka', ''] },
  { lon: 139.348, lat: 35.749, names: ['', '', '374th Airlift Wing, Yokota'] },
  { lon: 141.368, lat: 40.703, names: ['', '', '35th Fighter Wing, Misawa'] },
  { lon: 132.247, lat: 34.146, names: ['', '', 'Marine Aircraft Group 12, Iwakuni'] },
  { lon: 129.72, lat: 33.16, names: ['Sasebo landing force', 'Amphibious Squadron 11, Sasebo', ''] },
  { lon: 127.0, lat: 37.0, names: ['2nd Infantry Division', 'US Naval Forces Korea', '51st Fighter Wing, Osan'] },
  { lon: 126.616, lat: 35.904, names: ['', '', '8th Fighter Wing, Kunsan'] },
  { lon: 144.79, lat: 13.45, names: ['Guam garrison', 'Naval Base Guam', 'Andersen Air Force Base'] },
  { lon: 127.75, lat: 21.25, names: ['', 'Carrier strike group', 'Carrier air wing'] },
];

/** The fleet a Chinese port's ships belong to, by where it lies. */
const chinaFleet = (lat: number) => (lat >= 35 ? 'North Sea Fleet' : lat >= 24.5 ? 'East Sea Fleet' : 'South Sea Fleet');

/**
 * The snapshot's formations: every named army unit, then one fleet or air wing for each region where a
 * nation has ships or planes. Each starts with its people; reconcile() then gives it its kit and puts
 * anyone not in a named unit into its region's garrison.
 */
export function seedFormations(g: Geography, s: State, raw: readonly RawFormation[], ownerIndex: ReadonlyMap<string, number>) {
  const defs = g.formations as FormationDef[];
  const add = (def: FormationDef, region: number, people: number) => {
    addFormation(s.forms, def.owner, region, def.arm, people, NAMING.def, defs.length);
    defs.push(def);
  };
  for (const u of raw) {
    const o = ownerIndex.get(u.owner);
    if (o === undefined || !(u.troops > 0)) continue;
    add({ ...englishName(u.name), owner: o, arm: 0, label: u.label, source: u.source }, u.region, u.troops);
  }
  const usa = ownerIndex.get('USA') ?? -1, chn = ownerIndex.get('CHN') ?? -1, O = g.owners.length;
  const t = createTally(g, s);
  tallyOf(g, s, t);
  for (let r = 0; r < g.regions.length; r++) {
    const reg = g.regions[r];
    for (let o = 0; o < g.owners.length; o++) {
      for (let k = 0; k < FORCE_KINDS; k++) {
        const people = forcesAt(t, O, r, o, k as TallyKind);
        if (!(people > 0) || (k === 0 && o !== usa && g.owners[o].iso !== 'RUS')) continue;
        if (o === usa) {
          const near = US_UNITS.filter((u) => u.names[k]).sort((a, b) => Math.hypot(a.lon - reg.lon, a.lat - reg.lat) - Math.hypot(b.lon - reg.lon, b.lat - reg.lat))[0];
          add({ name: near.names[k], parent: 'US Indo-Pacific Command', owner: o, arm: k, label: 'sourced', source: 'US Department of Defense personnel reports, 2024 (data-build/scripts/us_forces.py); which region holds which unit measured from base coordinates' }, r, people);
          continue;
        }
        const name = k === 0 ? `${g.owners[o].name} forces in the east` : `${reg.name} ${k === 1 ? 'squadron' : o === chn ? 'air brigade' : 'air wing'}`;
        const parent = k === 1 && o === chn ? chinaFleet(reg.lat) : '';
        add({ name, parent, owner: o, arm: k, label: 'guess', source: 'one fleet per naval base region and one air wing per air base region, named for the region; the snapshot splits each service among its bases (world.json forces)' }, r, people);
      }
    }
  }
  reconcile(g, s, t);
  for (let i = 0; i < MAX_FORMATIONS; i++) if (s.forms.alive[i]) s.forms.full[i] = s.forms.people[i];
}
