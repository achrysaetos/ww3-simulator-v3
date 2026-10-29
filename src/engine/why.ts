// Why did this change? Follow each cell's recorded cause until it reaches an order, a sourced trend
// or something the asking nation cannot see. Every step is one plain sentence.

import { LAW_NAMES, LIMIT, unpackLimit, type Causes } from './reactions';
import type { DayReport } from './report';
import { navalDenial, worstZone } from './laws/sea';
import { TALLY, forcesAt, formationName, type Tally } from './formations';
import type { Params } from './rules';
import {
  BUILDS, BUILD_KINDS, FOOTING, FORM, FORM_KINDS, FORM_NAMES, FORCE_NAMES, GOOD, GOODS, KIND, KINDS, KIND_NAMES, SETTING, SETTINGS, STANCE, beliefIndex, buildBase, cell, formBase, goodKind, shareOf,
  siteBase, siteCell, type Belief, type World,
} from './world';
import { BUILD_DEFS, aBuild, buildWord } from './build';
import { POLLS, POLL_MOE, drift, seedOf } from './beliefs';
import { ENERGY, GOOD_DEFS } from './goods';
import { STATECRAFT, banAt, exportLoss, importCut } from './statecraft';
import { DONE, condition, gridShares, powerLoss, regionShare, siteWord, worstIn } from './sites';
import { WEATHER_TEXT, seaStateIn } from './season';
import type { Intent } from './orders';
import { unrestIn } from './laws/shared';

export interface WhyStep {
  readonly text: string;
  readonly region?: number;
}

const MAX_STEPS = 5;

export function why(w: World, t: Tally, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], startCell: number): WhyStep[] {
  return follow(w, t, P, causes, report, intents, [], startCell);
}

/**
 * Why a region produced what it did today: the limit that bound its production, then the chain
 * from there. Output is a rate, not a stock, so it has no cell of its own to ask.
 */
export function whyOutput(w: World, t: Tally, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], r: number): WhyStep[] {
  const g = w.geo, cap = w.state.amount[cell(r, KIND.capacity)];
  const share = cap > 0 ? report.output[r] / cap : 0;
  const steps: WhyStep[] = [{ text: `${g.regions[r].name} produced ${Math.round(share * 100)}% of its capacity today.`, region: r }];
  const lim = unpackLimit(report.outputLimit[r]);
  const chain = lim.kind === LIMIT.capacity ? follow(w, t, P, causes, report, intents, steps, cell(r, KIND.capacity)) : (() => {
    const next = explain(w, t, P, report, intents, lim, steps);
    return next < 0 ? steps : follow(w, t, P, causes, report, intents, steps, next);
  })();
  // Works finished here are part of its capacity; name them, so a new factory is seen in the chain.
  const s = w.state;
  for (let b = 0; b < BUILDS; b++) {
    const n = s.works[r * BUILDS + b], kind = BUILD_KINDS[b];
    if (!(n > 0) || (kind !== 'factory' && kind !== 'arms')) continue;
    const adds = kind === 'factory' ? `$${((n * BUILD_DEFS.factory.costUsd.value) / P.rebuildCostYears / 1e9).toFixed(2)}bn of output a year, ${(((n * BUILD_DEFS.factory.costUsd.value) / P.rebuildCostYears / 365 / Math.max(1, cap)) * 100).toFixed(1)}% of its capacity` : `$${((n * BUILD_DEFS.arms.size * 365) / 1e9).toFixed(2)}bn of equipment a year`;
    chain.push({ text: `${n > 1 ? `${n} new ${buildWord(kind)}s` : `The new ${buildWord(kind)}`} opened here ${n > 1 ? 'add' : 'adds'} ${adds} (its cost over the capital-output ratio).`, region: r });
  }
  // A damaged grid holds output back even where something else binds harder; say so.
  const grid = new Float64Array(g.regions.length), worst = new Int32Array(g.regions.length);
  gridShares(g, w.state, report.network, report.burnMet, grid, worst);
  const net = report.network[r] >= 0 ? report.network[r] : r;
  const gw = unpackLimit(report.gridWhy[r]);
  if (grid[net] < 0.995 && worst[net] >= 0 && report.gridWhy[r] !== report.outputLimit[r]) {
    const loss = `Its grid has ${Math.round(grid[net] * 100)}% of its generating capacity, which costs ${Math.round(powerLoss(P, grid[net]) * 100)}% of output`;
    if (gw.kind === LIMIT.input) {
      const fr = Math.floor(gw.index / KINDS), k = (gw.index % KINDS) - KIND.food;
      chain.push({ text: `${loss}: its ${KIND_NAMES[goodKind(k)]}-fired plants got ${Math.round(report.burnMet[fr * GOODS + k] * 100)}% of the ${KIND_NAMES[goodKind(k)]} they burn.`, region: fr });
      goodsCause(w, t, P, report, fr, k, chain);
    } else {
      const site = g.sites[worst[net]];
      chain.push({ text: `${loss}: ${site.name} is at ${Math.round(condition(g, w.state, site.id) * 100)}%.`, region: site.region });
    }
  }
  return chain;
}

/**
 * Why a region's people believe what they do: the share, then the biggest pull on it today and the
 * chain from there. A belief is a share of people, so births and deaths, which move the number
 * holding it without changing the share, are not its cause.
 */
export function whyBelief(w: World, t: Tally, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], r: number, b: Belief): WhyStep[] {
  const g = w.geo, h = g.homeOwner[r], poll = POLLS[g.owners[h]?.iso ?? ''];
  const steps: WhyStep[] = [{ text: `${pct(shareOf(w.state, r, b))} of the people in ${g.regions[r].name} ${BELIEF_PHRASES[beliefIndex(b)]}.`, region: r }];
  if (b === KIND.loyalty) {
    steps.push({ text: `Who people feel they belong to changes over generations, not in a war's span; it moves only as people move (${poll ? `${poll.loyalty.label}: ${poll.loyalty.source}` : 'guess'}).` });
    return steps;
  }
  // Before the first day has run, nothing has pulled on it yet: it stands where the polls put it.
  const lim = unpackLimit(report.opinionLimit[r * 2 + (b === KIND.war ? 1 : 0)]);
  const next = explain(w, t, P, report, intents, lim.kind === LIMIT.none ? { kind: LIMIT.polls, index: cell(r, b) } : lim, steps);
  return next < 0 ? steps : follow(w, t, P, causes, report, intents, steps, next);
}

const BELIEF_PHRASES = ['back their government', 'back their nation\'s war, or would back one to defend it', 'see themselves as belonging to their nation'];

function follow(w: World, t: Tally, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], steps: WhyStep[], startCell: number): WhyStep[] {
  const g = w.geo, s = w.state;
  const R = g.regions.length;
  const name = (c: number) => describeCell(w, c);
  let c = startCell;
  const seen = new Set<number>();
  while (steps.length < MAX_STEPS && !seen.has(c)) {
    seen.add(c);
    const law = causes.law[c], slot = c >= formBase(g) ? Math.floor((c - formBase(g)) / FORM_KINDS) : -1;
    if (slot >= 0 && s.forms.born[slot] > 0 && causes.day[c] < s.forms.born[slot]) {
      steps.push({ text: `${capital(name(c))} has not changed since the formation was raised ${s.day - s.forms.born[slot]} days ago.` });
      break;
    }
    if (law < 0) {
      steps.push({ text: `${capital(name(c))} has not changed since the start (sourced snapshot).` });
      break;
    }
    const delta = causes.delta[c];
    const dir = delta >= 0 ? 'rose' : 'fell';
    const site = causes.site[c];
    const where = site < R ? g.regions[site].name : g.owners[site - R]?.name ?? '';
    const ago = s.day - 1 - causes.day[c];
    const when = ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`;
    steps.push({ text: `${capital(name(c))} ${dir} ${when}, mostly through ${LAW_NAMES[law]} in ${where}.`, region: site < R ? site : undefined });
    const next = explain(w, t, P, report, intents, unpackLimit(causes.limit[c]), steps);
    if (next < 0) break;
    c = next;
  }
  return steps;
}

/** One or two steps saying what a limit means, and the cell to ask next, or -1 at a root. */
function explain(w: World, t: Tally, P: Params, report: DayReport, intents: readonly Intent[], lim: { kind: number; index: number }, steps: WhyStep[]): number {
  const g = w.geo, s = w.state;
  const name = (c: number) => describeCell(w, c);
  let next = -1;
  switch (lim.kind) {
    case LIMIT.input: {
      steps.push({ text: `It was held back because ${name(lim.index)} ran short.` });
      const r = Math.floor(lim.index / KINDS), k = (lim.index % KINDS) - KIND.food;
      next = r < g.regions.length && k >= 0 && k < GOODS ? goodsCause(w, t, P, report, r, k, steps) : lim.index;
      break;
    }
    case LIMIT.price: {
      const r = Math.floor(lim.index / GOODS), k = lim.index % GOODS;
      const rise = report.price[lim.index] / g.goods.price0[k] - 1;
      steps.push({ text: `${GOOD_DEFS[k].name} costs ${Math.round(rise * 100)}% more in ${g.regions[r].name} than in 2024.`, region: r });
      next = goodsCause(w, t, P, report, r, k, steps);
      break;
    }
    case LIMIT.world:
      steps.push({ text: `The rest of the world cannot ship ${KIND_NAMES[goodKind(lim.index)]} any faster: it can add only about ${Math.round(GOOD_DEFS[lim.index].spare.value * 100)}% to what it makes, and it makes ${Math.round((1 - GOOD_DEFS[lim.index].boxShare.value) * 100)}% of the world's (guesses).` });
      break;
    case LIMIT.labour:
      steps.push({ text: `Fewer people are left in ${g.regions[lim.index].name} to work.`, region: lim.index });
      next = cell(lim.index, KIND.working);
      break;
    case LIMIT.exports: {
      const o = lim.index, lost = report.marketsLost[o];
      steps.push({ text: `${g.owners[o].name}'s exports are ${Math.round((1 - report.exportAccess[o]) * 100)}% cut.` });
      const banned = exportLoss(g, s, o);
      if (lost - banned > 0.005) steps.push({ text: `Nations at war with it or no longer trading with it used to buy ${Math.round((lost - banned) * 100)}% of them (sourced, UN Comtrade 2023).` });
      if (banned > 0.001) steps.push({ text: `Goods it withholds from other nations, and boycotts of its own, take ${(banned * 100).toFixed(1)}% of them (guess; a boycott stops ${Math.round(STATECRAFT.boycottShare.value * 100)}% of what the boycotting nation bought).` });
      const lane = g.lanes.find((l) => l.purpose === 'import' && s.holder[l.to] === lim.index && report.laneOpen[l.id] < 0.99);
      if (lane) next = laneStep(w, t, P, report, lane.id, steps);
      break;
    }
    case LIMIT.lane:
      next = laneStep(w, t, P, report, lim.index, steps);
      break;
    case LIMIT.quarantine:
      quarantineStep(w, t, P, report, lim.index, steps);
      break;
    case LIMIT.protest:
      if (unrestIn(g, s, P, lim.index)) {
        steps.push(unrestStep(w, P, lim.index));
        break;
      }
      steps.push({ text: `Only ${pct(shareOf(s, lim.index, KIND.backing))} in ${g.regions[lim.index].name} back the government, so protests and strikes cost work.`, region: lim.index });
      next = explain(w, t, P, report, intents, unpackLimit(report.opinionLimit[lim.index * 2]), steps);
      break;
    case LIMIT.polls: {
      const r = Math.floor(lim.index / KINDS), b = (lim.index % KINDS) as Belief, h = g.homeOwner[r];
      const poll = POLLS[g.owners[h]?.iso ?? ''];
      const fact = poll ? (b === KIND.backing ? poll.backing : b === KIND.war ? poll.war : poll.loyalty) : null;
      const start = seedOf(g, s, h, b), off = drift(s, P, h, b);
      steps.push({ text: `It drifts toward ${pct(start + off)}: it stood at ${pct(start)} at the start (${fact ? `${fact.label}: ${fact.source}` : 'guess'}, within its ${pct(POLL_MOE.value)} margin of error)${Math.abs(off) < 0.005 ? '' : `, and the national mood has since moved ${off < 0 ? "down" : "up"} ${Math.round(Math.abs(off) * 100) === 1 ? "1 point" : `${Math.round(Math.abs(off) * 100)} points`} for reasons this world does not model (guess)`}.` });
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
    case LIMIT.threat: {
      const o = lim.index, O = g.owners.length, a = g.owners.findIndex((_, x) => s.footing[o * O + x] === FOOTING.threat);
      steps.push({ text: `${g.owners[o].name} threatens ${a >= 0 ? g.owners[a].name : 'its enemies'} with nuclear weapons (${Math.round(g.warheads[o])} warheads, sourced), and fewer people back a war that could end in one (guess).` });
      break;
    }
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
      if (inner.kind !== LIMIT.opinion) next = explain(w, t, P, report, intents, inner, steps);
      break;
    }
    case LIMIT.draft:
      steps.push({ text: `Fewer answer the call-up in ${g.owners[lim.index].name}: fewer than ${pct(P.draftLine)} back the war.` });
      break;
    case LIMIT.idle: {
      const r = lim.index, out = unpackLimit(report.outputLimit[r]);
      steps.push({ text: `Work in ${g.regions[r].name} has fallen off.`, region: r });
      if (out.kind !== LIMIT.idle && out.kind !== LIMIT.capacity) next = explain(w, t, P, report, intents, out, steps);
      break;
    }
    case LIMIT.evacuated:
      steps.push({ text: `${g.owners[s.holder[lim.index]]?.name ?? 'Its holder'} ordered the people of ${g.regions[lim.index].name} out.`, region: lim.index });
      break;
    case LIMIT.hunger:
      steps.push({ text: `${g.regions[lim.index].name} is short of food.`, region: lim.index });
      next = cell(lim.index, KIND.food);
      break;
    case LIMIT.occupied:
      steps.push(unrestIn(g, s, P, lim.index) ? unrestStep(w, P, lim.index) : { text: `${g.regions[lim.index].name} is held by a foreign power.`, region: lim.index });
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
    case LIMIT.weather: {
      const it = intents.find((i) => i.id === lim.index);
      const zone = it?.path.find((r) => g.regions[r].kind === 'sea');
      if (it && zone !== undefined) {
        const st = seaStateIn(g, zone, s.day - 1);
        steps.push({ text: `In ${st.sea}, ${WEATHER_TEXT[st.weather]} held the crossing to ${Math.round(st.share * 100)}% of a calm day's lift and landings, so the troops crossed in smaller waves (guess).`, region: zone });
      }
      return explain(w, t, P, report, intents, { kind: LIMIT.order, index: lim.index }, steps);
    }
    case LIMIT.site: {
      const site = g.sites[lim.index], left = condition(g, s, site.id);
      const holder = s.holder[site.region], home = g.homeOwner[site.region];
      steps.push({ text: holder !== home && home >= 0
        ? `${site.name} is in ${g.owners[holder]?.name ?? 'enemy'} hands.`
        : `${site.name} (${siteWord(site.kind)}, ${g.regions[site.region].name}) is at ${Math.round(left * 100)}% after damage.`, region: site.region });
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
    case LIMIT.build: {
      const r = Math.floor(lim.index / BUILDS), kind = BUILD_KINDS[lim.index % BUILDS], def = BUILD_DEFS[kind], o = s.building[lim.index];
      const who = o >= 0 ? g.owners[o].name : g.owners[s.holder[r]]?.name ?? 'Its holder';
      const finished = s.amount[buildBase(g) + lim.index] >= DONE;
      steps.push({
        text: `${who} ${finished ? 'built' : 'is building'} ${aBuild(kind)} at ${g.regions[r].name}: about ${Math.round(def.days.value / 30.4)} months of work (${def.days.label}) for $${(def.costUsd.value / 1e9).toFixed(1)}bn (${def.costUsd.label}) from its treasury, with steel, cement, fuel and machinery from the region.`,
        region: r,
      });
      break;
    }
    case LIMIT.invest:
      steps.push({ text: `${g.owners[lim.index].name}'s people and firms invest ${Math.round(g.savings[lim.index] * 100)}% of what they make (sourced); new capacity costs about ${P.rebuildCostYears} years of the output it adds, and old capacity wears out.` });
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
    case LIMIT.tax: {
      const o = lim.index, rate = s.setting[o * SETTINGS + SETTING.taxRate];
      steps.push({ text: `${g.owners[o].name} taxes ${pct(rate)} of output, above the ${pct(g.revenueShare[o])} its people are used to; a doubling costs the government about ${pct(P.costTax)} of its backing (guess).` });
      break;
    }
    case LIMIT.relief: {
      const o = lim.index;
      steps.push({ text: `${g.owners[o].name} pays households relief of ${pct(s.setting[o * SETTINGS + SETTING.relief])} of output a year, which covers ${pct(Math.min(1, s.setting[o * SETTINGS + SETTING.relief] / P.reliefFull))} of what dear living and lost work cost them (guess).` });
      break;
    }
    case LIMIT.crackdown:
      steps.push({ text: `${g.owners[lim.index].name} breaks up protests and strikes by force. People stay home, but while it lasts about ${pct(P.crackdownCost)} fewer of them back the government (guess).` });
      break;
    case LIMIT.debt:
      steps.push({ text: `${g.owners[lim.index].name} is in debt and pays interest on it. Past what lenders will take, it prints money and prices rise.` });
      break;
    case LIMIT.stock:
      steps.push({ text: `${g.owners[lim.index].name} is buying abroad to cover what it does not make and to keep its stocks full.` });
      break;
    case LIMIT.presence:
      steps.push({ text: `Forces of ${g.owners[lim.index].name} stood in its waters, and its wings and patrols met them at US$${(P.meetUsd / 1000).toFixed(0)}k a day per 1,000 sailors or ${Math.round((1000 * P.shipWeight) / (0.25 * P.planeWeight))} aircraft (guess).` });
      break;
    case LIMIT.ban: {
      const o = Math.floor(lim.index / GOODS), k = lim.index % GOODS, O = g.owners.length;
      const by = g.owners.filter((a) => s.ban[banAt(O, a.id, o, k)]).map((a) => a.name);
      steps.push({ text: `${by.join(' and ')} no longer ${by.length > 1 ? 'sell' : 'sells'} ${g.owners[o].name} ${GOOD_DEFS[k].name.toLowerCase()}, about ${Math.round(importCut(g, s, o, k) * 100)}% of what it bought abroad; it buys the rest elsewhere at the world price (guess: a seller's ${GOOD_DEFS[k].name.toLowerCase()} go to buyers as its exports go, or as its chips go, sourced).` });
      break;
    }
  }
  return next;
}

/**
 * Why a region is short of a good, one step on: imports cut by a lane or by wrecked terminals, a
 * world market gone dear, or else the good's own recorded cause. Returns the cell to ask next.
 */
function goodsCause(w: World, t: Tally, P: Params, report: DayReport, r: number, k: number, steps: WhyStep[]): number {
  const g = w.geo, s = w.state, gd = g.goods, o = s.holder[r], here = cell(r, goodKind(k));
  const normal = o >= 0 ? gd.net0[o * GOODS + k] : 0;
  // The snapshot's report has traded nothing yet; from the first day on, imports are real.
  if (o >= 0 && normal > 0 && s.day > 0) {
    const landed = report.imports[o * GOODS + k] / normal;
    if (landed < 0.9) {
      steps.push({ text: `${g.owners[o].name} is landing ${Math.round(landed * 100)}% of the ${KIND_NAMES[goodKind(k)]} it normally imports.` });
      let worst = -1, least = 1;
      for (const lane of g.lanes) {
        if (lane.purpose !== 'import' || s.holder[lane.to] !== o || gd.laneShare[lane.id * GOODS + k] <= 0) continue;
        const through = report.laneOpen[lane.id] * (k === GOOD.gas ? regionShare(g, s, lane.to, 'terminal') : 1) * (ENERGY[k] ? 1 - report.laneInspected[lane.id] : 1);
        if (through < least) { least = through; worst = lane.id; }
      }
      if (worst < 0) return here;
      if (ENERGY[k] && report.laneInspected[worst] > 1 - Math.min(report.laneOpen[worst], regionShare(g, s, g.lanes[worst].to, 'terminal'))) {
        quarantineStep(w, t, P, report, worst, steps);
        return -1;
      }
      const to = g.lanes[worst].to, terminal = worstIn(g, s, to, 'terminal');
      if (k === GOOD.gas && terminal >= 0 && regionShare(g, s, to, 'terminal') < Math.min(0.99, report.laneOpen[worst])) {
        steps.push({ text: `The LNG terminals at ${g.regions[to].name} are damaged: ${g.sites[terminal].name} is at ${Math.round(condition(g, s, terminal) * 100)}%.`, region: to });
        return siteCell(g, terminal);
      }
      return laneStep(w, t, P, report, worst, steps);
    }
  }
  if (report.worldPrice[k] > gd.price0[k] * 1.05) {
    steps.push({ text: `${GOOD_DEFS[k].name} costs ${Math.round((report.worldPrice[k] / gd.price0[k] - 1) * 100)}% more on the world market: the rest of the world is short of it.` });
    return -1;
  }
  return here;
}

/** Days of a good left in region r at today's use, and the days its nation normally keeps. */
export function goodDays(w: World, report: DayReport, r: number, k: number): { days: number; normal: number } {
  const g = w.geo, o = w.state.holder[r] >= 0 ? w.state.holder[r] : g.homeOwner[r];
  const need = report.need[r * GOODS + k], stock = w.state.amount[cell(r, goodKind(k))];
  return { days: need > 0 ? stock / need : Infinity, normal: o >= 0 ? g.goods.stockDays[o * GOODS + k] : 0 };
}

/** Why a region has the stock of a good it has: days left, its price, and what is cutting it. */
export function whyGood(w: World, t: Tally, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], r: number, k: number): WhyStep[] {
  const g = w.geo, { days, normal } = goodDays(w, report, r, k), ratio = report.price[r * GOODS + k] / g.goods.price0[k];
  const price = Math.abs(ratio - 1) < 0.05 ? 'its price is near 2024\'s' : `it costs ${Math.round(Math.abs(ratio - 1) * 100)}% ${ratio > 1 ? 'more' : 'less'} than in 2024`;
  const lasts = days < 1 ? 'under a day' : `${Math.round(days)} days`;
  const steps: WhyStep[] = [{ text: `${GOOD_DEFS[k].name} in ${g.regions[r].name} lasts ${lasts} at today's use, against the ${Math.round(normal)} its nation normally keeps (sourced); ${price}.`, region: r }];
  const next = goodsCause(w, t, P, report, r, k, steps);
  return next < 0 ? steps : follow(w, t, P, causes, report, intents, steps, next);
}

function laneStep(w: World, t: Tally, P: Params, report: DayReport, laneId: number, steps: WhyStep[]): number {
  const g = w.geo, s = w.state, O = g.owners.length;
  const lane = g.lanes[laneId];
  const port = worstIn(g, s, lane.to, 'port');
  if (port >= 0 && regionShare(g, s, lane.to, 'port') < 0.99) {
    steps.push({ text: `The port at ${g.regions[lane.to].name} is damaged: ${g.sites[port].name} is at ${Math.round(condition(g, s, port) * 100)}%.`, region: lane.to });
    return siteCell(g, port);
  }
  const z = worstZone(g, s, laneId, navalDenial(g, s, t, P, report.skyAir).denied);
  if (z < 0) {
    steps.push({ text: `The sea lane to ${g.regions[lane.to].name} is partly closed.`, region: lane.to });
    return -1;
  }
  const navies: string[] = [];
  for (let o = 0; o < O; o++) if (forcesAt(t, O, z, o, TALLY.sailors) > 0 && s.stance[o * O + s.holder[lane.to]] === 1) navies.push(g.owners[o].name);
  steps.push({ text: `Shipping to ${g.regions[lane.to].name} is denied in ${g.regions[z].name}${navies.length ? ` by the navy of ${navies.join(' and ')}` : ''}.`, region: z });
  return -1;
}

/** Who turns back a lane's energy cargo, and where: the zone that inspects the most, the quarantining navies there and the escorts against them. */
function quarantineStep(w: World, t: Tally, P: Params, report: DayReport, laneId: number, steps: WhyStep[]) {
  const g = w.geo, s = w.state, O = g.owners.length, lane = g.lanes[laneId], o = s.holder[lane.to];
  const z = worstZone(g, s, laneId, navalDenial(g, s, t, P, report.skyAir).inspected);
  const by = g.owners.filter((x) => s.footing[x.id * O + o] === FOOTING.quarantine && (z < 0 || forcesAt(t, O, z, x.id, TALLY.sailors) > 0)).map((x) => x.name);
  const escorts = z < 0 ? 0 : g.owners.reduce((a, x) => a + (x.id === o || s.stance[x.id * O + o] === STANCE.ally || g.partners[x.id * O + o] ? forcesAt(t, O, z, x.id, TALLY.sailors) : 0), 0);
  const who = by.length ? `${by.join(' and ')}'s quarantine` : 'A quarantine';
  const where = z < 0 ? '' : ` It inspects tankers in ${g.regions[z].name}, ${escorts >= 1 ? `where ${fmtCount(escorts)} sailors of ${g.owners[o].name} and its friends escort them` : 'where nobody escorts them'}.`;
  steps.push({ text: `${who} turns back ${pct(report.laneInspected[laneId])} of the energy cargo bound for ${g.regions[lane.to].name}; food and other goods pass.${where} A zone inspects the share its quarantining ships make of them, the escorts and ${fmtCount(P.inspectFloor)} more (guess).`, region: z >= 0 ? z : lane.to });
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
  const sb = siteBase(g), bb = buildBase(g), fb = formBase(g);
  if (c >= fb) {
    const i = Math.floor((c - fb) / FORM_KINDS), k = (c - fb) % FORM_KINDS, f = w.state.forms;
    const what = k === FORM.people ? FORCE_NAMES[f.arm[i]] : FORM_NAMES[k];
    return `the ${what} of ${g.owners[f.owner[i]].name}'s ${formationName(g, f, i)}`;
  }
  if (c >= bb) {
    const r = Math.floor((c - bb) / BUILDS), kind = BUILD_KINDS[(c - bb) % BUILDS];
    return `the work on the ${buildWord(kind)} at ${g.regions[r].name}`;
  }
  if (c >= sb) {
    const site = g.sites[c - sb];
    return `the condition of ${site.name}`;
  }
  const holder = Math.floor(c / KINDS), kind = c % KINDS;
  const label = KIND_NAMES[kind];
  if (holder < g.regions.length) return `${label} in ${g.regions[holder].name}`;
  const o = holder - g.regions.length;
  if (o === g.goods.world) return `${label} on the world market`;
  return kind === KIND.money ? `${g.owners[o].name}'s treasury` : `${g.owners[o].name}'s ${label}`;
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** "In Seoul 5.4 million people resist; the garrison of 3 thousand is short of the 108 thousand it needs to hold them down." */
function unrestStep(w: World, P: Params, r: number): WhyStep {
  const u = unrestIn(w.geo, w.state, P, r)!, at = w.geo.regions[r].name;
  const hold = u.short > 0 ? `is short of the ${fmtCount(u.needed)} it needs to hold them down` : 'holds them down';
  return { text: `In ${at} ${fmtCount(u.resisters)} people resist; the garrison of ${fmtCount(u.garrison)} ${hold}.`, region: r };
}

const fmtCount = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)} million` : x >= 1e3 ? `${Math.round(x / 1e3)} thousand` : `${Math.round(x)}`);
