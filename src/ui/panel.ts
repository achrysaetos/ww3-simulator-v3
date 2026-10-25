// The details panel: what the player's nation knows about one region, a why-chain under any row
// that has one, and the nation-level controls that belong there (settings at home, peace abroad).

import type { Sim } from '../engine/sim';
import { EQUIP_NAMES, KIND, SETTING, SETTINGS, STANCE, cell, debtYears, equipCell, forceCell, moodOf, seatHolder, peopleIn } from '../engine/world';
import { EQUIP_LIST } from '../engine/kit';
import { estimate } from '../engine/knowledge';
import { why } from '../engine/why';
import { reservistsLeft } from '../engine/laws/convert';

/** A game day as a calendar date. */
export function dateOf(day: number): string {
  return new Date(Date.UTC(2025, 0, 1 + day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** The panel's markup for region r, with the why-chain open under the row for cell whyFor. */
export function panelHtml(sim: Sim, seen: Uint8Array, r: number, whyFor: number): string {
  const w = sim.world, g = w.geo, s = w.state, reg = g.regions[r], rep = sim.report();
  const holder = s.holder[r];
  const own = holder === sim.player || sim.player < 0;
  const visible = seen[r] > 0;
  const rows: { label: string; value: string; cell?: number; cls?: string }[] = [];
  const fmt = (x: number) => x >= 1e9 ? `${(x / 1e9).toFixed(1)}bn` : x >= 1e6 ? `${(x / 1e6).toFixed(1)}m` : x >= 1e3 ? `${Math.round(x / 1e3)}k` : `${Math.round(x)}`;
  const grade = (x: number) => (x >= 0.9 ? 'ok' : x >= 0.6 ? 'warn' : 'bad');
  if (reg.kind === 'land' && holder >= 0) {
    const people = peopleIn(s, r);
    rows.push({ label: 'People', value: fmt(people), cell: cell(r, KIND.working) });
    if (own) {
      const ages = [KIND.young, KIND.working, KIND.old].map((k) => fmt(s.amount[cell(r, k)]));
      rows.push({ label: 'Children, working age, elderly', value: ages.join(' · '), cell: cell(r, KIND.old) });
      const mood = moodOf(w, r);
      rows.push({ label: 'Public mood', value: `${Math.round(mood * 100)}%`, cell: cell(r, KIND.mood), cls: grade(mood / 0.6) });
      const foodDays = people > 0 ? s.amount[cell(r, KIND.food)] / people : 0;
      rows.push({ label: 'Food in store', value: `${Math.round(foodDays)} days`, cell: cell(r, KIND.food), cls: grade(foodDays / g.foodTargetDays[holder]) });
      const eNeed = s.amount[cell(r, KIND.capacity)] * g.energyPerDollar[holder] + people * g.energyPerPerson[holder];
      const eDays = eNeed > 0 ? s.amount[cell(r, KIND.energy)] / eNeed : 0;
      rows.push({ label: 'Energy in store', value: `${Math.round(eDays)} days`, cell: cell(r, KIND.energy), cls: grade(eDays / g.energyTargetDays[holder]) });
      const cap = s.amount[cell(r, KIND.capacity)];
      const out = cap > 0 ? rep.output[r] / cap : 0;
      rows.push({ label: 'Output', value: `${Math.round(out * 100)}% of capacity`, cell: cell(r, KIND.capacity), cls: grade(out) });
      rows.push({ label: 'Output per year', value: `$${fmt(rep.output[r] * 365)}` });
    }
    if (holder === sim.player) {
      const money = s.amount[cell(seatHolder(g, holder), KIND.money)];
      const owed = debtYears(g, s, holder);
      rows.push({
        label: money < 0 ? 'National debt' : 'Treasury',
        value: money < 0 ? `$${fmt(-money)}, ${Math.round(owed * 100)}% of a year's output` : `$${fmt(money)}`,
        cell: cell(seatHolder(g, holder), KIND.money),
        cls: owed > sim.params.debtTolerance ? 'bad' : owed > 0 ? 'warn' : '',
      });
      const due = s.nextElection[holder];
      if (due >= 0) rows.push({ label: 'Next election', value: dateOf(due) });
      if (s.unrest[holder] > 0) rows.push({ label: 'Government', value: 'the public has turned against it', cls: 'bad' });
      const left = reservistsLeft(g, s, sim.params, holder);
      if (left >= 1) rows.push({ label: 'Reservists not called up', value: fmt(left), cell: cell(seatHolder(g, holder), KIND.reservists) });
    }
  }
  for (let o = 0; o < g.owners.length; o++) {
    const base = forceCell(g, r, o, 0);
    const t = s.amount[base], sh = s.amount[base + 1], pl = s.amount[base + 2];
    if (t + sh + pl <= 0) continue;
    const mine = o === sim.player || sim.player < 0;
    if (!mine && !visible) continue;
    const seenAs = (x: number) => (mine ? x : estimate(x, seen[r]));
    const arms = ([[t, 'troops'], [sh, 'navy'], [pl, 'air']] as const).filter(([x]) => seenAs(x) >= 1).map(([x, name]) => `${fmt(seenAs(x))} ${name}`);
    if (!arms.length) continue;
    rows.push({ label: `${g.owners[o].name} forces`, value: `${mine ? '' : 'about '}${arms.join(', ')}`, cell: base });
    const kit = mine ? EQUIP_LIST.filter((e) => s.amount[equipCell(g, r, o, e)] >= 1) : [];
    if (kit.length) rows.push({ label: 'Equipment', value: kit.map((e) => `${fmt(s.amount[equipCell(g, r, o, e)])} ${EQUIP_NAMES[e]}`).join(', '), cell: equipCell(g, r, o, kit[0]) });
    const supplied = rep.supplied[r * g.owners.length + o];
    if (mine && supplied < 0.95) rows.push({ label: 'Supplied', value: `${Math.round(supplied * 100)}% of food and fuel`, cls: supplied < 0.5 ? 'bad' : 'warn' });
  }
  const holderName = holder >= 0 ? g.owners[holder].name : reg.kind === 'sea' ? 'Open sea' : '';
  const sub = reg.kind === 'sea' ? 'Sea zone' : `${reg.province} · ${holderName}`;
  let html = `<button class="close" aria-label="Close">×</button><h2>${reg.name}</h2><div class="sub">${sub}</div>`;
  for (const row of rows) {
    html += `<div class="row" data-cell="${row.cell ?? ''}"><span>${row.label}</span><span class="${row.cls ?? ''}">${row.value}</span></div>`;
    if (row.cell !== undefined && row.cell === whyFor) {
      const steps = why(w, sim.params, sim.causes, rep, sim.intents, row.cell);
      html += `<div class="why">${steps.map((st) => `<p>${st.text}</p>`).join('')}</div>`;
    }
  }
  if (!rows.length) html += `<div class="sub">${visible ? 'Nothing here.' : 'Your nation cannot see here.'}</div>`;
  if (sim.player >= 0 && holder === sim.player) html += nationControls(sim);
  else if (sim.player >= 0 && holder >= 0) html += diplomacy(sim, holder);
  return html;
}

/**
 * Where you stand with the nation holding this region: peace on current lines while at war, and
 * otherwise whether the two of you trade.
 */
function diplomacy(sim: Sim, b: number): string {
  const s = sim.world.state, g = sim.world.geo, p = sim.player, O = g.owners.length;
  const stance = s.stance[p * O + b];
  const name = g.owners[b].name;
  if (stance !== STANCE.war) {
    const standing = stance === STANCE.ally ? `${name} is your ally.` : `You are at peace with ${name}.`;
    const theyStopped = s.embargo[b * O + p] === 1 ? ` ${name} no longer trades with you.` : '';
    const weStopped = s.embargo[p * O + b] === 1;
    const button = `<button class="act" data-trade="${b}" data-open="${weStopped ? 1 : 0}">${weStopped ? 'Resume trade' : 'Stop trading'} with ${name}</button>`;
    return `<div class="sub" style="margin-top:10px">${standing}${theyStopped}</div>${button}`;
  }
  const theyOffer = s.offers[b * O + p] === 1, weOffer = s.offers[p * O + b] === 1;
  const line = theyOffer ? `${name} offers peace on current lines.` : weOffer ? `You have offered ${name} peace on current lines.` : `You are at war with ${name}.`;
  const button = weOffer ? '' : `<button class="act" data-peace="${b}">${theyOffer ? 'Accept peace' : 'Offer peace on current lines'}</button>`;
  return `<div class="sub bad" style="margin-top:10px">${line}</div>${button}`;
}

export function baseMilitary(sim: Sim, owner: number): number {
  const o = sim.world.geo.owners[owner];
  return (o.facts.militaryUsd?.value ?? 0) / 365;
}

function nationControls(sim: Sim): string {
  const s = sim.world.state, p = sim.player;
  const tax = s.setting[p * SETTINGS + SETTING.taxRate];
  const mil = s.setting[p * SETTINGS + SETTING.militaryBudget] / (baseMilitary(sim, p) || 1);
  return `<div class="sub" style="margin-top:10px">Your nation</div>
    <label>Tax rate ${(tax * 100).toFixed(0)}%<input type="range" min="0.05" max="0.5" step="0.01" value="${tax}" data-setting="${SETTING.taxRate}" data-name="the tax rate"></label>
    <label>Military budget ×${mil.toFixed(1)}<input type="range" min="0.5" max="4" step="0.1" value="${mil}" data-setting="${SETTING.militaryBudget}" data-name="the military budget"></label>`;
}
