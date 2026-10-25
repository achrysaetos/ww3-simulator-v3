// What a nation builds by itself where no player steps in, under the same rules and orders as the
// player. A nation starts at most one building a review, never two of a kind at once, and only while
// its debt is well within what lenders bear. It rebuilds power plants and refineries it has lost,
// adds an LNG terminal when its gas runs short, and at full war on a war budget it builds arms works.
// Every threshold here is a guess.

import { buildRefusal, type Order } from './orders';
import type { Params } from './rules';
import type { DayReport } from './report';
import { condition, restOf, siteSize, slotOf, standing } from './sites';
import { BUILD, BUILDS, COMMIT, GOOD, GOODS, SETTING, SETTINGS, commitment, debtYears, type BuildKind, type SiteKind, type World } from './world';

/** Share of its power plants or refineries a nation can lose before it builds anew. */
const LOST_SHARE = 0.1;
/** Share of its usual gas imports that must land for a nation not to build a terminal. */
const GAS_LANDED = 0.8;

export function plan(w: World, o: number, report: DayReport, P: Params): Order[] {
  const g = w.geo, s = w.state;
  if (g.owners[o].depth !== 'deep' || debtYears(g, s, o) > P.debtTolerance / 2) return [];
  const under = new Uint8Array(BUILDS);
  for (let i = 0; i < s.building.length; i++) if (s.building[i] === o) under[i % BUILDS] = 1;
  const busy = (what: BuildKind) => under[BUILD[what]] === 1;
  const order = (at: number, what: BuildKind): Order[] => (at >= 0 && !buildRefusal(g, s, o, at, what) ? [{ owner: o, origin: 'habit', act: { verb: 'build', at, what } }] : []);
  for (const kind of ['power', 'refinery'] as const) {
    const at = busy(kind) ? -1 : rebuild(w, o, kind);
    if (at >= 0) return order(at, kind);
  }
  const gas = o * GOODS + GOOD.gas;
  if (!busy('terminal') && s.day > 0 && g.goods.lane0[gas] > 0 && report.imports[gas] < GAS_LANDED * g.goods.net0[gas]) {
    const at = mostLost(w, o, 'terminal', (r) => slotOf(g, r, 'terminal') >= 0 && !buildRefusal(g, s, o, r, 'terminal'));
    if (at >= 0) return order(at, 'terminal');
  }
  const base = (g.owners[o].facts.militaryUsd?.value ?? 0) / 365;
  if (!busy('arms') && commitment(s, g.owners.length, o) === COMMIT.full && s.setting[o * SETTINGS + SETTING.militaryBudget] > base * 1.01) {
    let at = -1;
    for (const r of g.regions) if (r.kind === 'land' && s.holder[r.id] === o && g.homeOwner[r.id] === o && (at < 0 || r.output0 > g.regions[at].output0)) at = r.id;
    return order(at, 'arms');
  }
  return [];
}

/** The held region that lost the most of a kind, when the nation has lost enough of it to build; -1 otherwise. */
function rebuild(w: World, o: number, kind: 'power' | 'refinery'): number {
  const g = w.geo, s = w.state;
  let whole = 0, have = 0;
  for (const id of standing(g, s, kind)) {
    const site = g.sites[id];
    if (s.holder[site.region] !== o) continue;
    whole += site.size;
    have += siteSize(g, s, site) * condition(g, s, site.id);
  }
  for (const r of g.regions) if (s.holder[r.id] === o) { whole += restOf(g, r.id, kind); have += restOf(g, r.id, kind); }
  if (!(whole > 0) || have > (1 - LOST_SHARE) * whole) return -1;
  return mostLost(w, o, kind, (r) => !buildRefusal(g, s, o, r, kind));
}

/** Among held regions that pass `can`, the one whose sites of a kind lost the most size; ties and no losses go to the first. */
function mostLost(w: World, o: number, kind: SiteKind, can: (r: number) => boolean): number {
  const g = w.geo, s = w.state;
  const lost = new Map<number, number>();
  for (const id of standing(g, s, kind)) {
    const site = g.sites[id];
    if (s.holder[site.region] !== o) continue;
    lost.set(site.region, (lost.get(site.region) ?? 0) + siteSize(g, s, site) * (1 - condition(g, s, site.id)));
  }
  let best = -1, most = -1;
  for (const r of g.regions) {
    if (r.kind !== 'land' || s.holder[r.id] !== o || !can(r.id)) continue;
    const l = lost.get(r.id) ?? 0;
    if (l > most) { best = r.id; most = l; }
  }
  return best;
}
