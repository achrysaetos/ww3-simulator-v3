// Battles: a record of each fight, read from the day's battle report after the laws have run. The
// battle maths stay in battleLaws (laws/contest.ts); a battle only names what they did: who attacked
// whom where, how each side's strength went day by day, the moments that turned it, and which
// formations lived through it. Formations gain a day of experience for each day they fight.

import { MAX_FORMATIONS, TALLY, forcesAt, peopleOf, type Tally } from './formations';
import { atWar, friendly } from './laws/shared';
import type { DayReport } from './report';
import { type Geography, type State } from './world';

export type BeatKind = 'breakthrough' | 'rout' | 'last stand' | 'out of supply' | 'surrender';

/** A moment that turned a battle, found in its numbers. `side` 0 is the attackers, 1 the defenders. */
export interface Beat {
  readonly day: number;
  readonly kind: BeatKind;
  readonly side: 0 | 1;
  /** The formation it names: slot then generation, or [-1, 0]. */
  readonly form: readonly [number, number];
}

export interface Battle {
  readonly id: number;
  readonly region: number;
  readonly started: number;
  /** The lead owner of the attackers, then of the defenders: the defenders are the side holding the ground. */
  readonly sides: readonly [number, number];
  /** The holder when it began. */
  readonly holder: number;
  /** The formations that fought in it, as slot and generation pairs. */
  readonly forms: number[];
  /** Day by day, the attackers' strength then the defenders'. An ended battle keeps its last day only. */
  readonly log: number[];
  readonly beats: Beat[];
  /** Days in a row each side has fought outnumbered three to one. */
  readonly outnumbered: [number, number];
  /** People each side has lost in it, killed, wounded or taken prisoner: the attackers, then the defenders. */
  readonly lost: [number, number];
  ended: number;
  /** For the attackers: they took the ground, or the defenders held it. */
  outcome: 'fighting' | 'taken' | 'held';
}

/** guess: a side beaten down to under half its strength in a day has been broken through. */
const BREAK = 0.5;
/** guess: fighting on at three to one against for a week is a last stand. */
const STAND_ODDS = 3, STAND_DAYS = 7;
/** guess: a side whose lead owner meets under half its needs there is out of supply. */
const SUPPLIED = 0.5;

/** Which side an owner fights on in a battle: 1 beside the defenders, 0 beside the attackers. */
export const sideOf = (s: State, O: number, b: Battle, o: number): 0 | 1 => (friendly(s, O, o, b.sides[1]) ? 1 : 0);

/** The battles an owner is fighting now, on either side. */
export function liveBattles(s: State, O: number, o: number): Battle[] {
  return s.battles.filter((b) => b.ended < 0 && (friendly(s, O, o, b.sides[0]) || friendly(s, O, o, b.sides[1])));
}

/** The attackers' and defenders' strength on the battle's last day. */
export function strengths(b: Battle): [number, number] {
  const n = b.log.length;
  return n ? [b.log[n - 2], b.log[n - 1]] : [0, 0];
}

/**
 * Open, extend and close battles from today's report: after captures and relocation, so the formations
 * standing in each region are today's.
 */
export function trackBattles(g: Geography, s: State, report: DayReport) {
  const O = g.owners.length, f = s.forms;
  const open = new Map<number, Battle>();
  for (const b of s.battles) if (b.ended < 0) open.set(b.region, b);
  const fought = new Set<number>();
  for (const day of report.battles) {
    const r = day.region;
    fought.add(r);
    let b = open.get(r);
    if (!b) {
      b = begin(s, O, day, s.battles.length ? s.battles[s.battles.length - 1].id + 1 : 0);
      s.battles.push(b);
      open.set(r, b);
    }
    for (let i = 0; i < MAX_FORMATIONS; i++) {
      if (!f.alive[i] || f.region[i] !== r || !day.sides.includes(f.owner[i])) continue;
      f.seasoned[i]++;
      if (!hasForm(b, i, f.gen[i])) b.forms.push(i, f.gen[i]);
    }
    const st = [0, 0];
    day.sides.forEach((o, k) => { const side = sideOf(s, O, b, o); st[side] += day.str[k]; b.lost[side] += day.lost[k]; });
    const before = strengths(b), first = b.log.length === 0;
    b.log.push(st[0], st[1]);
    const lead = (side: 0 | 1, from = -1): [number, number] => largest(g, s, b, side, from);
    for (const side of [0, 1] as const) {
      const other = (1 - side) as 0 | 1;
      if (!first && st[side] < BREAK * before[side] && st[other] > st[side]) b.beats.push({ day: s.day, kind: 'breakthrough', side: other, form: lead(other) });
      b.outnumbered[side] = st[other] >= STAND_ODDS * st[side] && st[side] > 0 ? b.outnumbered[side] + 1 : 0;
      if (b.outnumbered[side] === STAND_DAYS) b.beats.push({ day: s.day, kind: 'last stand', side, form: lead(side) });
      const owner = b.sides[side];
      if (report.supplied[r * O + owner] < SUPPLIED && !b.beats.some((x) => x.kind === 'out of supply' && x.side === side)) b.beats.push({ day: s.day, kind: 'out of supply', side, form: lead(side) });
    }
    for (const o of day.fell) b.beats.push({ day: s.day, kind: 'rout', side: sideOf(s, O, b, o), form: lead(sideOf(s, O, b, o), o) });
    for (const e of report.surrenders) if (e.region === r) b.beats.push({ day: s.day, kind: 'surrender', side: sideOf(s, O, b, e.owner), form: [-1, 0] });
  }
  for (const b of open.values()) {
    if (fought.has(b.region)) continue;
    b.ended = s.day;
    const h = s.holder[b.region];
    b.outcome = h >= 0 && h !== b.holder && friendly(s, O, h, b.sides[0]) ? 'taken' : 'held';
    b.log.splice(0, b.log.length - 2);
  }
}

function begin(s: State, O: number, day: DayReport['battles'][number], id: number): Battle {
  const h = s.holder[day.region];
  const strongest = (ok: (o: number) => boolean) => {
    let best = -1;
    day.sides.forEach((o, k) => { if (ok(o) && (best < 0 || day.str[k] > day.str[day.sides.indexOf(best)])) best = o; });
    return best;
  };
  const holding = h >= 0 ? strongest((o) => friendly(s, O, o, h)) : -1;
  const defender = holding >= 0 ? holding : strongest(() => true);
  const attacker = strongest((o) => atWar(s, O, o, defender));
  return { id, region: day.region, started: s.day, sides: [attacker, defender], holder: h, forms: [], log: [], beats: [], outnumbered: [0, 0], lost: [0, 0], ended: -1, outcome: 'fighting' };
}

function hasForm(b: Battle, i: number, gen: number): boolean {
  for (let k = 0; k < b.forms.length; k += 2) if (b.forms[k] === i && b.forms[k + 1] === gen) return true;
  return false;
}

/** The side's largest formation that fought in the battle and lives, of one owner if given. */
function largest(g: Geography, s: State, b: Battle, side: 0 | 1, owner: number): [number, number] {
  const f = s.forms, O = g.owners.length;
  let best: [number, number] = [-1, 0], most = 0;
  for (let k = 0; k < b.forms.length; k += 2) {
    const i = b.forms[k];
    if (!f.alive[i] || f.gen[i] !== b.forms[k + 1] || (owner >= 0 ? f.owner[i] !== owner : sideOf(s, O, b, f.owner[i]) !== side)) continue;
    const p = peopleOf(g, s, i);
    if (p > most) { most = p; best = [i, f.gen[i]]; }
  }
  return best;
}

/** The battles a formation lived through, ended or not, oldest first. */
export function battlesOf(s: State, i: number): Battle[] {
  return s.battles.filter((b) => hasForm(b, i, s.forms.gen[i]));
}

/**
 * The regions an owner can commit a reserve from to a battle: its own ground next to the battle, with
 * troops there, that borders no enemy-held land and no enemy forces but the battle's own.
 */
export function reservesFor(g: Geography, s: State, t: Tally, o: number, r: number): number[] {
  const O = g.owners.length;
  const hostile = (v: number) => (s.holder[v] >= 0 && atWar(s, O, o, s.holder[v])) || enemyThere(g, s, t, v, o);
  const out: number[] = [];
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.links[g.adjLink[k]];
    const v = l.a === r ? l.b : l.a;
    if (g.regions[v].kind !== 'land' || s.holder[v] !== o || forcesAt(t, O, v, o, TALLY.troops) < 1 || enemyThere(g, s, t, v, o)) continue;
    let front = false;
    for (let j = g.adjStart[v]; j < g.adjStart[v + 1] && !front; j++) {
      const m = g.links[g.adjLink[j]];
      const u = m.a === v ? m.b : m.a;
      if (u !== r && hostile(u)) front = true;
    }
    if (!front) out.push(v);
  }
  return out;
}

function enemyThere(g: Geography, s: State, t: Tally, r: number, o: number): boolean {
  const O = g.owners.length;
  for (let b = 0; b < O; b++) if (b !== o && atWar(s, O, o, b) && forcesAt(t, O, r, b, TALLY.troops) + forcesAt(t, O, r, b, TALLY.sailors) >= 1) return true;
  return false;
}
