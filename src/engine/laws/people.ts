import { type Params } from '../rules';
import { COHORTS, FORCE, KIND, cell, forceCell, seatHolder, shareOf, siteCell, type Geography, type State } from '../world';
import { SITE_KINDS, condition } from '../sites';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { atWar, forceTotal, isOccupied, people } from './shared';
import { carryBeliefs, nationalShares } from '../beliefs';

/**
 * People's simple responses, and the nation's own repair. Under an enemy they are at war with,
 * people loyal to their home nation who back its war take up arms for it. Where a region is fought over or starving,
 * people flee to the calmest neighbouring region held by the same holder or by their own nation,
 * until only those who would never leave remain. Where the nation still rules, lost output
 * capacity is rebuilt toward its trend; the treasury pays the public share, as much as it
 * takes in taxes, and private owners the rest.
 */
export function peopleLaws(g: Geography, s: State, P: Params, prev: DayReport, rx: Reactions) {
  const O = g.owners.length;
  const fought = new Uint8Array(g.regions.length);
  for (const b of prev.battles) fought[b.region] = 1;
  const grown = g.outputTrend.map((t) => Math.exp(t * s.day));
  for (let r = 0; r < g.regions.length; r++) {
    const reg = g.regions[r], o = s.holder[r], home = g.homeOwner[r];
    if (reg.kind !== 'land' || o < 0) continue;
    const pp = people(s, r);
    if (pp <= 0) continue;

    if (isOccupied(g, s, r) && home >= 0 && atWar(s, O, home, o)) {
      const fighters = forceCell(g, r, home, FORCE.troops);
      const willing = shareOf(s, r, KIND.loyalty) * shareOf(s, r, KIND.war);
      if (s.amount[fighters] < P.uprisingCap * pp && willing > 0) {
        rx.begin(LAW.uprising, r, P.uprising * pp * willing, packLimit(LIMIT.occupied, r));
        rx.term(fighters, 1);
        rx.term(cell(r, KIND.working), -1);
        carryBeliefs(rx, s, r, 1);
      }
    }

    if ((fought[r] || prev.foodMet[r] < P.fleeFoodMet) && pp > P.stayShare * reg.people0) {
      let to = -1, best = -Infinity;
      for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
        const l = g.links[g.adjLink[k]];
        const v = l.a === r ? l.b : l.a;
        if ((s.holder[v] !== o && s.holder[v] !== home) || fought[v] || g.regions[v].kind !== 'land') continue;
        // People under an enemy go to their own side when they can.
        const calm = prev.foodMet[v] + shareOf(s, v, KIND.backing) + (o !== home && s.holder[v] === home ? 10 : 0);
        if (calm > best) { best = calm; to = v; }
      }
      if (to >= 0) {
        rx.begin(LAW.flight, r, P.flight * pp, fought[r] ? packLimit(LIMIT.enemy, enemyOf(g, s, r, o)) : packLimit(LIMIT.hunger, r));
        // Whole families leave: each age group in its share of those who go.
        for (const k of COHORTS) {
          const share = s.amount[cell(r, k)] / pp;
          rx.term(cell(r, k), -share);
          rx.term(cell(to, k), share);
        }
        carryBeliefs(rx, s, r, 1, to);
      }
    }

    const nation = g.owners[o].depth === 'deep' ? o : -1;
    if (nation >= 0 && !isOccupied(g, s, r)) {
      const trend = reg.output0 * grown[nation];
      const gap = trend - s.amount[cell(r, KIND.capacity)];
      if (gap > P.rebuildMinGap * trend) {
        rx.begin(LAW.rebuild, r, P.rebuildPerDay * gap, packLimit(LIMIT.trend, nation));
        rx.term(cell(r, KIND.capacity), 1);
        rx.term(cell(seatHolder(g, nation), KIND.money), -365 * P.rebuildCostYears * g.revenueShare[nation]);
      }
    }
  }
}

/**
 * A nation repairs its damaged sites on its own ground at a fixed pace, however much it spends, and
 * the treasury pays the whole cost: in war the state rebuilds its ports, grid, refineries and bases.
 * Crews do not work on a site struck the day before.
 */
export function repairLaws(g: Geography, s: State, P: Params, prev: DayReport, rx: Reactions) {
  const struck = new Set(prev.strikes.map((x) => x.site));
  for (const site of g.sites) {
    const o = s.holder[site.region], gap = 1 - condition(g, s, site.id);
    if (gap <= 0 || o < 0 || o !== g.homeOwner[site.region] || g.owners[o].depth !== 'deep' || struck.has(site.id)) continue;
    rx.begin(LAW.repair, site.region, Math.min(gap, P.repairPerDay), packLimit(LIMIT.crews, o));
    rx.term(siteCell(g, site.id), 1);
    rx.term(cell(seatHolder(g, o), KIND.money), -SITE_KINDS[site.kind].repairUsd.value * site.size);
  }
}

/** An enemy of the holder with forces in the region, the cause of the fighting there. */
function enemyOf(g: Geography, s: State, r: number, holder: number): number {
  const O = g.owners.length;
  for (let b = 0; b < O; b++) if (atWar(s, O, holder, b) && forceTotal(g, s, r, b) > 0) return b;
  return holder;
}

/**
 * Soldiers desert a war their nation has turned against: below desertLine backing for it, a share of
 * every troop group goes home each day, more the fewer back the war. They return to civilian life
 * in the capital, or the nation's most populous home region it still holds, sharing its beliefs
 * but not its backing for the war.
 */
export function desertionLaws(g: Geography, s: State, P: Params, rx: Reactions) {
  const shares = nationalShares(g, s), O = g.owners.length;
  for (let o = 0; o < O; o++) {
    const war = shares[o * 3 + 1];
    if (war < 0 || war >= P.desertLine) continue;
    const home = homeFor(g, s, o);
    if (home < 0 || people(s, home) <= 0) continue;
    const backing = shareOf(s, home, KIND.backing), loyal = shareOf(s, home, KIND.loyalty);
    for (let r = 0; r < g.regions.length; r++) {
      const troops = s.amount[forceCell(g, r, o, FORCE.troops)];
      if (troops < 1) continue;
      rx.begin(LAW.desertion, r, (P.desertPerDay * troops * (P.desertLine - war)) / P.desertLine, packLimit(LIMIT.opinion, cell(home, KIND.war)));
      rx.term(forceCell(g, r, o, FORCE.troops), -1);
      rx.term(cell(home, KIND.working), 1);
      rx.term(cell(home, KIND.backing), backing);
      rx.term(cell(home, KIND.loyalty), loyal);
    }
  }
}

/** Where a nation's deserters go: its capital while it holds it, else its most populous home region it holds, or -1. */
function homeFor(g: Geography, s: State, o: number): number {
  const cap = g.capital[o];
  if (cap >= 0 && s.holder[cap] === o) return cap;
  let best = -1;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.homeOwner[r] !== o || s.holder[r] !== o || g.regions[r].kind !== 'land') continue;
    if (best < 0 || people(s, r) > people(s, best)) best = r;
  }
  return best;
}
