// Why did this change? Follow each cell's recorded cause until it reaches an order, a sourced trend
// or something the asking nation cannot see. Every step is one plain sentence.

import { LAW_NAMES, LIMIT, unpackLimit, type Causes } from './reactions';
import type { DayReport } from './report';
import { navalDenial, worstZone } from './laws/sea';
import type { Params } from './rules';
import { EQUIP_KINDS, EQUIP_NAMES, FORCE_KINDS, FORCE_NAMES, KIND, KINDS, KIND_NAMES, beliefIndex, cell, equipBase, forceBase, seedOf, shareOf, siteBase, siteCell, type Belief, type World } from './world';
import { POLLS } from './beliefs';
import { SITE_KINDS, condition, gridShares, regionShare, worstIn } from './sites';
import type { Intent } from './orders';

export interface WhyStep {
  readonly text: string;
  readonly region?: number;
}

const MAX_STEPS = 5;

export function why(w: World, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], startCell: number): WhyStep[] {
  return follow(w, P, causes, report, intents, [], startCell);
}

/**
 * Why a region produced what it did today: the limit that bound its production, then the chain
 * from there. Output is a rate, not a stock, so it has no cell of its own to ask.
 */
export function whyOutput(w: World, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], r: number): WhyStep[] {
  const g = w.geo, cap = w.state.amount[cell(r, KIND.capacity)];
  const share = cap > 0 ? report.output[r] / cap : 0;
  const steps: WhyStep[] = [{ text: `${g.regions[r].name} produced ${Math.round(share * 100)}% of its capacity today.`, region: r }];
  const lim = unpackLimit(report.outputLimit[r]);
  const chain = lim.kind === LIMIT.capacity ? follow(w, P, causes, report, intents, steps, cell(r, KIND.capacity)) : (() => {
    const next = explain(w, P, report, intents, lim, steps);
    return next < 0 ? steps : follow(w, P, causes, report, intents, steps, next);
  })();
  // A damaged grid holds output back even where something else binds harder; say so.
  const grid = new Float64Array(g.regions.length), worst = new Int32Array(g.regions.length);
  gridShares(g, w.state, report.network, grid, worst);
  const net = report.network[r] >= 0 ? report.network[r] : r;
  if (grid[net] < 0.995 && worst[net] >= 0 && !(lim.kind === LIMIT.site && lim.index === worst[net])) {
    const site = g.sites[worst[net]];
    chain.push({ text: `Its grid has ${Math.round(grid[net] * 100)}% of its generating capacity, which costs ${Math.round(P.powerDependence * (1 - grid[net]) * 100)}% of output: ${site.name} is at ${Math.round(condition(g, w.state, site.id) * 100)}%.`, region: site.region });
  }
  return chain;
}

/**
 * Why a region's people believe what they do: the share, then the biggest pull on it today and the
 * chain from there. A belief is a share of people, so births and deaths, which move the number
 * holding it without changing the share, are not its cause.
 */
export function whyBelief(w: World, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], r: number, b: Belief): WhyStep[] {
  const g = w.geo, h = g.homeOwner[r], poll = POLLS[g.owners[h]?.iso ?? ''];
  const steps: WhyStep[] = [{ text: `${pct(shareOf(w.state, r, b))} of the people in ${g.regions[r].name} ${BELIEF_PHRASES[beliefIndex(b)]}.`, region: r }];
  if (b === KIND.loyalty) {
    steps.push({ text: `Who people feel they belong to changes over generations, not in a war's span; it moves only as people move (${poll ? `${poll.loyalty.label}: ${poll.loyalty.source}` : 'guess'}).` });
    return steps;
  }
  // Before the first day has run, nothing has pulled on it yet: it stands where the polls put it.
  const lim = unpackLimit(report.opinionLimit[r * 2 + (b === KIND.war ? 1 : 0)]);
  const next = explain(w, P, report, intents, lim.kind === LIMIT.none ? { kind: LIMIT.polls, index: cell(r, b) } : lim, steps);
  return next < 0 ? steps : follow(w, P, causes, report, intents, steps, next);
}

const BELIEF_PHRASES = ['back their government', 'back their nation\'s war, or would back one to defend it', 'see themselves as belonging to their nation'];

function follow(w: World, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], steps: WhyStep[], startCell: number): WhyStep[] {
  const g = w.geo, s = w.state;
  const R = g.regions.length;
  const name = (c: number) => describeCell(w, c);
  let c = startCell;
  const seen = new Set<number>();
  while (steps.length < MAX_STEPS && !seen.has(c)) {
    seen.add(c);
    const law = causes.law[c];
    if (law < 0) {
      steps.push({ text: `${name(c)} has not changed since the start (sourced snapshot).` });
      break;
    }
    const delta = causes.delta[c];
    const dir = delta >= 0 ? 'rose' : 'fell';
    const site = causes.site[c];
    const where = site < R ? g.regions[site].name : g.owners[site - R]?.name ?? '';
    const ago = s.day - 1 - causes.day[c];
    const when = ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`;
    steps.push({ text: `${capital(name(c))} ${dir} ${when}, mostly through ${LAW_NAMES[law]} in ${where}.`, region: site < R ? site : undefined });
    const next = explain(w, P, report, intents, unpackLimit(causes.limit[c]), steps);
    if (next < 0) break;
    c = next;
  }
  return steps;
}

/** One or two steps saying what a limit means, and the cell to ask next, or -1 at a root. */
function explain(w: World, P: Params, report: DayReport, intents: readonly Intent[], lim: { kind: number; index: number }, steps: WhyStep[]): number {
  const g = w.geo, s = w.state;
  const name = (c: number) => describeCell(w, c);
  let next = -1;
  switch (lim.kind) {
    case LIMIT.input:
      steps.push({ text: `It was held back because ${name(lim.index)} ran short.` });
      next = lim.index;
      break;
    case LIMIT.labour:
      steps.push({ text: `Fewer people are left in ${g.regions[lim.index].name} to work.`, region: lim.index });
      next = cell(lim.index, KIND.working);
      break;
    case LIMIT.exports: {
      const o = lim.index, lost = report.marketsLost[o];
      steps.push({ text: `${g.owners[o].name}'s exports are ${Math.round((1 - report.exportAccess[o]) * 100)}% cut.` });
      if (lost > 0.005) steps.push({ text: `Nations at war with it or no longer trading with it used to buy ${Math.round(lost * 100)}% of them (sourced, UN Comtrade 2023).` });
      const lane = g.lanes.find((l) => l.purpose === 'import' && s.holder[l.to] === lim.index && report.laneOpen[l.id] < 0.99);
      if (lane) next = laneStep(w, P, lane.id, steps);
      break;
    }
    case LIMIT.lane:
      next = laneStep(w, P, lim.index, steps);
      break;
    case LIMIT.protest:
      steps.push({ text: `Only ${pct(shareOf(s, lim.index, KIND.backing))} in ${g.regions[lim.index].name} back the government, so protests and strikes cost work.`, region: lim.index });
      next = explain(w, P, report, intents, unpackLimit(report.opinionLimit[lim.index * 2]), steps);
      break;
    case LIMIT.polls: {
      const r = Math.floor(lim.index / KINDS), b = (lim.index % KINDS) as Belief, h = g.homeOwner[r];
      const poll = POLLS[g.owners[h]?.iso ?? ''];
      const fact = poll ? (b === KIND.backing ? poll.backing : b === KIND.war ? poll.war : poll.loyalty) : null;
      steps.push({ text: `It drifts back toward ${pct(seedOf(g, h, b))}, where it stood at the start (${fact ? `${fact.label}: ${fact.source}` : 'guess'}).` });
      break;
    }
    case LIMIT.rally: {
      const o = lim.index, since = s.warStart[o];
      steps.push({ text: `${g.owners[o].name} went to war${since >= 0 ? ` ${s.day - since} days ago` : ''}, and people rallied behind it; rallies fade over months (Mueller 1970).` });
      break;
    }
    case LIMIT.casualties: {
      const o = lim.index;
      steps.push({ text: `${g.owners[o].name} has lost ${fmtCount(s.casualties[o])} people killed or wounded since its war began; support for a war falls with the log of its casualties (Mueller 1973).` });
      break;
    }
    case LIMIT.lost:
      steps.push({ text: `Enemies hold land where some of ${g.owners[lim.index].name}'s people live.` });
      break;
    case LIMIT.won:
      steps.push({ text: `${g.owners[lim.index].name} holds enemy land, and people take heart from winning.` });
      break;
    case LIMIT.struck:
      steps.push({ text: `${g.regions[lim.index].name} has been bombed or fought over, and bombing hardens people more often than it breaks them.`, region: lim.index });
      next = cell(lim.index, KIND.capacity);
      break;
    case LIMIT.opinion: {
      const r = Math.floor(lim.index / KINDS), inner = unpackLimit(report.opinionLimit[r * 2 + 1]);
      steps.push({ text: `Only ${pct(shareOf(s, r, KIND.war))} in ${g.regions[r].name} still back the war.`, region: r });
      if (inner.kind !== LIMIT.opinion) next = explain(w, P, report, intents, inner, steps);
      break;
    }
    case LIMIT.draft:
      steps.push({ text: `Fewer answer the call-up in ${g.owners[lim.index].name}: fewer than ${pct(P.draftLine)} back the war.` });
      break;
    case LIMIT.idle: {
      const r = lim.index, out = unpackLimit(report.outputLimit[r]);
      steps.push({ text: `Work in ${g.regions[r].name} has fallen off.`, region: r });
      if (out.kind !== LIMIT.idle && out.kind !== LIMIT.capacity) next = explain(w, P, report, intents, out, steps);
      break;
    }
    case LIMIT.hunger:
      steps.push({ text: `${g.regions[lim.index].name} is short of food.`, region: lim.index });
      next = cell(lim.index, KIND.food);
      break;
    case LIMIT.occupied:
      steps.push({ text: `${g.regions[lim.index].name} is held by a foreign power.`, region: lim.index });
      break;
    case LIMIT.war:
      steps.push({ text: `${g.owners[lim.index].name} is at war.` });
      break;
    case LIMIT.enemy:
      steps.push({ text: `Forces of ${g.owners[lim.index]?.name ?? 'an enemy'} are fighting here.` });
      break;
    case LIMIT.order: {
      const it = intents.find((i) => i.id === lim.index);
      const what = it && it.site >= 0 ? `an air strike on ${g.sites[it.site].name}` : it ? `forces to ${it.verb === 'give' ? 'be given away at' : it.verb} ${g.regions[it.path[it.path.length - 1]].name}` : '';
      steps.push({ text: it ? `${g.owners[it.owner].name} ordered ${what} on day ${it.issuedDay}.` : `An order moved forces here.` });
      break;
    }
    case LIMIT.site: {
      const site = g.sites[lim.index], left = condition(g, s, site.id);
      const holder = s.holder[site.region], home = g.homeOwner[site.region];
      steps.push({ text: holder !== home && home >= 0
        ? `${site.name} is in ${g.owners[holder]?.name ?? 'enemy'} hands.`
        : `${site.name} (${SITE_KINDS[site.kind].label.toLowerCase()}, ${g.regions[site.region].name}) is at ${Math.round(left * 100)}% after damage.`, region: site.region });
      if (holder === home) next = siteCell(g, site.id);
      break;
    }
    case LIMIT.crews:
      steps.push({ text: `${g.owners[lim.index].name} repairs it as fast as its crews can, about ${Math.round(P.repairPerDay * 1000) / 10}% a day (guess), and its treasury pays.` });
      break;
    case LIMIT.network: {
      const root = lim.index;
      const o = s.holder[root];
      const main = mainNetwork(w, report, o);
      if (main >= 0 && main !== root) steps.push({ text: `It is cut off from the rest of ${g.owners[o].name} and lives on its own stocks.` });
      else steps.push({ text: `Supplies spread across ${g.owners[o]?.name ?? 'the nation'} toward where they are scarcest.` });
      break;
    }
    case LIMIT.trend:
      steps.push({ text: `This follows ${g.owners[lim.index]?.name ?? 'the nation'}'s real trend (sourced).` });
      break;
    case LIMIT.budget:
      steps.push({ text: `${g.owners[lim.index].name} has raised its military budget above peacetime.` });
      break;
    case LIMIT.training:
      steps.push({ text: `${g.owners[lim.index].name} cannot train and equip forces any faster, whatever it spends.` });
      break;
    case LIMIT.reserves:
      steps.push({ text: `${g.owners[lim.index].name} is calling up its reservists as fast as they can report.` });
      break;
    case LIMIT.arms:
      steps.push({ text: `${g.owners[lim.index].name}'s arms works are making all the equipment they can.` });
      break;
    case LIMIT.army:
      steps.push({ text: `Forces of ${g.owners[lim.index].name} draw their food and fuel from here.` });
      break;
    case LIMIT.tax:
      steps.push({ text: `${g.owners[lim.index].name} taxes more than its people are used to.` });
      break;
    case LIMIT.debt:
      steps.push({ text: `${g.owners[lim.index].name} is in debt and pays interest on it. Past what lenders will take, it prints money and prices rise.` });
      break;
    case LIMIT.stock:
      steps.push({ text: `${g.owners[lim.index].name} is buying abroad to cover what it does not make and to keep its stocks full.` });
      break;
  }
  return next;
}

function laneStep(w: World, P: Params, laneId: number, steps: WhyStep[]): number {
  const g = w.geo, s = w.state, O = g.owners.length;
  const lane = g.lanes[laneId];
  const port = worstIn(g, s, lane.to, 'port');
  if (port >= 0 && regionShare(g, s, lane.to, 'port') < 0.99) {
    steps.push({ text: `The port at ${g.regions[lane.to].name} is damaged: ${g.sites[port].name} is at ${Math.round(condition(g, s, port) * 100)}%.`, region: lane.to });
    return siteCell(g, port);
  }
  const z = worstZone(g, s, laneId, navalDenial(g, s, P));
  if (z < 0) {
    steps.push({ text: `The sea lane to ${g.regions[lane.to].name} is partly closed.`, region: lane.to });
    return -1;
  }
  const navies: string[] = [];
  for (let o = 0; o < O; o++) {
    const base = forceBase(g) + (z * O + o) * FORCE_KINDS;
    if (s.amount[base + 1] > 0 && s.stance[o * O + s.holder[lane.to]] === 1) navies.push(g.owners[o].name);
  }
  steps.push({ text: `Shipping to ${g.regions[lane.to].name} is denied in ${g.regions[z].name}${navies.length ? ` by the navy of ${navies.join(' and ')}` : ''}.`, region: z });
  return -1;
}

/** The supply network holding the nation's most people. */
function mainNetwork(w: World, report: DayReport, owner: number): number {
  const best = new Map<number, number>();
  for (let r = 0; r < w.geo.regions.length; r++) {
    if (w.state.holder[r] !== owner || report.network[r] < 0) continue;
    best.set(report.network[r], (best.get(report.network[r]) ?? 0) + w.geo.regions[r].people0);
  }
  let root = -1, most = -1;
  for (const [k, v] of best) if (v > most) { most = v; root = k; }
  return root;
}

export function describeCell(w: World, c: number): string {
  const g = w.geo;
  const fb = forceBase(g), eb = equipBase(g), sb = siteBase(g);
  if (c >= sb) {
    const site = g.sites[c - sb];
    return `the condition of ${site.name}`;
  }
  if (c >= eb) {
    const k = c - eb;
    const e = k % EQUIP_KINDS, ro = Math.floor(k / EQUIP_KINDS);
    const r = Math.floor(ro / g.owners.length), o = ro % g.owners.length;
    return `${g.owners[o].name}'s ${EQUIP_NAMES[e]} in ${g.regions[r].name}`;
  }
  if (c >= fb) {
    const k = c - fb;
    const f = k % FORCE_KINDS, ro = Math.floor(k / FORCE_KINDS);
    const r = Math.floor(ro / g.owners.length), o = ro % g.owners.length;
    return `${g.owners[o].name}'s ${FORCE_NAMES[f]} in ${g.regions[r].name}`;
  }
  const holder = Math.floor(c / KINDS), kind = c % KINDS;
  const where = holder < g.regions.length ? g.regions[holder].name : `${g.owners[holder - g.regions.length].name}'s treasury`;
  return `${KIND_NAMES[kind]} in ${where}`;
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmtCount = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)} million` : x >= 1e3 ? `${Math.round(x / 1e3)} thousand` : `${Math.round(x)}`);
