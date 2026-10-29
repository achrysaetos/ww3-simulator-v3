// What a nation knows when it decides. This is the one place a decision reads another nation's state:
// foreign forces as its picture holds them (knowledge.ts), raids as the struck side saw them, and the
// facts any government can know. Its own forces, its allies' and its own live orders it knows exactly.
// Another nation's orders it never sees, only what they do.
//
// Public, and so read straight from the state: who holds each region, stances, treaties, partners,
// offers of peace and who started each war; polls; published defence budgets; sea lanes' openness,
// famine and blackouts; the day's battles, which both sides see and report. Each is a guess about what
// a government can know.

import { LOOK, believed, gathering, lastLook, raidsSeen, siteSeen, skySeen, skyShareSeen, strikeUnseen, workSeen, type Raid, type Rise, type RivalSeen } from '../knowledge';

export type { Raid, Rise, RivalSeen };
import { TALLY, berthsAt, forcesAt, type TallyKind, type Tally } from '../formations';
import { obstacles, type Aim, type Obstacle } from '../aims';
import { findPath, findSafePath, liftPerDay, type Arm, type Intent } from '../orders';
import { distanceKm } from '../laws/shared';
import { nationalShares } from '../beliefs';
import type { Params } from '../rules';
import type { DayReport } from '../report';
import { SETTING, SETTINGS, STANCE, beliefIndex, type Belief, type World } from '../world';

/**
 * Days a raid counts as under way after the struck side last saw it flown: since the nation's last
 * weekly review. A guess.
 */
export const RAID_DAYS = 7;

export interface Reading {
  readonly w: World;
  /** Whose reading this is. */
  readonly o: number;
  readonly P: Params;
  readonly report: DayReport;
  /** o's own orders, live and ended. */
  readonly intents: readonly Intent[];
  /** Raids o saw on its, its allies' or its partners' ground, forces or bases within RAID_DAYS. */
  readonly raids: readonly Raid[];
  /** Whether o has ever looked at region r: where it has not, every foreign force there reads as none. */
  looked(r: number): boolean;
  /** What o believes b has in region r: exact for itself, its allies and on its own ground; otherwise as last seen. */
  forces(b: number, r: number, k: TallyKind): number;
  /** o's own forces in region r, exactly. */
  own(r: number, k: TallyKind): number;
  /** Troops a calm day's lift of o's own fleets standing in region r lands across a crossing to `to`. */
  lift(r: number, to: number): number;
  /** The readiness of o's own forces in region r. */
  readiness(r: number): number;
  /** A nation's poll: the share of its people holding a belief, or -1 where it has no people on the map. */
  poll(b: number, belief: Belief): number;
  /** A nation's military budget, US$ a day, as published. */
  budget(b: number): number;
  /** A site's condition, and how far work on it had got, as o last saw them. */
  siteSeen(site: number): number;
  workSeen(site: number): number;
  /** o's side's share of the sky over r as it sees it, 0 to 1 (knowledge.ts skySeen), with `extra` more weight of its own over it. */
  sky(r: number, extra?: number): number;
  /** Why o cannot plan a strike on region r, or null. */
  strikeUnseen(r: number): string | null;
  /** The route o's forces would take that keeps off enemy ground, or null. */
  safePath(from: number, to: number, arm: Arm): number[] | null;
  /** The route o's forces would take, round enemy ground where the way round is not much longer, or null. */
  path(from: number, to: number, arm: Arm): number[] | null;
  /** o's land next to r whose troops face no other front: the reserves it can gather at r. */
  reserves(r: number): number[];
  /** What stands in the way of an aim, as o has seen it. */
  obstacles(aim: Aim): Obstacle[];
  /** The largest gathering of b's forces o has seen against its own land, an ally's or a partner's, by at least `rise`. */
  gathering(b: number, rise?: Rise): RivalSeen | null;
}

export function read(w: World, t: Tally, o: number, report: DayReport, intents: readonly Intent[], P: Params): Reading {
  const g = w.geo, s = w.state, O = g.owners.length;
  const forces = (b: number, r: number, k: TallyKind) => believed(w, t, o, r, b, k);
  const atWar = (b: number) => s.stance[o * O + b] === STANCE.war;
  const enemyThere = (r: number) => {
    for (let b = 0; b < O; b++) if (atWar(b) && forces(b, r, TALLY.troops) + forces(b, r, TALLY.sailors) >= 1) return true;
    return false;
  };
  const hostile = (r: number) => (s.holder[r] >= 0 && atWar(s.holder[r])) || enemyThere(r);
  const neighbours = (r: number) => {
    const out: number[] = [];
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]];
      out.push(l.a === r ? l.b : l.a);
    }
    return out;
  };
  let polls: Float64Array | null = null;
  return {
    w, o, P, report,
    intents: intents.filter((it) => it.owner === o),
    raids: raidsSeen(w, o, RAID_DAYS),
    looked: (r) => lastLook(w, o, r).how !== LOOK.none,
    forces,
    own: (r, k) => forcesAt(t, O, r, o, k),
    lift: (r, to) => liftPerDay(P, berthsAt(w.geo, w.state, t, o, r), P.seaDetour * distanceKm(w.geo, r, to), 1),
    readiness: (r) => t.readiness[r * O + o],
    poll: (b, belief) => (polls ??= nationalShares(g, s))[b * 3 + beliefIndex(belief)],
    budget: (b) => s.setting[b * SETTINGS + SETTING.militaryBudget],
    siteSeen: (site) => siteSeen(w, o, site),
    workSeen: (site) => workSeen(w, o, site),
    sky: (r, extra = 0) => skyShareSeen(skySeen(w, t, report, intents, o, r, extra)),
    strikeUnseen: (r) => strikeUnseen(w, o, r),
    safePath: (from, to, arm) => findSafePath(g, s, t, o, from, to, arm),
    path: (from, to, arm) => findPath(g, s, t, o, from, to, arm),
    reserves: (r) => neighbours(r).filter((v) => g.regions[v].kind === 'land' && s.holder[v] === o && forcesAt(t, O, v, o, TALLY.troops) >= 1 &&
      !enemyThere(v) && !neighbours(v).some((u) => u !== r && hostile(u))),
    obstacles: (aim) => obstacles(w, t, P, o, aim, report, intents),
    gathering: (b, rise) => gathering(w, t, o, b, rise),
  };
}
