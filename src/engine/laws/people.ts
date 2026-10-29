import { type Params } from '../rules';
import { COHORTS, FORCE, FORM, KIND, MAX_FORMATIONS, cell, formCell, seatHolder, shareOf, siteCell, type Geography, type State } from '../world';
import { SITE_KINDS, condition, siteSize, standing } from '../sites';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { atWar, people, unrestIn } from './shared';
import { DEAD, forceTotal, lossTerms, peopleOf, type Tally } from '../formations';
import { carryBeliefs } from '../beliefs';

/**
 * People's simple responses. Under an enemy at war with their own nation, those who resist bleed a
 * garrison too small to hold them down (unrestIn). Where a region is fought over or struck, people flee to the calmest
 * neighbouring region held by the same holder or by their own nation; where it is starving, to the
 * calmest that is better fed. They go until only those who would never leave remain.
 */
export function peopleLaws(g: Geography, s: State, t: Tally, P: Params, prev: DayReport, rx: Reactions) {
  // Where a battle was fought or a strike hit the place itself yesterday, and who struck. A strike on one named site sends nobody away.
  const fought = new Uint8Array(g.regions.length), struckBy = new Int16Array(g.regions.length).fill(-1);
  for (const b of prev.battles) fought[b.region] = 1;
  for (const x of prev.strikes) if (x.hit && x.site < 0 && g.regions[x.to].kind === 'land' && s.holder[x.to] >= 0 && atWar(s, g.owners.length, x.owner, s.holder[x.to])) { fought[x.to] = 1; struckBy[x.to] = x.owner; }
  for (let r = 0; r < g.regions.length; r++) {
    const reg = g.regions[r], o = s.holder[r], home = g.homeOwner[r];
    if (reg.kind !== 'land' || o < 0) continue;
    const pp = people(s, r);
    if (pp <= 0) continue;

    // Nobody stands to fight it, so it makes no battle.
    const unrest = unrestIn(g, s, P, r);
    if (unrest && unrest.short > 0 && unrest.garrison >= DEAD) {
      rx.begin(LAW.resistance, r, P.resistLoss * unrest.short * unrest.garrison, packLimit(LIMIT.occupied, r));
      lossTerms(g, s, unrest.forms, 1 / unrest.garrison, false, rx);
    }

    // People flee a fight or hunger until only those who would never leave remain; an evacuation
    // ordered by their holder moves them faster and leaves fewer behind.
    const flees = (fought[r] || prev.foodMet[r] < P.fleeFoodMet) && pp > P.stayShare * reg.people0;
    const ordered = s.evacuating[r] === o && pp > P.evacStay * reg.people0;
    if (flees || ordered) {
      let to = -1, best = -Infinity;
      for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
        const l = g.links[g.adjLink[k]];
        const v = l.a === r ? l.b : l.a;
        if ((s.holder[v] !== o && s.holder[v] !== home) || fought[v] || g.regions[v].kind !== 'land') continue;
        // The hungry go only where there is more to eat; under one ration there is nowhere better.
        if (!fought[r] && !ordered && prev.foodMet[v] < prev.foodMet[r] + P.fleeFoodGap) continue;
        // People under an enemy go to their own side when they can.
        const calm = prev.foodMet[v] + shareOf(s, v, KIND.backing) + (o !== home && s.holder[v] === home ? 10 : 0);
        if (calm > best) { best = calm; to = v; }
      }
      if (to >= 0) {
        const why = ordered ? packLimit(LIMIT.evacuated, r) : fought[r] ? packLimit(LIMIT.enemy, struckBy[r] >= 0 ? struckBy[r] : enemyOf(g, s, t, r, o)) : packLimit(LIMIT.hunger, r);
        rx.begin(LAW.flight, r, Math.max(flees ? P.flight : 0, ordered ? P.evacShare : 0) * pp, why);
        // Whole families leave: each age group in its share of those who go.
        for (const k of COHORTS) {
          const share = s.amount[cell(r, k)] / pp;
          rx.term(cell(r, k), -share);
          rx.term(cell(to, k), share);
        }
        carryBeliefs(rx, s, r, 1, to);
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
  for (const id of standing(g, s, 'all')) {
    const site = g.sites[id], o = s.holder[site.region], gap = 1 - condition(g, s, id);
    if (gap <= 0 || o < 0 || o !== g.homeOwner[site.region] || !g.books[o] || struck.has(site.id)) continue;
    rx.begin(LAW.repair, site.region, Math.min(gap, P.repairPerDay), packLimit(LIMIT.crews, o));
    rx.term(siteCell(g, site.id), 1);
    rx.term(cell(seatHolder(g, o), KIND.money), -SITE_KINDS[site.kind].repairUsd.value * siteSize(g, s, site));
  }
}

/** An enemy of the holder with forces in the region, the cause of the fighting there. */
function enemyOf(g: Geography, s: State, t: Tally, r: number, holder: number): number {
  const O = g.owners.length;
  for (let b = 0; b < O; b++) if (atWar(s, O, holder, b) && forceTotal(t, O, r, b) > 0) return b;
  return holder;
}

/**
 * Soldiers desert a war their nation has turned against: below desertLine backing for it, a share of
 * every army formation goes home each day, more the fewer back the war. They return to civilian life
 * in the capital, or the nation's most populous home region it still holds, sharing its beliefs
 * but not its backing for the war.
 */
export function desertionLaws(g: Geography, s: State, P: Params, report: DayReport, rx: Reactions) {
  const shares = report.shares, O = g.owners.length;
  for (let o = 0; o < O; o++) {
    const war = shares[o * 3 + 1];
    if (war < 0 || war >= P.desertLine) continue;
    const home = homeFor(g, s, o);
    if (home < 0 || people(s, home) <= 0) continue;
    const backing = shareOf(s, home, KIND.backing), loyal = shareOf(s, home, KIND.loyalty);
    const f = s.forms;
    for (let i = 0; i < MAX_FORMATIONS; i++) {
      if (!f.alive[i] || f.owner[i] !== o || f.arm[i] !== FORCE.troops) continue;
      const troops = peopleOf(g, s, i);
      if (troops < 1) continue;
      rx.begin(LAW.desertion, f.region[i], (P.desertPerDay * troops * (P.desertLine - war)) / P.desertLine, packLimit(LIMIT.opinion, cell(home, KIND.war)));
      rx.term(formCell(g, i, FORM.people), -1);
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
