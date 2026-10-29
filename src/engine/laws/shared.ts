import { type Params } from '../rules';
import { FOOTING, FORCE, FORM, GOODS, KIND, SETTING, SETTINGS, STANCE, depthKm, formCell, peopleIn, shareOf, type FormKind, type Geography, type State } from '../world';
import { TALLY, TALLY_KINDS, forceTotal, forcesAt, formsAt, type Tally } from '../formations';
import { LAW, unasked, type Reactions } from '../reactions';
import { EQUIP_LIST, KIT } from '../kit';

export const people = peopleIn;
/**
 * Share of its work a region still does while protests and strikes spread against its government:
 * all of it while at least protestLine back the government, down to 1 - protestWork when no one
 * does, and a crackdown breaks the strikes up. Under an enemy of their own nation, people work for
 * the occupier only as far as its garrison holds them down.
 */
export function workFactor(g: Geography, s: State, P: Params, r: number): number {
  if (s.holder[r] !== g.homeOwner[r]) return 1 - (unrestIn(g, s, P, r)?.short ?? 0);
  if (setting(s, s.holder[r], SETTING.crackdown) > 0) return 1;
  return 1 - (P.protestWork * Math.max(0, P.protestLine - shareOf(s, r, KIND.backing))) / P.protestLine;
}

/** Share of the call-up that reports, given the share of the nation backing the war (-1 where it has no people). */
export const willingToServe = (P: Params, war: number) => (war < 0 ? 1 : Math.min(1, war / P.draftLine));
export const setting = (s: State, o: number, k: number) => s.setting[o * SETTINGS + k];
export const atWar = (s: State, O: number, a: number, b: number) => s.stance[a * O + b] === STANCE.war;
/** Trade stops between nations at war, and where either has stopped trading with the other. */
export const tradeCut = (s: State, O: number, a: number, b: number) =>
  s.stance[a * O + b] === STANCE.war || s.embargo[a * O + b] === 1 || s.embargo[b * O + a] === 1;
export const friendly = (s: State, O: number, a: number, b: number) => a === b || s.stance[a * O + b] === STANCE.ally;
/** Whether nation w knows the losses o's forces take: its own, its allies' and its enemies' (it fights them). */
export const knowsLosses = (s: State, O: number, w: number, o: number) => friendly(s, O, w, o) || atWar(s, O, w, o);
/** Whether b fights on a's side in the air: a itself, its ally, or a nation at war with one of a's enemies and not with a. */
export function sameSide(s: State, O: number, a: number, b: number): boolean {
  if (friendly(s, O, a, b)) return true;
  if (atWar(s, O, a, b)) return false;
  for (let c = 0; c < O; c++) if (atWar(s, O, a, c) && atWar(s, O, b, c)) return true;
  return false;
}

const watersCache = new WeakMap<Geography, readonly (readonly number[])[]>();

/** Per region: for a sea zone, the nations whose home coast it touches (its waters' owners); empty for land. */
export function coastsOf(g: Geography): readonly (readonly number[])[] {
  let out = watersCache.get(g);
  if (out) return out;
  out = g.regions.map((z) => {
    if (z.kind !== 'sea') return [];
    const by = new Set<number>();
    for (let k = g.adjStart[z.id]; k < g.adjStart[z.id + 1]; k++) {
      const l = g.links[g.adjLink[k]], r = l.a === z.id ? l.b : l.a;
      if (l.kind === 'coast' && g.regions[r].kind === 'land' && g.homeOwner[r] >= 0) by.add(g.homeOwner[r]);
    }
    return [...by].sort((a, b) => a - b);
  });
  watersCache.set(g, out);
  return out;
}

const ownWatersCache = new WeakMap<Geography, readonly (readonly number[])[]>();

/** Per owner: the sea zones that are its waters, those touching its home coast. */
export function watersOf(g: Geography): readonly (readonly number[])[] {
  let out = ownWatersCache.get(g);
  if (out) return out;
  const by: number[][] = g.owners.map(() => []);
  coastsOf(g).forEach((owners, z) => { for (const b of owners) by[b].push(z); });
  ownWatersCache.set(g, (out = by));
  return out;
}

/** Fewest enemy troops that stand on a nation's land as an invasion, not a straggler. A guess, as the chronicle's cut-off count. */
export const INVADERS = 100;

/**
 * Whether x's forces in sea zone z stand in b's waters as an intruder: z touches b's home coast, the two
 * are at peace and neither's ally or partner. In waters x shares with b, its ships are at home unless
 * it stands at pressure or quarantine toward b.
 */
export function intrudes(g: Geography, s: State, x: number, b: number, z: number): boolean {
  const O = g.owners.length, coasts = coastsOf(g)[z];
  if (x === b || !coasts.includes(b) || s.stance[x * O + b] !== STANCE.peace || g.partners[x * O + b]) return false;
  return !coasts.includes(x) || s.footing[x * O + b] >= FOOTING.pressure;
}

export function inNationAtWar(s: State, O: number, o: number): boolean {
  for (let b = 0; b < O; b++) if (s.stance[o * O + b] === STANCE.war) return true;
  return false;
}

/**
 * Fighting strength one owner can bring to bear in a region, attacking or defending its own side's
 * ground. Only so many can fight at once: the front across a region is about as wide as the region,
 * and forces beyond what it holds wait their turn, so a bigger stack fights longer, not harder. On
 * land the troops fight with their kit, each weighed by the ground: defending infantry gains in
 * mountains and cities, armour loses in both, and a defender's artillery fires on ground it knows.
 * Kit fights only as far as the men in the front can crew it: the line is held by the equipped
 * formations, and the depth behind it is reservists and rear echelons, so men added beyond the front
 * never thin out the kit that fights.
 */
export function strengthOf(g: Geography, s: State, t: Tally, P: Params, r: number, o: number, defending = false, air?: ArrayLike<number>): number {
  const a = t.amount, c = (r * g.owners.length + o) * TALLY_KINDS, morale = g.quality[o] * t.readiness[r * g.owners.length + o];
  if (g.regions[r].kind !== 'sea') return landStrength(g, P, r, a.subarray(c, c + TALLY_KINDS), morale, defending);
  // With the day's sky (DayReport.skyAir) the planes that fight are those over the zone, not those standing in it.
  const front = Math.min(fightingWeight(g, P, r, a[c], a[c + TALLY.sailors], air ? 0 : a[c + TALLY.aircraft]), P.frontDensity * depthKm(g, r));
  const overhead = air ? P.planeWeight * air[r * g.owners.length + o] : 0;
  return front * morale * (1 - P.seaMissileShare * (1 - seaFire(g, s, t, P, r, o))) + overhead;
}

/**
 * strengthOf on land for troops and kit counted by tally kind, at a quality times readiness: what a
 * battle weighs, and what a nation reckons an attack it could make would weigh.
 */
export function landStrength(g: Geography, P: Params, r: number, a: ArrayLike<number>, morale: number, defending: boolean): number {
  const raw = a[TALLY.troops];
  if (raw <= 0) return 0;
  const front = Math.min(raw, P.frontDensity * depthKm(g, r));
  const rugged = g.regions[r].rugged;
  const hasKit = a[TALLY.armour] > 0 || a[TALLY.artillery] > 0 || a[TALLY.airDefence] > 0;
  if (!hasKit && !defending) return front * morale;
  const urban = urbanFactor(g, P, r);
  let crews = 0, kit = 0;
  for (const e of EQUIP_LIST) {
    const n = a[TALLY.armour + e];
    if (n <= 0) continue;
    const K = KIT[e];
    crews += n * K.crew.value;
    kit += n * K.firepower.value * (1 + (K.mountains.value - 1) * rugged) * urban ** K.urban.value * (defending ? K.defend.value : 1);
  }
  const manned = crews > front ? front / crews : 1;
  const troops = defending ? front * P.defenderBonus * urban * (1 + P.ruggedDefence * rugged) : front;
  return (troops + manned * kit) * morale;
}

/** How much a region's buildings favour a defender street by street: 1 in open country, more in a dense city. */
export function urbanFactor(g: Geography, P: Params, r: number): number {
  const density = g.regions[r].people0 / Math.max(g.regions[r].areaKm2, 1);
  return 1 + P.urbanBonus * Math.max(0, Math.log10(density / P.urbanDensity));
}

/**
 * What a group of forces counts for in a fight in a region. Ground is held by troops; ships in port
 * and planes on the ground do not fight for it, and planes join a land battle only by striking. At
 * sea, ships and the planes over them fight.
 */
export function fightingWeight(g: Geography, P: Params, r: number, troops: number, ships: number, planes: number): number {
  return g.regions[r].kind === 'sea' ? P.shipWeight * ships + P.planeWeight * planes : troops;
}

/** Fighting weight an owner holds in a region beyond what its front can use, weighed by quality and readiness: its fresh reserves. */
export function depthOf(g: Geography, t: Tally, P: Params, r: number, o: number): number {
  const a = t.amount, c = (r * g.owners.length + o) * TALLY_KINDS;
  const raw = fightingWeight(g, P, r, a[c], a[c + TALLY.sailors], a[c + TALLY.aircraft]);
  return Math.max(0, raw - P.frontDensity * depthKm(g, r)) * g.quality[o] * t.readiness[r * g.owners.length + o];
}

export function enemyStrength(g: Geography, s: State, t: Tally, P: Params, r: number, o: number): number {
  const O = g.owners.length;
  let e = 0;
  for (let b = 0; b < O; b++) if (b !== o && atWar(s, O, o, b)) e += strengthOf(g, s, t, P, r, b);
  return e;
}

export function enemyForcesAt(g: Geography, s: State, t: Tally, r: number, o: number): number {
  const O = g.owners.length;
  let e = 0;
  for (let b = 0; b < O; b++) if (atWar(s, O, o, b)) e += forceTotal(t, O, r, b);
  return e;
}

export function distanceKm(g: Geography, a: number, b: number): number {
  const ra = g.regions[a], rb = g.regions[b];
  return Math.hypot((ra.lon - rb.lon) * Math.cos((((ra.lat + rb.lat) / 2) * Math.PI) / 180), ra.lat - rb.lat) * 111;
}

/** Calls `f` with each region whose sky reaches r's (Geography.skyNear). */
export function skyNeighbours(g: Geography, r: number, f: (v: number) => void) {
  for (let k = g.skyStart[r]; k < g.skyStart[r + 1]; k++) f(g.skyNear[k]);
}

/** Whether b's sky reaches a's. */
export function skyReaches(g: Geography, a: number, b: number): boolean {
  for (let k = g.skyStart[a]; k < g.skyStart[a + 1]; k++) if (g.skyNear[k] === b) return true;
  return false;
}

export function linkBetween(g: Geography, a: number, b: number): number {
  for (let k = g.adjStart[a]; k < g.adjStart[a + 1]; k++) {
    const id = g.adjLink[k];
    const l = g.links[id];
    if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) return id;
  }
  return -1;
}

/** Resistance under an occupier: who resists, the occupier's troops there, and the share of the garrison it needs that it lacks. */
export interface Unrest {
  readonly resisters: number;
  readonly garrison: number;
  readonly needed: number;
  readonly short: number;
  /** The occupier's side's army formations there. */
  readonly forms: readonly number[];
}

/**
 * Under an enemy at war with their own nation, the people loyal to it who back its war resist: they
 * strike, hide what they can and raid. The occupier needs garrisonPer troops for each of them to hold
 * them down. Null where nobody resists.
 */
export function unrestIn(g: Geography, s: State, P: Params, r: number): Unrest | null {
  const h = s.holder[r], home = g.homeOwner[r], O = g.owners.length;
  if (!isOccupied(g, s, r) || h < 0 || g.regions[r].kind !== 'land' || !atWar(s, O, home, h)) return null;
  const resisters = people(s, r) * shareOf(s, r, KIND.loyalty) * shareOf(s, r, KIND.war);
  if (resisters <= 0) return null;
  const f = s.forms, forms: number[] = [];
  let garrison = 0;
  for (let i = 0; i < f.alive.length; i++) {
    if (!f.alive[i] || f.region[i] !== r || f.arm[i] !== FORCE.troops || !friendly(s, O, h, f.owner[i])) continue;
    forms.push(i);
    garrison += s.amount[formCell(g, i, FORM.people)];
  }
  const needed = resisters * P.garrisonPer;
  return { resisters, garrison, needed, short: Math.max(0, 1 - garrison / needed), forms };
}

/** Held by someone other than the nation whose people live there. */
export function isOccupied(g: Geography, s: State, r: number): boolean {
  return g.homeOwner[r] >= 0 && s.holder[r] !== g.homeOwner[r];
}

/**
 * Today's goods, as the laws write their reactions: where each good is used, what each nation makes,
 * and which reactions to read back after rationing (what was met, what was traded, what was fired).
 */
export interface GoodsDay {
  /** Per region x good: what is used there today (industry, homes, plants, refining, eating), the market's measure of where stock should go. */
  readonly need: Float64Array;
  /** Per owner x good: what the nation makes today. */
  readonly made: Float64Array;
  /** Per owner: its trend output against the snapshot's, which its wells, refineries and plants keep pace with. */
  readonly trend: Float64Array;
  /** Per region: the working share of its grid's capacity today. */
  readonly grid: Float64Array;
  /** Per region x good: the reaction for its use by industry and homes, and for its power plants, or -1. */
  readonly useRx: Int32Array;
  readonly burnRx: Int32Array;
  /** Trade reactions today: reaction index, owner * GOODS + good, and +1 for an import or -1 for an export. */
  readonly trade: number[];
  /** Per region x good, scratch for the market: each network's stock and need at its root, and what each port ships abroad. */
  readonly netStock: Float64Array;
  readonly netNeed: Float64Array;
  readonly exportDraw: Float64Array;
}

export function createGoodsDay(g: Geography): GoodsDay {
  const R = g.regions.length, O = g.owners.length;
  return {
    need: new Float64Array(R * GOODS), made: new Float64Array(O * GOODS), trend: new Float64Array(O), grid: new Float64Array(R),
    useRx: new Int32Array(R * GOODS), burnRx: new Int32Array(R * GOODS), trade: [],
    netStock: new Float64Array(R * GOODS), netNeed: new Float64Array(R * GOODS), exportDraw: new Float64Array(R * GOODS),
  };
}

export function resetGoodsDay(day: GoodsDay) {
  day.need.fill(0);
  day.made.fill(0);
  day.useRx.fill(-1);
  day.burnRx.fill(-1);
  day.trade.length = 0;
  day.netStock.fill(0);
  day.netNeed.fill(0);
  day.exportDraw.fill(0);
}

/** An owner's fleets standing in a sea region, as of the last count. */
export const fleetsAt = (s: State, t: Tally, O: number, r: number, o: number) => formsAt(t, O, r, o).filter((i) => s.forms.arm[i] === FORCE.ships);

/**
 * Share of a day of battle's missiles an owner's fleets in a sea region hold in their own magazines;
 * 1 for a nation whose munitions open sources do not give.
 */
export function seaFire(g: Geography, s: State, t: Tally, P: Params, r: number, o: number): number {
  const want = P.missilesPerSailor * forcesAt(t, g.owners.length, r, o, TALLY.sailors);
  if (!g.goods.armed[o] || !(want > 0)) return 1;
  let held = 0;
  for (const i of fleetsAt(s, t, g.owners.length, r, o)) held += s.amount[formCell(g, i, FORM.missiles)];
  return Math.min(1, held / want);
}

/**
 * Formations of owner o fire `want` rounds of kind k today, as one reaction drawing from each by what
 * it holds beyond what today's earlier draws took. Returns the share of `want` they hold, which is
 * how far today's fire lands; a nation whose munitions open sources do not give fires in full without
 * counting.
 */
export function fire(g: Geography, s: State, o: number, forms: readonly number[], k: FormKind, want: number, limit: number, rx: Reactions): number {
  if (!g.goods.armed[o] || !(want > 0)) return 1;
  const free = forms.map((i) => unasked(s.amount, rx, formCell(g, i, k)));
  const held = free.reduce((a, x) => a + x, 0);
  if (held <= 0) return 0;
  const rate = Math.min(want, held);
  rx.begin(LAW.fire, s.forms.region[forms[0]], rate, limit);
  forms.forEach((i, n) => { if (free[n] > 0) rx.term(formCell(g, i, k), -free[n] / held); });
  return rate / want;
}
