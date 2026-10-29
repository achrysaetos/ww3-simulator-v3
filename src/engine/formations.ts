// Formations: the named units that own every soldier, sailor and airman, and their kit.
//
// A formation's people, kit, lift, magazines and stores are its own cells in the state's amount array
// (world.ts FORM), so every change to them is a reaction term and has a cause. A move changes where a
// formation stands and carries everything it holds; a battle, a strike, desertion, the call-up and
// lift from outside the map write the cells of the formations they touch. Regional totals are counted
// from the formations once a day into the tally, which every reader uses.
//
// Formations sit in preallocated typed arrays so that saves, forks and fingerprints copy them like the
// rest of the state. A dead slot has alive 0 and empty cells, and is reused.

import {
  EQUIP_KINDS, FORCE, FORM, FORM_KINDS, MAX_FORMATIONS, ROUNDS, USED_UP, formCell, kitForm,
  type EquipKind, type FormKind, type Geography, type Label, type State,
} from './world';
import { LAW, unasked, type Reactions } from './reactions';
import { KIT } from './kit';
import type { Arm, Intent } from './orders';

export { MAX_FORMATIONS };

/**
 * What a tally counts for each (region, owner): troops and sailors, the aircraft of its wings and
 * carriers, then its heavy kit in systems, in EQUIP order. Air people are counted only in `people`:
 * an air force fights with its planes.
 */
export const TALLY = { troops: 0, sailors: 1, aircraft: 2, armour: 3, artillery: 4, airDefence: 5 } as const;
export const TALLY_KINDS = 6;
export type TallyKind = (typeof TALLY)[keyof typeof TALLY];

/**
 * What the formations standing in each (region, owner) hold, counted after each day's writes. Every
 * reader counts forces here. It is scratch: rebuilt after the step applies its reactions, after an
 * order splits a formation, and when a game is opened; never saved.
 */
export interface Tally {
  /** [(region * owners + owner) * TALLY_KINDS + kind]. */
  readonly amount: Float64Array;
  /** Per (region, owner): the people of every arm standing there. */
  readonly people: Float64Array;
  /** Per (region, owner), 0 to 1: its formations' readiness, weighted by their people. */
  readonly readiness: Float64Array;
  /** Per (region, owner): the first formation standing there, -1 for none; `next` chains the rest in slot order. */
  readonly head: Int32Array;
  readonly next: Int32Array;
  /** The (region, owner) pairs the last count wrote, the first `places` of them: the next count clears only these. */
  readonly placed: Int32Array;
  places: number;
}

export function createTally(g: Geography): Tally {
  const n = g.regions.length * g.owners.length;
  return { amount: new Float64Array(n * TALLY_KINDS), people: new Float64Array(n), readiness: new Float64Array(n), head: new Int32Array(n).fill(-1), next: new Int32Array(MAX_FORMATIONS), placed: new Int32Array(n), places: 0 };
}

/** Count the live formations into the tally. */
export function tallyOf(g: Geography, s: State, out: Tally) {
  const a = s.amount, f = s.forms, t = out.amount, people = out.people, ready = out.readiness, O = g.owners.length, base = formCell(g, 0, 0);
  for (let j = 0; j < out.places; j++) {
    const ro = out.placed[j];
    t.fill(0, ro * TALLY_KINDS, (ro + 1) * TALLY_KINDS);
    people[ro] = ready[ro] = 0;
    out.head[ro] = -1;
  }
  out.places = 0;
  for (let i = MAX_FORMATIONS - 1; i >= 0; i--) {
    if (!f.alive[i]) continue;
    const ro = f.region[i] * O + f.owner[i], c = base + i * FORM_KINDS, at = ro * TALLY_KINDS, p = a[c + FORM.people];
    if (out.head[ro] < 0) out.placed[out.places++] = ro;
    out.next[i] = out.head[ro];
    out.head[ro] = i;
    if (f.arm[i] !== FORCE.planes) t[at + f.arm[i]] += p;
    t[at + TALLY.aircraft] += a[c + FORM.aircraft];
    people[ro] += p;
    t[at + TALLY.armour] += a[c + FORM.armour];
    t[at + TALLY.artillery] += a[c + FORM.artillery];
    t[at + TALLY.airDefence] += a[c + FORM.airDefence];
    ready[ro] += p * f.readiness[i];
  }
  for (let j = 0; j < out.places; j++) {
    const ro = out.placed[j];
    if (people[ro] > 0) ready[ro] /= people[ro];
  }
}

/** The formations standing in a region for an owner as of the last count, in slot order. */
export function formsAt(t: Tally, O: number, r: number, o: number): number[] {
  const out: number[] = [];
  for (let i = t.head[r * O + o]; i >= 0; i = t.next[i]) out.push(i);
  return out;
}

export const forcesAt = (t: Tally, O: number, r: number, o: number, k: TallyKind) => t.amount[(r * O + o) * TALLY_KINDS + k];
/** The tally kind counting one kind of kit. */
export const kitKind = (e: EquipKind) => (TALLY.armour + e) as TallyKind;
export const kitAt = (t: Tally, O: number, r: number, o: number, e: EquipKind) => t.amount[(r * O + o) * TALLY_KINDS + kitKind(e)];
/** The people of every arm an owner has standing in a region. */
export const forceTotal = (t: Tally, O: number, r: number, o: number) => t.people[r * O + o];

/** What all of an owner's formations hold of one kind. */
export function heldBy(g: Geography, s: State, o: number, k: FormKind): number {
  const f = s.forms;
  let x = 0;
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === o) x += s.amount[formCell(g, i, k)];
  return x;
}

/** The missiles an owner can strike with, those of its wings and army formations (a fleet's fire only at sea), and their establishment. */
export function strikeMissiles(g: Geography, s: State, o: number): { readonly held: number; readonly full: number } {
  const f = s.forms;
  let held = 0, full = 0;
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== o || f.arm[i] === 1) continue;
    held += s.amount[formCell(g, i, FORM.missiles)];
    full += f.kitFull[i * FORM_KINDS + FORM.missiles];
  }
  return { held, full };
}

/** The aircraft an order's wings carry: their aircraft, in the share of their people it was given. */
export function aircraftCarried(g: Geography, s: State, it: Intent): number {
  const crews = it.forms.reduce((a, i) => a + peopleOf(g, s, i), 0);
  return crews > 0 ? Math.min(1, it.carry[FORCE.planes] / crews) * it.forms.reduce((a, i) => a + holds(g, s, i, FORM.aircraft), 0) : 0;
}

/** Whether formation i flies missions with its aircraft: an air wing, or a fleet built round an air wing (a carrier group). */
export const flies = (s: State, i: number) => s.forms.arm[i] === FORCE.planes || (s.forms.arm[i] === FORCE.ships && s.forms.kitFull[i * FORM_KINDS + FORM.aircraft] > 0);

/** Whether a mission is a rocket force's salvo: its formations fly no aircraft. */
export const isSalvo = (s: State, it: Intent) => it.forms.length > 0 && !flies(s, it.forms[0]);

/** The missiles these formations hold at establishment: a rocket force's salvo is a share of it. */
export const fullMissiles = (s: State, forms: readonly number[]) => forms.reduce((a, i) => a + s.forms.kitFull[i * FORM_KINDS + FORM.missiles], 0);

/** The missiles a rocket force's salvo fires a day: `salvoShare` of the full magazine of the share of its people it was given. */
export function salvoRounds(g: Geography, s: State, salvoShare: number, it: Intent): number {
  const people = it.forms.reduce((a, i) => a + peopleOf(g, s, i), 0);
  return people > 0 ? salvoShare * Math.min(1, it.carry[FORCE.planes] / people) * fullMissiles(s, it.forms) : 0;
}

/**
 * A rocket force: an army formation built to fight with its missiles more than with guns and armour (a
 * missile brigade, a coastal battery). It fires salvos of its own, by the same order a wing flies.
 */
export function firesSalvos(s: State, i: number): boolean {
  const f = s.forms, at = i * FORM_KINDS;
  return f.arm[i] === FORCE.troops && f.kitFull[at + FORM.missiles] > f.kitFull[at + FORM.armour] + f.kitFull[at + FORM.artillery];
}

/** What a formation counts as on the map, as the arm it is shown as: aircraft for an air wing (a carrier's too), people for the rest. */
export const unitCount = (g: Geography, s: State, i: number, arm = s.forms.arm[i]) => (arm === FORCE.planes ? holds(g, s, i, FORM.aircraft) : peopleOf(g, s, i));

/** What formation i holds of one kind. */
export const holds = (g: Geography, s: State, i: number, k: FormKind) => s.amount[formCell(g, i, k)];
export const peopleOf = (g: Geography, s: State, i: number) => s.amount[formCell(g, i, FORM.people)];

/** The coast guard hulls a formation sails, at its row's people per hull; 0 for a formation that is not white-hulled. */
export function whiteHulls(g: Geography, s: State, i: number): number {
  const f = s.forms, def = byPlace(f, i) ? undefined : g.formations[f.nameOf[i]];
  return def?.perHull ? peopleOf(g, s, i) / def.perHull : 0;
}
export const kitOf = (g: Geography, s: State, i: number, e: EquipKind) => s.amount[formCell(g, i, kitForm(e))];

/** A formation from the snapshot's order of battle. */
export interface FormationDef {
  readonly name: string;
  /** The larger command it belongs to ("PLA Ground Force"), or ''. */
  readonly parent: string;
  readonly owner: number;
  /** Its arm: FORCE.troops for an army unit, ships for a fleet, planes for an air unit. */
  readonly arm: number;
  readonly label: Label;
  readonly source: string;
  /** People per coast guard hull for a white-hull formation (orbat whiteHulls), 0 for any other. */
  readonly perHull: number;
  /** The district it is from, where its losses are mourned: its orbat region, or where that is not its owner's own land, its capital or home beyond the map (homeDistrict). */
  readonly home: number;
  /** Civilian ships its owner requisitions at full war (orbat onlyAtWar): where they lie, their crews and troop berths. Not seeded at peace. */
  readonly atWar?: { readonly region: number; readonly people: number; readonly lift: number };
}

/** guess: readiness of the snapshot's forces, trained and at peace. */
export const START_READINESS = 0.8;

/**
 * How a formation got its name: from the snapshot, split off one, gathered in a region as its garrison,
 * left behind by one to screen held ground, or raised from a town's reservists by order (a battalion).
 */
export const NAMING = { def: 0, detachment: 1, garrison: 2, screen: 3, raised: 4 } as const;

/** Whether formation i is named for a place (nameOf a region) rather than for a snapshot formation (nameOf a def). */
export const byPlace = (f: Formations, i: number) => f.naming[i] === NAMING.garrison || f.naming[i] === NAMING.raised;

/** guess: people in a battalion raised from reservists, the size a raise order calls up (a light infantry battalion of 500 to 800). */
export const BATTALION = 600;

export interface Formations {
  readonly alive: Uint8Array;
  /** How many formations have held this slot: a record names a formation by slot and generation. */
  readonly gen: Uint32Array;
  /** The day the slot was last claimed; causes recorded before it belong to an earlier formation. */
  readonly born: Int32Array;
  readonly owner: Int16Array;
  readonly region: Int32Array;
  /** Its arm: troops, ships or planes (FORCE). */
  readonly arm: Uint8Array;
  readonly naming: Uint8Array;
  /** For NAMING.def, detachment and screen: the def index; for garrison and raised: the region it was raised in. */
  readonly nameOf: Int32Array;
  /** People at establishment, which recruits and reservists top it up toward. */
  readonly full: Float64Array;
  /** [slot * FORM_KINDS + kind]: what it holds of each kind at establishment, which new kit tops it up toward. */
  readonly kitFull: Float64Array;
  /** 0 to 1: how ready it is to fight. Losses shake it; supply sets what it recovers toward. */
  readonly readiness: Float64Array;
  /** Days of battle its people have lived through, on average: new people dilute it. */
  readonly seasoned: Float32Array;
  /** On its order's path: the index of the region it last reached, and km made toward the next (or across the sea leg while aboard). */
  readonly hop: Int32Array;
  readonly km: Float64Array;
  /** The fleet carrying it at sea, -1 when ashore: an army or air formation in a sea region is always aboard a fleet standing there. */
  readonly aboard: Int32Array;
  /** What it does when no order says otherwise: an index into its arm's postures (postures.ts), 0 the default. */
  readonly posture: Uint8Array;
  /** People it has lost to the enemy (battles, strikes, the air fight; prisoners among them), and those of its detachments that rejoined it. */
  readonly lost: Float64Array;
  /** For a battalion being raised, the day its reservists have all reported (it takes in its establishment until then); 0 otherwise. */
  readonly forming: Int32Array;
}

export function createFormations(): Formations {
  const M = MAX_FORMATIONS;
  return {
    alive: new Uint8Array(M), gen: new Uint32Array(M), born: new Int32Array(M), owner: new Int16Array(M), region: new Int32Array(M), arm: new Uint8Array(M),
    naming: new Uint8Array(M), nameOf: new Int32Array(M), full: new Float64Array(M), kitFull: new Float64Array(M * FORM_KINDS),
    readiness: new Float64Array(M), seasoned: new Float32Array(M), posture: new Uint8Array(M), hop: new Int32Array(M), km: new Float64Array(M), aboard: new Int32Array(M).fill(-1), lost: new Float64Array(M), forming: new Int32Array(M),
  };
}

const ARM_WORD = ['garrison', 'fleet', 'air wing'] as const;

/**
 * What the player reads: "179th Combined Arms Brigade", "Detachment of 179th Combined Arms Brigade", "Screen of 179th
 * Combined Arms Brigade", "Fuzhou garrison",
 * for troops gathered on foreign ground "Taichung task force", and at sea "East China Sea fleet off Zhoushan".
 */
export function formationName(g: Geography, f: Formations, i: number): string {
  if (f.naming[i] === NAMING.raised) return `${g.regions[f.nameOf[i]].name} Reserve Battalion`;
  if (f.naming[i] === NAMING.garrison) {
    const at = g.regions[f.nameOf[i]], word = g.homeOwner[at.id] === f.owner[i] || f.arm[i] !== 0 ? ARM_WORD[f.arm[i]] : 'task force';
    return at.kind === 'sea' ? at.name.replace(at.province, `${at.province} ${word}`) : `${at.name} ${word}`;
  }
  const name = g.formations[f.nameOf[i]].name;
  return f.naming[i] === NAMING.detachment ? `Detachment of ${name}` : f.naming[i] === NAMING.screen ? `Screen of ${name}` : name;
}

/**
 * The district a formation is from, where its losses are mourned: its def's home, or for a garrison
 * or a raised battalion the place that raised it, if that is its owner's own land. -1 for none.
 */
export const homeOf = (g: Geography, f: Formations, i: number) => (byPlace(f, i) ? homeDistrict(g, f.owner[i], f.nameOf[i]) : g.formations[f.nameOf[i]].home);

/** r if it is o's own land, else o's capital, else its home beyond the map's edge, else -1. */
function homeDistrict(g: Geography, o: number, r: number): number {
  if (g.regions[r].kind === 'land' && g.homeOwner[r] === o) return r;
  if (g.capital[o] >= 0) return g.capital[o];
  return g.regions.findIndex((x) => x.kind === 'home' && g.homeOwner[x.id] === o);
}

/** The command a formation belongs to, or ''. */
export const formationParent = (g: Geography, f: Formations, i: number) => (byPlace(f, i) ? '' : g.formations[f.nameOf[i]].parent);

/** Whether formation i is a battalion still taking in its reservists today. */
export const isForming = (s: State, i: number) => s.day < s.forms.forming[i];

/**
 * A free slot for a new formation, with empty cells. A dead slot's cells were emptied by the
 * reactions that ended it (retire), so clearing them here drops at most rounding dust.
 */
export function addFormation(g: Geography, s: State, owner: number, region: number, arm: number, naming: number, nameOf: number, readiness: number): number {
  const f = s.forms, i = f.alive.indexOf(0);
  if (i < 0) throw new Error(`more than ${MAX_FORMATIONS} formations`);
  f.alive[i] = 1;
  f.gen[i]++;
  f.born[i] = s.day;
  f.owner[i] = owner;
  f.region[i] = region;
  f.arm[i] = arm;
  f.naming[i] = naming;
  f.nameOf[i] = nameOf;
  f.full[i] = f.seasoned[i] = f.km[i] = f.hop[i] = f.lost[i] = f.forming[i] = 0;
  f.aboard[i] = -1;
  f.posture[i] = 0;
  f.readiness[i] = readiness;
  f.kitFull.fill(0, i * FORM_KINDS, (i + 1) * FORM_KINDS);
  s.amount.fill(0, formCell(g, i, 0), formCell(g, i + 1, 0));
  return i;
}

/** A new formation of i's kind beside it, named for it, holding nothing yet. */
function sibling(g: Geography, s: State, i: number): number {
  const f = s.forms;
  const j = addFormation(g, s, f.owner[i], f.region[i], f.arm[i], byPlace(f, i) ? f.naming[i] : NAMING.detachment, f.nameOf[i], f.readiness[i]);
  f.seasoned[j] = f.seasoned[i];
  f.posture[j] = f.posture[i];
  return j;
}

/** Its establishment shares of `share` move from formation i to formation j. */
function shareEstablishment(f: Formations, i: number, j: number, share: number) {
  const x = f.full[i] * share;
  f.full[j] += x;
  f.full[i] -= x;
  for (let k = 0; k < FORM_KINDS; k++) {
    const y = f.kitFull[i * FORM_KINDS + k] * share;
    f.kitFull[j * FORM_KINDS + k] += y;
    f.kitFull[i * FORM_KINDS + k] -= y;
  }
}

/**
 * Inside the step: each claim's people move from formation i to a new detachment beside it, as one
 * reaction per claim, so the split has a cause. The claims are on what i holds before the day's
 * reactions apply (its rounds and stores less what earlier draws ask), and are cut down in proportion
 * if together they ask for more than it has.
 * Returns the detachments, one per claim.
 */
export function splitOff(g: Geography, s: State, i: number, claims: readonly number[], limit: number, rx: Reactions): number[] {
  const f = s.forms, a = s.amount, ci = formCell(g, i, 0), p = a[ci + FORM.people];
  const asked = claims.reduce((x, c) => x + c, 0), scale = p > 0 && asked > p ? p / asked : 1;
  const full = f.full[i], kitFull = f.kitFull.slice(i * FORM_KINDS, (i + 1) * FORM_KINDS);
  const holds = Array.from({ length: FORM_KINDS }, (_, k) => holdsToday(s, rx, ci + k, k));
  return claims.map((c) => {
    const share = p > 0 ? Math.min(1, (c * scale) / p) : 0;
    const j = sibling(g, s, i);
    f.full[j] = full * share;
    f.full[i] -= full * share;
    for (let k = 0; k < FORM_KINDS; k++) {
      f.kitFull[j * FORM_KINDS + k] = kitFull[k] * share;
      f.kitFull[i * FORM_KINDS + k] -= kitFull[k] * share;
    }
    rx.begin(LAW.move, f.region[i], share, limit);
    const cj = formCell(g, j, 0);
    for (let k = 0; k < FORM_KINDS; k++) {
      if (holds[k] <= 0) continue;
      rx.term(ci + k, -holds[k]);
      rx.term(cj + k, holds[k]);
    }
    return j;
  });
}

/**
 * Inside the step: `share` of everything formation i holds moves to a new detachment beside it, as one
 * reaction, so the split has a cause. `held` is the share of it i keeps once today's other splits
 * apply, which its establishment and its unasked rounds and stores already count. With `into`, the
 * share joins that formation (a later wave catching up with the first) instead of a new one. Returns
 * the formation that holds the share.
 */
export function detach(g: Geography, s: State, i: number, share: number, limit: number, rx: Reactions, held = 1, into = -1): number {
  const j = into >= 0 ? into : sibling(g, s, i);
  if (into >= 0) mixIn(g, s, j, share * peopleOf(g, s, i), s.forms.readiness[i]);
  shareEstablishment(s.forms, i, j, held > 0 ? share / held : 0);
  rx.begin(LAW.move, s.forms.region[i], share, limit);
  const ci = formCell(g, i, 0), cj = formCell(g, j, 0);
  for (let k = 0; k < FORM_KINDS; k++) {
    const x = k >= USED_UP ? (held > 0 ? unasked(s.amount, rx, ci + k) / held : 0) : s.amount[ci + k];
    if (x <= 0) continue;
    rx.term(ci + k, -x);
    rx.term(cj + k, x);
  }
  return j;
}

/** What a formation cell of kind k holds for a share-taking draw today: all of it, or for rounds and stores what earlier draws left. */
const holdsToday = (s: State, rx: Reactions, c: number, k: number) => (k >= USED_UP ? unasked(s.amount, rx, c) : s.amount[c]);

/**
 * Losses on formations as one reaction's terms: per unit of its rate, each loses `perUnit` of
 * everything it holds, its kit less where it is well protected unless `all` of it is lost.
 */
export function lossTerms(g: Geography, s: State, forms: readonly number[], perUnit: number, all: boolean, rx: Reactions) {
  for (const i of forms) {
    const c = formCell(g, i, 0);
    for (let k = 0; k < FORM_KINDS; k++) {
      const x = holdsToday(s, rx, c + k, k);
      if (x <= 0) continue;
      const kit = k >= FORM.armour && k <= FORM.airDefence;
      rx.term(c + k, -x * perUnit * (kit && !all ? 1 - KIT[(k - FORM.armour) as EquipKind].protection.value : 1));
    }
  }
}

/**
 * A surrender: everything the formations hold that the day's earlier draws (deserters, planes shot
 * down) left, each cell its own reaction, so that no cell of one formation rations the others and
 * nobody is left to give up again the next day. Returns the people given up.
 */
export function surrenderTerms(g: Geography, s: State, forms: readonly number[], site: number, limit: number, rx: Reactions): number {
  let people = 0;
  for (const i of forms) {
    const c = formCell(g, i, 0);
    for (let k = 0; k < FORM_KINDS; k++) {
      const x = unasked(s.amount, rx, c + k);
      if (x <= 0) continue;
      rx.begin(LAW.battle, site, 1, limit);
      rx.term(c + k, -x);
      if (k === FORM.people) people += x;
    }
  }
  return people;
}

/**
 * Aircraft lost: terms taking `lost[n]` of forms[n]'s aircraft for each unit of the reaction's rate,
 * and `crew` people with each one. A plane shot down takes its aircrew; one caught on the ground takes none.
 */
export function aircraftLossTerms(g: Geography, forms: readonly number[], lost: readonly number[], crew: number, rx: Reactions) {
  forms.forEach((i, n) => {
    if (!(lost[n] > 0)) return;
    rx.term(formCell(g, i, FORM.aircraft), -lost[n]);
    if (crew > 0) rx.term(formCell(g, i, FORM.people), -crew * lost[n]);
  });
}

/**
 * The formation that takes in people raised in a region for an owner and arm: its garrison there,
 * raised empty if there is none yet.
 */
export function garrisonOf(g: Geography, s: State, o: number, r: number, arm: number, readiness: number): number {
  const f = s.forms;
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (f.alive[i] && f.naming[i] === NAMING.garrison && f.region[i] === r && f.owner[i] === o && f.arm[i] === arm) return i;
  }
  return addFormation(g, s, o, r, arm, NAMING.garrison, r, readiness);
}

/** `added` people at `readiness` join formation i: its readiness and experience become the people-weighted mix. */
export function mixIn(g: Geography, s: State, i: number, added: number, readiness: number) {
  const f = s.forms, here = peopleOf(g, s, i);
  if (!(added > 0)) return;
  f.readiness[i] = (f.readiness[i] * here + readiness * added) / (here + added);
  f.seasoned[i] *= here / (here + added);
}

/** The live formations of an owner in a region, of the given arms, in slot order. */
export function formationsAt(f: Formations, region: number, owner: number, arms?: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (f.alive[i] && f.region[i] === region && f.owner[i] === owner && (!arms || arms.includes(f.arm[i]))) out.push(i);
  }
  return out;
}

/** A formation as an order names it: its slot and generation, and with `people` only that many of it, split off when the order sets out. */
export type FormRef = { readonly slot: number; readonly gen: number; readonly people?: number };

/** The formation kinds (FORCE arms) each Arm sends. */
export const ARM_KINDS: Record<Arm, readonly number[]> = {
  all: [FORCE.troops, FORCE.ships, FORCE.planes],
  fleet: [FORCE.ships],
  army: [FORCE.troops],
  air: [FORCE.planes],
  flying: [FORCE.planes, FORCE.ships],
  landing: [FORCE.troops, FORCE.ships],
};

/** Whether an Arm's pick sends formation i: one of its kinds, and for missions only what flies. */
export const armSends = (s: State, arm: Arm, i: number) => ARM_KINDS[arm].includes(s.forms.arm[i]) && (arm !== 'flying' || flies(s, i));

/** The people a ref sends: all of the formation, or the part it names. */
export const refPeople = (g: Geography, s: State, r: FormRef) => r.people ?? peopleOf(g, s, r.slot);

/**
 * The formations making up `share` of each of the arm's kinds an owner has in a region, as refs: whole
 * formations, smallest first so big ones stay whole, and a part of the last so the total is exact. The
 * share is of everything there, but people already on their way (in a live order, or claimed by one
 * and not yet split off) are not picked, so two orders never send the same people. With `among`, only those
 * formations are counted. Nothing is split here.
 */
export function pickForms(w: { readonly geo: Geography; readonly state: State }, intents: readonly Intent[], owner: number, region: number, arm: Arm, share: number, among?: readonly number[]): FormRef[] {
  const g = w.geo, s = w.state, f = s.forms, busy = new Set<number>(), claimed = new Map<number, number>();
  for (const it of intents) {
    if (it.owner !== owner || it.status !== 'moving') continue;
    for (const i of it.forms) busy.add(i);
    for (const r of it.split) claimed.set(r.slot, (claimed.get(r.slot) ?? 0) + (r.people ?? 0));
  }
  const want0 = share > 0 ? Math.min(1, share) : 0;
  return ARM_KINDS[arm].flatMap((kind) => {
    const all = formationsAt(f, region, owner, [kind]).filter((i) => (!among || among.includes(i)) && armSends(s, arm, i));
    const free = (i: number) => (busy.has(i) ? 0 : Math.max(0, peopleOf(g, s, i) - (claimed.get(i) ?? 0)));
    const ref = (i: number, people: number): FormRef => (people < peopleOf(g, s, i) * (1 - 1e-9) ? { slot: i, gen: f.gen[i], people } : { slot: i, gen: f.gen[i] });
    const here = all.filter((i) => free(i) > 0);
    const idle = here.reduce((a, i) => a + free(i), 0);
    let want = Math.min(idle, want0 * all.reduce((a, i) => a + peopleOf(g, s, i), 0));
    if (want <= 0) return [];
    if (want >= idle * (1 - 1e-9)) return here.map((i) => ref(i, free(i)));
    here.sort((a, b) => free(a) - free(b) || a - b);
    const out: FormRef[] = [];
    for (const i of here) {
      if (want <= 0) break;
      const take = Math.min(free(i), want);
      out.push(ref(i, take >= free(i) * (1 - 1e-9) ? free(i) : take));
      want -= take;
    }
    return out;
  });
}

/** Below this many people a formation is gone: what it still holds joins another of its kind there, or is abandoned. */
export const DEAD = 1;

/**
 * The day's regrouping, as reactions. A formation down to its last few folds what it still holds into
 * the largest of its owner's formations of its arm standing there, or abandons it where there is none.
 * A detachment standing idle beside the formation it came from rejoins it, and a garrison beside an
 * older garrison of the same place joins that one. Those aboard a fleet go where its ships go.
 */
export function regroupLaws(g: Geography, s: State, busy: ReadonlySet<number>, rx: Reactions) {
  const f = s.forms, lost = new Set<number>();
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || lost.has(i)) continue;
    const p = peopleOf(g, s, i);
    let into = -1;
    if (isForming(s, i)) continue;
    if (p < DEAD) {
      let most = DEAD;
      for (let j = 0; j < MAX_FORMATIONS; j++) {
        if (j === i || !f.alive[j] || f.owner[j] !== f.owner[i] || f.region[j] !== f.region[i] || f.arm[j] !== f.arm[i]) continue;
        const q = peopleOf(g, s, j);
        if (q >= most) { most = q; into = j; }
      }
    } else if (f.naming[i] !== NAMING.def && !busy.has(i)) {
      for (let j = 0; j < MAX_FORMATIONS && into < 0; j++) {
        if (j === i || !f.alive[j] || busy.has(j) || f.nameOf[j] !== f.nameOf[i] || f.owner[j] !== f.owner[i] || f.region[j] !== f.region[i] || f.arm[j] !== f.arm[i]) continue;
        const kin = byPlace(f, i) ? f.naming[j] === f.naming[i] && j < i && !isForming(s, j) : f.naming[j] === NAMING.def || (f.naming[j] === NAMING.detachment && j < i);
        if (kin && peopleOf(g, s, j) >= DEAD) into = j;
      }
      if (into < 0) continue;
    } else continue;
    fold(g, s, i, into, rx);
    if (f.arm[i] !== FORCE.ships) continue;
    // Those aboard a fleet that folds go with what it held: into the fleet that takes it, or lost with it.
    for (let j = 0; j < MAX_FORMATIONS; j++) {
      if (!f.alive[j] || f.aboard[j] !== i) continue;
      if (into >= 0) f.aboard[j] = into;
      else if (!lost.has(j)) { lost.add(j); fold(g, s, j, -1, rx); }
    }
  }
}

/** Everything formation i holds goes to formation j, or, with j -1, is abandoned. */
function fold(g: Geography, s: State, i: number, j: number, rx: Reactions) {
  const f = s.forms, a = s.amount, ci = formCell(g, i, 0);
  if (j >= 0) {
    const pi = a[ci + FORM.people], pj = peopleOf(g, s, j), all = pi + pj;
    if (all > 0) {
      f.readiness[j] = (f.readiness[i] * pi + f.readiness[j] * pj) / all;
      f.seasoned[j] = (f.seasoned[i] * pi + f.seasoned[j] * pj) / all;
    }
    shareEstablishment(f, i, j, 1);
    if (f.nameOf[j] === f.nameOf[i] && byPlace(f, i) === byPlace(f, j)) f.lost[j] += f.lost[i];
  }
  rx.begin(LAW.regroup, f.region[i], 1, 0);
  const cj = j >= 0 ? formCell(g, j, 0) : -1;
  for (let k = 0; k < FORM_KINDS; k++) {
    const x = holdsToday(s, rx, ci + k, k);
    if (x <= 0) continue;
    rx.term(ci + k, -x);
    if (cj >= 0) rx.term(cj + k, x);
  }
}

/** guess: amounts below this are rounding dust, not something a formation holds. */
const DUST = 1e-9;

/**
 * After the day's reactions: a formation with no people left and nothing else it holds is gone, and its
 * slot is free. A fleet sunk with troops aboard stays until the next day's regrouping loses them with it.
 */
export function retire(g: Geography, s: State) {
  const f = s.forms, a = s.amount, carrying = new Set<number>();
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.aboard[i] >= 0) carrying.add(f.aboard[i]);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || carrying.has(i)) continue;
    const c = formCell(g, i, 0);
    if (a[c + FORM.people] >= DEAD) continue;
    let empty = true;
    for (let k = 0; k < FORM_KINDS && empty; k++) empty = a[c + k] <= DUST;
    if (empty) f.alive[i] = 0;
  }
}

/** Where moving or beaten formations stand once the day's reactions are applied: (slot, region, owner) triples. */
export type Relocations = number[];

export function relocate(g: Geography, s: State, moves: Relocations) {
  const f = s.forms;
  for (let k = 0; k < moves.length; k += 3) {
    f.region[moves[k]] = moves[k + 1];
    f.owner[moves[k]] = moves[k + 2];
  }
  moves.length = 0;
  board(g, s);
}

/**
 * Nobody stands at sea on their own: troops aboard a fleet go where it went, an army or air formation
 * ashore is aboard nothing, and one at sea that is not aboard a fleet standing beside it boards the
 * largest of its owner's fleets there.
 */
function board(g: Geography, s: State) {
  const f = s.forms;
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.arm[i] === FORCE.ships) continue;
    const k = f.aboard[i];
    if (k >= 0 && f.alive[k] && f.owner[k] === f.owner[i] && f.arm[k] === FORCE.ships) f.region[i] = f.region[k];
    const r = f.region[i];
    if (g.regions[r].kind !== 'sea') { f.aboard[i] = -1; continue; }
    if (k >= 0 && f.alive[k] && f.region[k] === r && f.owner[k] === f.owner[i] && f.arm[k] === FORCE.ships) continue;
    let best = -1, most = -1;
    for (let j = 0; j < MAX_FORMATIONS; j++) {
      if (!f.alive[j] || f.arm[j] !== FORCE.ships || f.region[j] !== r || f.owner[j] !== f.owner[i]) continue;
      const lift = holds(g, s, j, FORM.lift);
      if (lift > most) { most = lift; best = j; }
    }
    f.aboard[i] = best;
  }
}

/** The troop berths of an owner's fleets standing in a region, as of the last count. */
export function berthsAt(g: Geography, s: State, t: Tally, o: number, r: number): number {
  let x = 0;
  for (let i = t.head[r * g.owners.length + o]; i >= 0; i = t.next[i]) if (s.forms.arm[i] === FORCE.ships) x += holds(g, s, i, FORM.lift);
  return x;
}

/** Where owner o's formations hold less of kind k than `target` (-1 for none), the rest is added to them by `weight`. */
function spreadShortfall(g: Geography, s: State, o: number, k: FormKind, target: number, weight: (i: number) => number) {
  const f = s.forms, a = s.amount;
  let held = 0, sum = 0;
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== o) continue;
    held += a[formCell(g, i, k)];
    sum += weight(i);
  }
  if (target < 0 || held >= target || sum <= 0) return;
  const add = (target - held) / sum;
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === o) a[formCell(g, i, k)] += add * weight(i);
}

/** A formation as data-build/out/orbat.json lists it. */
export interface OrbatRow {
  readonly owner: string;
  readonly name: string;
  readonly parent: string;
  readonly arm: 'army' | 'fleet' | 'air';
  readonly region: number;
  readonly people: number;
  readonly kit: Partial<Record<'armour' | 'artillery' | 'airDefence' | 'aircraft' | 'warships' | 'lift', number>>;
  readonly magazine: { readonly interceptors: number; readonly missiles: number };
  readonly label: Label;
  readonly source: string;
  /** Civilian hulls requisitioned only at war (laws/convert requisition): not seeded at peace. */
  readonly onlyAtWar?: boolean;
  /** Coast guard hulls: a white-hull formation, which patrols other nations' waters at peace. */
  readonly whiteHulls?: number;
}
export interface RawOrbat { readonly rows: readonly OrbatRow[] }

const ARM_OF = { army: 0, fleet: 1, air: 2 } as const;
const ROW_KINDS = ['armour', 'artillery', 'airDefence', 'aircraft', 'warships', 'lift'] as const;

/**
 * The snapshot's formations, one per order-of-battle row, each holding its people, kit, lift and
 * magazines. Where a nation's sourced kit total (`kitTotal`, per owner x EQUIP_KINDS, -1 for none) is
 * more than its rows list, the rest is spread over its army formations by their people: the rows come
 * from unit lists that miss most towed guns and older vehicles, and the sourced totals stay the yardstick.
 * Likewise its sourced stock of rounds (goods.json) beyond what the rows' launchers hold loaded is
 * spread over the formations that hold that kind, by their load: the reloads each carries.
 */
export function seedFormations(g: Geography, s: State, orbat: RawOrbat, ownerIndex: ReadonlyMap<string, number>, kitTotal: Float64Array, readiness: number) {
  const defs = g.formations as FormationDef[], f = s.forms, a = s.amount;
  for (const row of orbat.rows) {
    const o = ownerIndex.get(row.owner);
    if (o === undefined || row.onlyAtWar || !(row.people > 0)) continue;
    const arm = ARM_OF[row.arm];
    const i = addFormation(g, s, o, row.region, arm, NAMING.def, defs.length, readiness);
    defs.push({ name: row.name, parent: row.parent, owner: o, arm, label: row.label, source: row.source, perHull: row.whiteHulls ? row.people / row.whiteHulls : 0, home: homeDistrict(g, o, f.region[i]) });
    a[formCell(g, i, FORM.people)] = row.people;
    ROW_KINDS.forEach((k, n) => { a[formCell(g, i, (FORM.armour + n) as FormKind)] = row.kit[k] ?? 0; });
    a[formCell(g, i, FORM.interceptors)] = row.magazine.interceptors;
    a[formCell(g, i, FORM.missiles)] = row.magazine.missiles;
  }
  for (const row of orbat.rows) {
    const o = ownerIndex.get(row.owner);
    if (o === undefined || !row.onlyAtWar) continue;
    defs.push({ name: row.name, parent: row.parent, owner: o, arm: ARM_OF[row.arm], label: row.label, source: row.source, perHull: 0, home: homeDistrict(g, o, row.region), atWar: { region: row.region, people: row.people, lift: row.kit.lift ?? 0 } });
  }
  const O = g.owners.length, N = ROUNDS.length, gd = g.goods;
  for (let o = 0; o < O; o++) {
    for (let e = 0; e < EQUIP_KINDS; e++) spreadShortfall(g, s, o, kitForm(e as EquipKind), kitTotal[o * EQUIP_KINDS + e], (i) => (f.arm[i] === 0 ? peopleOf(g, s, i) : 0));
    for (let n = 0; n < N; n++) spreadShortfall(g, s, o, ROUNDS[n], gd.armed[o] ? gd.rounds0[o * N + n] : -1, (i) => holds(g, s, i, ROUNDS[n]));
  }
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i]) continue;
    f.full[i] = peopleOf(g, s, i);
    for (let k = 0; k < FORM_KINDS; k++) f.kitFull[i * FORM_KINDS + k] = a[formCell(g, i, k as FormKind)];
  }
}
