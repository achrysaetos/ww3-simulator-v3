// Why a nation would fight another: a short table of reasons (STAKES), each a number with a place and a
// sentence. One rule weighs them for every nation. Run through another nation's eyes, the same rule is
// that nation's prediction of what the first would do: it sees the polls, treaties and stances every
// government can know, and the forces and raids its own picture holds. A supposed act (a landing, a
// blockade) is weighed as if it had happened.
//
// A treaty ally is not at war the day its ally is: it enters at its next review by this rule, naming
// its treaty, and a nation that fights only for a treaty fights only in its theatre (theatre()).

import { claims } from '../aims';
import { POLL_MOE } from '../beliefs';
import { TALLY, heldBy, holds, peopleOf } from '../formations';
import { distanceKm, watersOf } from '../laws/shared';
import { turnedBack } from '../laws/sea';
import { restOf } from '../sites';
import { COMMIT, FOOTING, FORCE, FORM, KIND, MAX_FORMATIONS, STANCE, peopleIn, type Commit, type Geography, type Owner, type State } from '../world';
import type { Reading } from './read';

// Every constant below is a guess unless its note says otherwise.

/** The stake, in the entry rule's one measure, worth a limited war (air strikes, and fleets to break a blockade) and a full one. A scale, not data. */
const LIMITED_STAKE = 1;
const FULL_STAKE = 2;
/** Share of its people backing a war at or above which a nation's reasons for a war count in full, and it lets an ally fight from its bases. */
export const CONSENT_WAR = 0.45;
/**
 * Share of the forces it has that a nation whose people nobody polls (none on the map) can lose before
 * it makes peace or refuses to enter another war. Support for distant wars falls as casualties mount (Mueller, 1973); the level is a guess.
 */
export const SUE_FORCES = 0.4;
/** Share of a nation's sea lanes an enemy fleet must close for its blockade to count. */
export const BLOCKADE_SHUT = 0.5;
/**
 * How far from its own home land, and from the land of the ally it fights for, a nation that fights only
 * for a treaty sends its forces: its own seas and the approaches to its ally. About the distance from
 * Taiwan to Okinawa, the same reach as THREAT_KM.
 */
export const THEATRE_KM = 500;
/**
 * How close the enemy must fight to a nation's land for it to let an ally fight from its bases: about
 * the distance from Taiwan to Okinawa. Japan's 2015 security laws allow it to fight beside the US when
 * an attack on it threatens Japan's survival; how near that is, is a guess.
 */
const THREAT_KM = 500;
/** How much more an ally's harm weighs than a partner's: a treaty pledges defence, the Taiwan Relations Act arms and "grave concern". */
const ALLY_WEIGHT = 1.5;
/** Share of the weight left when the nation fought for started its war with the enemy, or with the enemy's ally: treaties are defensive. */
const STARTED_WEIGHT = 0.5;
/** Stake of the enemy's troops ashore on a partner's land, or land it holds: published wargames assume the US fights an invasion of Taiwan. */
const INVADED_STAKE = FULL_STAKE;
/**
 * Stake of each enemy air wing bombing a partner's land, its plants and ports among it but not its
 * airfields: five make a campaign worth strikes, as China's opening strikes in published wargames come
 * from dozens of bases.
 */
const WING_STAKE = 0.2;
/** Most that bombing from the air can add: an air campaign alone is answered from the air. */
const BOMBING_STAKE = LIMITED_STAKE;
/**
 * Stake of each month an enemy fleet shuts most of a partner's sea lanes, plus a share of what its
 * people go without in food and in energy: a short blockade brings arms, not war (the Taiwan Relations
 * Act), and a long starvation blockade brings escorts and then war. Berlin 1948 was answered by an
 * airlift; the weights are guesses.
 */
const BLOCKADE_MONTH = 0.03;
const HUNGER_MONTH = 0.2;
const DARK_MONTH = 0.05;
/** Stake of an ally fighting in full from bases on its land with the enemy near its shores: worth letting it fight from them. */
const HOST_STAKE = LIMITED_STAKE;

export type StakeRow = 'own' | 'treaty' | 'invaded' | 'bombed' | 'blockaded' | 'host' | 'claim';

/** One reason to fight: its row, its weight, the nation it is for (the judge itself for own and claim) and where it holds. */
export interface Reason { readonly row: StakeRow; readonly value: number; readonly for: number; readonly place: number }
export interface Stake { readonly total: number; readonly level: Commit; readonly will: number; readonly reasons: readonly Reason[] }

/** Something that has not happened, weighed as if it had: a prediction. A quarantine is weighed as a blockade whose ships fire on nobody. */
export interface Supposition { readonly act: 'take' | 'blockade' | 'quarantine'; readonly by: number; readonly on: number; readonly place: number; readonly days: number }

/** One weighing: whose eyes, whose stake, against whom. */
interface Ask {
  readonly rd: Reading;
  readonly j: number;
  readonly a: number;
  readonly suppose?: Supposition;
  /** The judge's people backing a war, or -1 where it has none on the map. */
  readonly war: number;
  readonly will: number;
}

/**
 * The rows. Each finds its reasons against the enemy and says them in a sentence. The own row is war in
 * full whatever the public thinks; the rows for another nation count as far as the judge's public backs
 * a war (will), and only within reach of the judge's ships and planes.
 */
const STAKES: Readonly<Record<StakeRow, { readonly find: (q: Ask) => Reason[]; readonly say: (g: Geography, x: Reason, a: Owner) => string }>> = {
  own: { find: ownRow, say: (g, x, a) => `${a.the} attacked its land or forces at ${g.regions[x.place].name}` },
  treaty: {
    // Sourced obligations: US-Japan 1960 Art. 5, US-ROK 1953 Art. III, Sino-DPRK 1961 Art. II, Russia-DPRK 2024
    // Art. 4 each bind a party to an armed attack on the other's territory. The US's home is off the map,
    // out of every enemy's reach, and its seat of government is not on it, so no treaty calls an ally to
    // it; an attack on US forces in Japan is an attack on Japan's territory, Japan's own row (Art. 5
    // covers only the territories under Japan's administration).
    find: (q) => forOthers(q, true, (v, weight) => {
      const at = attackOn(q, v);
      return at >= 0 ? [{ row: 'treaty', value: FULL_STAKE * weight, for: v, place: at }] : [];
    }),
    say: (g, x, a) => `its treaty with ${g.owners[x.for].the} binds it: ${a.the} attacked ${g.regions[x.place].name}`,
  },
  invaded: {
    find: (q) => forOthers(q, false, (v, weight, ally) => {
      const at = invaded(q, q.a, v);
      return at >= 0 ? [{ row: 'invaded', value: INVADED_STAKE * (ally ? ALLY_WEIGHT : 1) * weight, for: v, place: at }] : [];
    }),
    say: (g, x, a) => `${a.whose} troops are ashore at ${g.regions[x.place].name}, ${g.owners[x.for].whose} land`,
  },
  bombed: {
    find: (q) => forOthers(q, false, (v, weight, ally) => {
      const raids = bombing(q, v);
      return raids.length ? [{ row: 'bombed', value: Math.min(BOMBING_STAKE, WING_STAKE * raids.length) * (ally ? ALLY_WEIGHT : 1) * weight, for: v, place: raids[0] }] : [];
    }),
    say: (g, x, a) => `${a.whose} air wings bomb ${g.owners[x.for].the}, ${g.regions[x.place].name} among it`,
  },
  blockaded: {
    find: (q) => forOthers(q, false, (v, weight, ally) => {
      const months = blockadeMonths(q, v);
      if (months <= 0) return [];
      const { hunger, dark } = siege(q.rd, q.a, v);
      const value = months * (BLOCKADE_MONTH + HUNGER_MONTH * hunger + DARK_MONTH * dark) * (ally ? ALLY_WEIGHT : 1) * weight;
      return value > 0 ? [{ row: 'blockaded', value, for: v, place: q.rd.w.geo.capital[v] }] : [];
    }, (v) => atWar(q, q.a, v) || quarantines(q.rd.w.state, q.rd.w.geo.owners.length, q.a, v)),
    say: (g, x, a) => `${a.whose} blockade or quarantine has shut ${g.owners[x.for].whose} sea lanes`,
  },
  host: { find: hostRow, say: (g, x, a) => `${g.owners[x.for].the} fights in full from its bases, and ${a.the} fights near its shores at ${g.regions[x.place].name}` },
  claim: {
    find: (q) => {
      const g = q.rd.w.geo;
      return claims(g, q.j, q.a) && g.capital[q.a] >= 0 ? [{ row: 'claim', value: FULL_STAKE, for: q.j, place: g.capital[q.a] }] : [];
    },
    say: (_g, _x, a) => `its constitution claims ${a.whose} land`,
  },
};

const ROWS = Object.keys(STAKES) as StakeRow[];

/**
 * What `judge` has at stake against `a`, read through `eyes`' picture. When eyes.o === judge this is judge's own
 * decision; otherwise it is eyes' prediction of judge's decision, from what eyes can see of judge (its polls,
 * treaties, forces in reach). With `suppose`, the rows read the supposed act as done.
 */
export function stake(eyes: Reading, judge: number, a: number, suppose?: Supposition): Stake {
  const war = eyes.poll(judge, KIND.war);
  const s = eyes.w.state, O = eyes.w.geo.owners.length;
  // A nation nobody polls weighs its losses instead. At peace it has lost nothing in battle: what it no
  // longer has, it gave away as arms. Another nation's losses are not seen, so a prediction takes it as whole.
  const fighting = s.stance.subarray(judge * O, judge * O + O).includes(STANCE.war);
  const lost = judge === eyes.o && fighting ? Math.max(0, 1 - forcesLost(eyes) / SUE_FORCES) : 1;
  const will = war >= 0 ? Math.min(1, war / CONSENT_WAR) : lost;
  const q: Ask = { rd: eyes, j: judge, a, suppose, war, will };
  const reasons = ROWS.flatMap((row) => STAKES[row].find(q));
  const total = reasons.reduce((t, x) => t + x.value, 0);
  return { total, will, reasons, level: total >= FULL_STAKE ? COMMIT.full : total >= LIMITED_STAKE ? COMMIT.limited : COMMIT.none };
}

/** The reasons in words, most weighty first, for an order's note. */
export function sayReasons(g: Geography, a: number, reasons: readonly Reason[]): string {
  return [...reasons].sort((x, y) => y.value - x.value).map((x) => STAKES[x.row].say(g, x, g.owners[a])).join('; ');
}

/**
 * Where the reader fights its war with `e`, or null where it fights it anywhere. A nation that has no
 * reason of its own against e, only its treaty, fights within THEATRE_KM of its own home land and of the
 * land of an ally at war with e. A nation with no home land on the map is bound by its allies' alone.
 */
export function theatre(rd: Reading, e: number): Uint8Array | null {
  const { w, o } = rd, g = w.geo, s = w.state, O = g.owners.length, R = g.regions.length;
  if (stake(rd, o, e).reasons.some((x) => x.row !== 'treaty')) return null;
  const allies = new Uint8Array(O);
  for (let v = 0; v < O; v++) allies[v] = v !== o && s.stance[o * O + v] === STANCE.ally && s.stance[v * O + e] === STANCE.war ? 1 : 0;
  const mine: number[] = [], theirs: number[] = [];
  for (let r = 0; r < R; r++) {
    if (g.regions[r].kind !== 'land' || g.homeOwner[r] < 0) continue;
    if (g.homeOwner[r] === o) mine.push(r);
    else if (allies[g.homeOwner[r]]) theirs.push(r);
  }
  const near = (land: readonly number[], r: number) => land.some((x) => distanceKm(g, x, r) <= THEATRE_KM);
  const out = new Uint8Array(R);
  if (!mine.length && !theirs.length) return out;
  for (let r = 0; r < R; r++) out[r] = (!mine.length || near(mine, r)) && (!theirs.length || near(theirs, r)) ? 1 : 0;
  return out;
}

/** What the reader believes b has in region r, troops, ships and planes together. */
export const seen = (rd: Reading, b: number, r: number) => rd.forces(b, r, TALLY.troops) + rd.forces(b, r, TALLY.sailors) + rd.forces(b, r, TALLY.aircraft);

export const hasAirBase = (g: Geography, r: number) => {
  if (restOf(g, r, 'airbase') > 0) return true;
  for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) if (g.sites[i].kind === 'airbase') return true;
  return false;
};

/** Share of the forces a nation had at the snapshot that it has lost. */
export function forcesLost(rd: Reading): number {
  const { w, o } = rd, g = w.geo;
  const now = heldBy(g, w.state, o, FORM.people), had = g.personnel0[o];
  return had > 0 ? Math.max(0, 1 - now / had) : 0;
}

/**
 * Where a has troops on v's home land, as the reader last saw, or holds some of it: the first such
 * region, or -1. A blockade alone does not count.
 */
export function invades(rd: Reading, a: number, v: number): number {
  const g = rd.w.geo, s = rd.w.state;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.homeOwner[r] !== v || g.regions[r].kind !== 'land') continue;
    if (s.holder[r] === a) return r;
    if (s.holder[r] === v && rd.forces(a, r, TALLY.troops) > 0) return r;
  }
  return -1;
}

/**
 * What a's blockade does to b, as the reader can see it: the share of b's sea lanes shut where it has
 * seen a's fleets on them, and the share of b's food and energy its people go without. Shipping that
 * stops, famine and blackouts are not secrets.
 */
export function siege(rd: Reading, a: number, b: number): { closed: number; hunger: number; dark: number } {
  const g = rd.w.geo, s = rd.w.state, report = rd.report;
  let lanes = 0, closed = 0;
  for (const lane of g.lanes) {
    if (s.holder[lane.to] !== b) continue;
    lanes++;
    if (report.laneOpen[lane.id] < 0.5 && lane.via.some((z) => rd.forces(a, z, TALLY.sailors) > 0)) closed++;
  }
  let people = 0, fed = 0, lit = 0;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.homeOwner[r] !== b || s.holder[r] !== b || g.regions[r].kind !== 'land') continue;
    const p = peopleIn(s, r);
    people += p;
    fed += report.foodMet[r] * p;
    lit += report.energyMet[r] * p;
  }
  return { closed: lanes ? closed / lanes : 0, hunger: people ? 1 - fed / people : 0, dark: people ? 1 - lit / people : 0 };
}

/** Whether x and y are at war, or would be under the supposed act. */
function atWar(q: Ask, x: number, y: number): boolean {
  const O = q.rd.w.geo.owners.length, p = q.suppose;
  return q.rd.w.state.stance[x * O + y] === STANCE.war || (!!p && ((x === p.by && y === p.on) || (x === p.on && y === p.by)));
}

/** Whether v started its war with a, or with an ally a fights beside: a treaty does not call its parties to an aggressor's war. */
function aggressor(s: State, O: number, v: number, a: number): boolean {
  if (s.started[v * O + a]) return true;
  for (let x = 0; x < O; x++) if (s.stance[a * O + x] === STANCE.ally && s.stance[v * O + x] === STANCE.war && s.started[v * O + x]) return true;
  return false;
}

/**
 * The rows for another nation v that a fights and the judge does not: its allies (treaty only) or its
 * allies and partners, whose capital the judge's ships or planes can reach. `weight` is the judge's
 * will, halved where v started the war.
 */
function forOthers(q: Ask, alliesOnly: boolean, row: (v: number, weight: number, ally: boolean) => Reason[], wronged = (v: number) => atWar(q, q.a, v)): Reason[] {
  const { rd, j, a } = q, g = rd.w.geo, s = rd.w.state, O = g.owners.length;
  const out: Reason[] = [];
  for (let v = 0; v < O; v++) {
    if (v === j || v === a || !wronged(v) || atWar(q, j, v)) continue;
    const ally = s.stance[j * O + v] === STANCE.ally;
    if (!(ally || (!alliesOnly && g.partners[j * O + v])) || g.capital[v] < 0 || !canReach(q, g.capital[v])) continue;
    out.push(...row(v, q.will * (aggressor(s, O, v, a) ? STARTED_WEIGHT : 1), ally));
  }
  return out;
}

/** Where a has invaded v's home land, as the reader sees it or supposes, or -1. */
function invaded(q: Ask, a: number, v: number): number {
  const p = q.suppose;
  if (p && p.act === 'take' && p.by === a && p.on === v) return p.place;
  return invades(q.rd, a, v);
}

/** Where a has made an armed attack on v's home land, by air or ashore, or -1. */
function attackOn(q: Ask, v: number): number {
  const g = q.rd.w.geo, s = q.rd.w.state;
  for (const x of q.rd.raids) if (x.by === q.a && g.homeOwner[x.onto] === v && s.holder[x.onto] === v) return x.onto;
  return invaded(q, q.a, v);
}

/**
 * Where the reader has seen a's air bases bomb v. Raids on v's airfields, and on anywhere v's wings
 * stand, do not count: knocking out the air that threatens a blockade line is an air war over that
 * line, not a campaign on v.
 */
function bombing(q: Ask, v: number): number[] {
  const { rd, a } = q, g = rd.w.geo, s = rd.w.state;
  return rd.raids.filter((x) => x.by === a && (s.holder[x.onto] === v || (x.site >= 0 && g.sites[x.site].operator === v)) &&
    !hasAirBase(g, x.onto) && rd.forces(v, x.onto, TALLY.aircraft) <= 0).map((x) => x.onto);
}

/**
 * Months a's fleets have shut most of v's sea lanes, or a's quarantine has turned back most of the
 * energy bound for v (inspections are announced), as the reader sees it or supposes; 0 if neither.
 */
function blockadeMonths(q: Ask, v: number): number {
  const p = q.suppose, g = q.rd.w.geo, s = q.rd.w.state, O = g.owners.length;
  if (p && p.act !== 'take' && p.by === q.a && p.on === v) return p.days / 30;
  if (quarantines(s, O, q.a, v)) return turnedBack(g, s, q.rd.report, v) >= BLOCKADE_SHUT ? (s.day - s.footingDay[q.a * O + v]) / 30 : 0;
  return siege(q.rd, q.a, v).closed >= BLOCKADE_SHUT && s.warStart[v] >= 0 ? (s.day - s.warStart[v]) / 30 : 0;
}

const quarantines = (s: State, O: number, a: number, v: number) => s.stance[a * O + v] !== STANCE.war && s.footing[a * O + v] === FOOTING.quarantine;

/** Whether the judge has ships or air wings within strike range of a place: its forces could reach the fight. */
function canReach(q: Ask, place: number): boolean {
  const g = q.rd.w.geo;
  for (let r = 0; r < g.regions.length; r++) {
    if (q.rd.forces(q.j, r, TALLY.sailors) + q.rd.forces(q.j, r, TALLY.aircraft) > 0 && distanceKm(g, r, place) <= q.rd.P.airRangeKm) return true;
  }
  return false;
}

/**
 * a has attacked the judge: struck its land or a base it runs, put troops on its home land, or, at
 * peace with it, raided or fought where its forces stand on a nation a is at war with, or, under a
 * supposed blockade by a, has ships standing in the waters it would close. An attack on
 * troops serving under an ally's command, as US troops in Korea do under Combined Forces Command, is an
 * attack on them. At war, a battle where its forces stand may be its own attack, so only raids count.
 */
function ownRow(q: Ask): Reason[] {
  const { rd, j, a } = q, g = rd.w.geo, s = rd.w.state;
  const reason = (place: number, v: number): Reason[] => [{ row: 'own', value: FULL_STAKE, for: v, place }];
  const struck = (to: number) => {
    const h = s.holder[to];
    return h >= 0 && h !== j && atWar(q, h, a) && seen(rd, j, to) > 0 ? h : -1;
  };
  for (const x of rd.raids) {
    if (x.by !== a) continue;
    if (s.holder[x.onto] === j || (x.site >= 0 && g.sites[x.site].operator === j)) return reason(x.onto, j);
    if (struck(x.onto) >= 0) return reason(x.onto, struck(x.onto));
  }
  // A supposed blockade fights whatever ships stand in the waters it would close: escorts there are a tripwire.
  const p = q.suppose;
  if (p && p.act === 'blockade' && p.by === a && p.on !== j) {
    const at = watersOf(g)[p.on].find((z) => rd.forces(j, z, TALLY.sailors) > 0);
    if (at !== undefined) return reason(at, j);
  }
  if (atWar(q, j, a)) {
    const at = invaded(q, a, j);
    return at >= 0 ? reason(at, j) : [];
  }
  for (const x of rd.report.battles) if (x.sides.includes(a) && struck(x.region) >= 0) return reason(x.region, struck(x.region));
  return [];
}

/**
 * An ally that did not start the war fights a in full from bases on the judge's land, a fights within
 * THREAT_KM of the judge's land, and the judge's public is not against war.
 */
function hostRow(q: Ask): Reason[] {
  const { rd, j, a, war } = q, g = rd.w.geo, s = rd.w.state, O = g.owners.length, R = g.regions.length;
  if (war < CONSENT_WAR) return [];
  const home: number[] = [];
  for (let r = 0; r < R; r++) if (g.homeOwner[r] === j && g.regions[r].kind === 'land') home.push(r);
  const hosted: number[] = [];
  for (let v = 0; v < O; v++) {
    if (v === j || v === a || s.stance[j * O + v] !== STANCE.ally || !atWar(q, a, v) || aggressor(s, O, v, a) || s.commit[v * O + a] !== COMMIT.full) continue;
    if (home.some((r) => s.holder[r] === j && seen(rd, v, r) > 0)) hosted.push(v);
  }
  if (!hosted.length) return [];
  for (let r = 0; r < R; r++) {
    if (s.holder[r] === a || seen(rd, a, r) <= 0) continue;
    if (home.some((h) => distanceKm(g, h, r) <= THREAT_KM)) return hosted.map((v) => ({ row: 'host', value: HOST_STAKE, for: v, place: r }));
  }
  return [];
}

/** Days of arrivals from an off-map home a prediction counts for a backer fighting in full: about one crossing window's approach. A guess. */
const HORIZON = 30;

export interface Backer { readonly b: number; readonly stake: Stake }
export interface Opening { readonly odds: number; readonly backers: readonly Backer[] }

/**
 * The reader's odds in the theatre of `place` against e, were it to do `act` to e there: its sea and air
 * weight within air range of the place over e's and that of each nation it predicts would fight for e,
 * at the level stake() predicts through the reader's eyes, or that it already fights the reader at
 * if higher (stances and commitments are public). What is there counts as far as it is likely to fight
 * at all, and what it has elsewhere that would come within air range inside HORIZON (`arriving`) as far as
 * it is likely to fight in full (likely); one that stays out counts nothing. The reader and e count both. Backers are the nations it predicts would fight, with their reasons. Once the
 * odds fall under `floor` it stops counting: they are then at most what it returns.
 */
export function opening(rd: Reading, e: number, place: number, act: Supposition['act'], floor = 0): Opening {
  const { w, o, P } = rd, g = w.geo, s = w.state, O = g.owners.length;
  const near = inRange(g, place, P.airRangeKm);
  const weight = (b: number) => {
    let x = 0;
    for (const r of near) x += P.shipWeight * rd.forces(b, r, TALLY.sailors) + P.planeWeight * rd.forces(b, r, TALLY.aircraft);
    return x * g.quality[b];
  };
  const suppose: Supposition = { act, by: o, on: e, place, days: HORIZON };
  const backers: Backer[] = [];
  const ours = weight(o) + arriving(rd, o, place);
  let theirs = weight(e) + arriving(rd, e, place);
  for (let b = 0; b < O && ours >= floor * theirs; b++) {
    const fighting = s.stance[o * O + b] === STANCE.war ? s.commit[b * O + o] : COMMIT.none;
    if (b === o || b === e || s.stance[o * O + b] === STANCE.ally || !(fighting || s.stance[e * O + b] === STANCE.ally || g.partners[b * O + e])) continue;
    const st = stake(rd, b, o, suppose);
    if (Math.max(st.level, fighting) === COMMIT.none) continue;
    backers.push({ b, stake: st });
    const total = fighting === COMMIT.full ? FULL_STAKE : Math.max(st.total, fighting === COMMIT.limited ? LIMITED_STAKE : 0);
    theirs += weight(b) * likely(total, LIMITED_STAKE) + arriving(rd, b, place) * likely(total, FULL_STAKE);
  }
  return { odds: theirs > 0 ? ours / theirs : Infinity, backers };
}

/**
 * The stake a backer's reasons lose when its public's war support falls by a poll's margin under consent:
 * how far under a threshold a stake read through someone else's eyes may still be over it.
 */
const DOUBT = (FULL_STAKE * POLL_MOE.value) / CONSENT_WAR;

/**
 * How likely a backer whose stake reads `total` is to fight at the level whose threshold is `at`, as a
 * rival reckons it: certain at or over it, nil a poll's margin (DOUBT) under it, and in between in
 * proportion. A public a point under consent then moves the odds a little, not from full to limited.
 */
const likely = (total: number, at: number) => Math.max(0, Math.min(1, 1 + (total - at) / DOUBT));

const ranges = new WeakMap<Geography, Map<string, readonly number[]>>();

/** The regions within km of a place, kept per map. */
function inRange(g: Geography, place: number, km: number): readonly number[] {
  let byPlace = ranges.get(g);
  if (!byPlace) ranges.set(g, (byPlace = new Map()));
  const key = `${place}:${km}`;
  let out = byPlace.get(key);
  if (!out) {
    out = g.regions.filter((r) => distanceKm(g, r.id, place) <= km).map((r) => r.id);
    byPlace.set(key, out);
  }
  return out;
}

/**
 * The sea and air weight b has beyond air range of `place` that would come within it inside HORIZON
 * days: what it has elsewhere on the map, which flies or sails anywhere on it in that time, and what
 * it has at its homes off the map that its routes bring in time. The open order of battle, which every
 * government reads.
 */
function arriving(rd: Reading, b: number, place: number): number {
  const { w, P } = rd, g = w.geo, f = w.state.forms, near = inRange(g, place, P.airRangeKm);
  const days = new Map<string, number>();
  let x = 0;
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== b || f.arm[i] === FORCE.troops || near.includes(f.region[i])) continue;
    const ships = f.arm[i] === FORCE.ships, home = g.regions[f.region[i]].kind === 'home', key = home ? `${f.region[i]}:${ships}` : '';
    let d = home ? days.get(key) : 0;
    if (d === undefined) {
      const km = routeKm(g, f.region[i], ships);
      d = Math.min(...near.map((r) => km[r])) / (ships ? P.sailKmPerDay : P.flyKmPerDay);
      days.set(key, d);
    }
    if (d <= HORIZON) x += (ships ? P.shipWeight * peopleOf(g, w.state, i) : 0) + P.planeWeight * holds(g, w.state, i, FORM.aircraft);
  }
  return x * g.quality[b];
}

const routes = new WeakMap<Geography, Map<string, Float64Array>>();

/** Per region, the km from `from` along the links, by sea alone for ships or any way for planes, kept per map. */
function routeKm(g: Geography, from: number, ships: boolean): Float64Array {
  let byFrom = routes.get(g);
  if (!byFrom) routes.set(g, (byFrom = new Map()));
  const key = `${from}:${ships}`;
  let dist = byFrom.get(key);
  if (dist) return dist;
  const R = g.regions.length, done = new Uint8Array(R);
  dist = new Float64Array(R).fill(Infinity);
  dist[from] = 0;
  for (;;) {
    let u = -1;
    for (let r = 0; r < R; r++) if (!done[r] && dist[r] < Infinity && (u < 0 || dist[r] < dist[u])) u = r;
    if (u < 0) break;
    done[u] = 1;
    for (let k = g.adjStart[u]; k < g.adjStart[u + 1]; k++) {
      const l = g.links[g.adjLink[k]], v = l.a === u ? l.b : l.a;
      if (ships && g.regions[v].kind !== 'sea') continue;
      if (dist[u] + l.km < dist[v]) dist[v] = dist[u] + l.km;
    }
  }
  byFrom.set(key, dist);
  return dist;
}
