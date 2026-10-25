// Why did this change? Follow each cell's recorded cause until it reaches an order, a sourced trend
// or something the asking nation cannot see. Every step is one plain sentence.

import { LAW_NAMES, LIMIT, unpackLimit, type Causes } from './reactions';
import type { DayReport } from './report';
import { navalDenial, worstZone } from './laws/sea';
import type { Params } from './rules';
import { EQUIP_KINDS, EQUIP_NAMES, FORCE_KINDS, FORCE_NAMES, KIND, KINDS, KIND_NAMES, cell, equipBase, forceBase, type World } from './world';
import type { Intent } from './orders';

export interface WhyStep {
  readonly text: string;
  readonly region?: number;
}

const MAX_STEPS = 5;

export function why(w: World, P: Params, causes: Causes, report: DayReport, intents: readonly Intent[], startCell: number): WhyStep[] {
  const g = w.geo, s = w.state;
  const R = g.regions.length, O = g.owners.length;
  const steps: WhyStep[] = [];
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
    const lim = unpackLimit(causes.limit[c]);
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
        if (lane) next = laneStep(lane.id);
        break;
      }
      case LIMIT.lane:
        next = laneStep(lim.index);
        break;
      case LIMIT.mood:
        steps.push({ text: `People in ${g.regions[lim.index].name} are unhappy and work less.`, region: lim.index });
        next = cell(lim.index, KIND.mood);
        break;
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
        steps.push({ text: it ? `${g.owners[it.owner].name} ordered forces to ${it.verb === 'give' ? 'be given away at' : it.verb} ${g.regions[it.path[it.path.length - 1]].name} on day ${it.issuedDay}.` : `An order moved forces here.` });
        break;
      }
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
    if (next < 0) break;
    c = next;
  }
  return steps;

  function laneStep(laneId: number): number {
    const lane = g.lanes[laneId];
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
  const fb = forceBase(g), eb = equipBase(g);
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
  const label = kind === KIND.mood ? 'public mood' : KIND_NAMES[kind];
  return `${label} in ${where}`;
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
