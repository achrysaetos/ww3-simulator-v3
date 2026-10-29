// The margin's words: what the player's nation knows about one region, place or formation with a
// why-chain under any row that has one, the nation card with the national levers, the hand, the aim,
// the battles and the clock strip's season.

import type { Sim } from '../engine/sim';
import {
  BUILDS, BUILD_KINDS, EQUIP, EQUIP_NAMES, FOOTING, FORM, GOOD, GOODS, KIND, PRESSED, PRESSED_KINDS, ROUNDS, SETTING, SETTINGS, STANCE, buildCell, cell, debtYears, formCell, gdp0, goodKind, kitForm, seatHolder,
  shareOf, peopleIn, siteCell, type Belief, type BuildKind, type EquipKind, type FormKind, type Geography, type SiteBuildKind,
} from '../engine/world';
import { POLLS, nationalShares, seedOf } from '../engine/beliefs';
import { dreadOf } from '../engine/laws/change';
import { GOOD_DEFS } from '../engine/goods';
import { turnedBack } from '../engine/laws/sea';
import { EQUIP_LIST } from '../engine/kit';
import { LOOK, believed, gathering, lastLook, rivalSeen, siteSeen, skyPartners, skySeen, strikesAt, workSeen, type Look } from '../engine/knowledge';
import { read } from '../engine/will/read';
import { sayReasons, stake } from '../engine/will/stakes';
import { KIT_WORD, beatText, forcesWords, sawWords, worksAdd } from '../engine/chronicle';
import { drawGlyph, PLACE_STYLE, type Glyph } from './icons';
import { ARM_FORCE, type BadgeArm } from './badges';
import { POSTURES } from '../engine/postures';
import { kitSvg, type Kit } from './kit';
import { OWNER_INK, fmt } from './paint';
import { typesOf } from '../engine/arsenal';
import { battlesOf, liveBattles, reservesFor, sideOf, strengths, type Battle } from '../engine/battles';
import { meeters, wayOut } from '../engine/laws/contest';
import { foodNeed, fuelNeed, sourceOf } from '../engine/laws/supply';
import { voicesHtml } from './voices';
import { levelSeen, lookedWords } from './brackets';
import { friendly, knowsLosses, unrestIn } from '../engine/laws/shared';
import { LANDING_SEASON, obstacles, type Aim, type AimVerb } from '../engine/aims';
import { BATTALION, TALLY, aircraftCarried, isForming, formsAt, fullMissiles, isSalvo, forcesAt, formationName, formationParent, heldBy, homeOf, kitAt, kitKind, kitOf, peopleOf, unitCount, type TallyKind } from '../engine/formations';
import { SITE_WHOLE, WRECKED, type Place } from './places';
import type { Site, SiteSource } from './sites';
import { goodDays, why, whyBelief, whyGood, whyOutput, type WhyStep } from '../engine/why';
import { DONE, SITE_KINDS, gridShares, powerLoss, nationShares, regionShare, restOf, siteSize } from '../engine/sites';
import { BUILD_DEFS, aBuild } from '../engine/build';
import { REST_BACK, restingOf, stallText } from '../engine/orders';
import { reservistsLeft } from '../engine/laws/convert';
import { seaState, seasonWord } from '../engine/season';
import { BOYCOTT, LEDGER, bans, favourSource, sells } from '../engine/statecraft';

/** How the player's nation came to know something and how long ago, as a phrase: 'seen 3 days ago by patrols and radar'. */
export function seenWhen(how: Look, age: number): string {
  const when = age <= 0 ? 'today' : age === 1 ? 'yesterday' : `${age} days ago`;
  return how === LOOK.open ? `open sources, ${when}` : `seen ${when} ${HOW_SEEN[how]}`;
}
const HOW_SEEN: Readonly<Record<Look, string>> = { 0: '', 1: '', 2: 'by its strikes', 3: 'by patrols and radar', 4: 'by a reconnaissance flight', 5: '' };

/** A game day as a calendar date. */
export function dateOf(day: number): string {
  return new Date(Date.UTC(2025, 0, 1 + day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * The sea a nation would cross, a few words on its season, and the next change of its crossing window
 * for the clock strip: the Taiwan Strait, or the Yellow Sea for the Koreas.
 */
export function seasonOf(day: number, iso: string): { text: string; title: string; window: string } {
  const [lat, lon] = iso === 'KOR' || iso === 'PRK' ? [37.5, 125] : [24, 119.5];
  const st = seaState(lat, lon, day), open = st.share >= LANDING_SEASON;
  let d = 1;
  while (d < 366 && seaState(lat, lon, day + d).share >= LANDING_SEASON === open) d++;
  const window = d >= 366 ? '' : open ? `calm until ${shortDate(day + d - 1)}` : `calm from ${shortDate(day + d)}`;
  return { text: seasonWord(st), title: `${st.sea.replace(/^the /, '')}: beach landings and sea lift at ${Math.round(st.share * 100)}% of a calm day`, window };
}

export const shortDate = (day: number) => new Date(Date.UTC(2025, 0, 1 + day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The panel's markup for region r, with the why-chain open under the row for cell whyFor. */
export function panelHtml(sim: Sim, r: number, whyFor: number, header?: string): string {
  const w = sim.world, g = w.geo, s = w.state, reg = g.regions[r], rep = sim.report();
  const holder = s.holder[r];
  const own = holder === sim.player || sim.player < 0;
  const rows: Row[] = [];
  const grade = (x: number) => (x >= 0.9 ? 'ok' : x >= 0.6 ? 'warn' : 'bad');
  if (reg.kind === 'land' && holder >= 0) {
    const people = peopleIn(s, r);
    rows.push({ label: 'People', value: fmt(people), cell: cell(r, KIND.working) });
    if (own && s.evacuating[r] === holder) rows.push({ label: 'Evacuating', value: `${fmt(Math.max(0, reg.people0 - people))} gone of ${fmt(reg.people0)}`, cls: 'warn', cell: cell(r, KIND.working) });
    if (own) {
      const ages = [KIND.young, KIND.working, KIND.old].map((k) => fmt(s.amount[cell(r, k)]));
      rows.push({ label: 'Children, working age, elderly', value: ages.join(' · '), cell: cell(r, KIND.old) });
      rows.push(...beliefRows(sim, r));
      rows.push(...unrestRows(sim, r));
      rows.push(...goodsRows(sim, r));
      const cap = s.amount[cell(r, KIND.capacity)];
      const out = cap > 0 ? rep.output[r] / cap : 0;
      rows.push({ label: 'Output', value: `${Math.round(out * 100)}% of capacity`, cell: cell(r, KIND.capacity), cls: grade(out), why: () => whyOutput(w, sim.tally, sim.params, sim.causes, rep, sim.intents, r) });
      rows.push({ label: 'Output per year', value: `$${fmt(rep.output[r] * 365)}` });
      rows.push(...worksRows(sim, r));
      rows.push(...buildRows(sim, r));
    }
  }
  // Forces as the player's nation knows them: its own and its allies' exactly, others as last seen.
  const p = sim.player, O = g.owners.length, look = lastLook(w, p, r);
  for (let o = 0; o < O; o++) {
    const mine = o === p || p < 0;
    const exact = mine || look.how === LOOK.own || s.stance[p * O + o] === STANCE.ally;
    const k = (kind: TallyKind) => believed(w, sim.tally, p, r, o, kind);
    const arms = ([[k(TALLY.troops), 'troops'], [k(TALLY.sailors), 'navy'], [k(TALLY.aircraft), 'aircraft']] as const).filter(([x]) => x >= 1).map(([x, name]) => `${fmt(x)} ${name}`);
    if (!arms.length) continue;
    // A why-chain follows the largest formation there.
    const lead = formsAt(sim.tally, O, r, o).reduce((a, i) => (a < 0 || peopleOf(g, s, i) > peopleOf(g, s, a) ? i : a), -1);
    rows.push({ label: `${g.owners[o].name} forces`, value: `${exact ? '' : 'about '}${arms.join(', ')}`, cell: exact && lead >= 0 ? formCell(g, lead, FORM.people) : undefined });
    const kit = EQUIP_LIST.filter((e) => k(kitKind(e)) >= 1);
    if (kit.length) rows.push({ label: 'Equipment', value: `${exact ? '' : 'about '}${kit.map((e) => `${fmt(k(kitKind(e)))} ${EQUIP_NAMES[e]}`).join(', ')}`, cell: exact && lead >= 0 ? formCell(g, lead, kitForm(kit[0])) : undefined });
    const supplied = rep.supplied[r * O + o];
    if (mine && supplied < 0.95) rows.push({ label: 'Supplied', value: `${Math.round(supplied * 100)}% of food and fuel`, cls: supplied < 0.5 ? 'bad' : 'warn' });
  }
  const sky = skyRow(sim, r);
  if (sky) rows.push(sky);
  if (look.how !== LOOK.own && look.how !== LOOK.none) rows.push({ label: 'Last look', value: seenWhen(look.how, s.day - look.day), cls: 'faint' });
  const holderName = holder >= 0 ? g.owners[holder].name : reg.kind === 'sea' ? 'Open sea' : '';
  const sub = reg.kind === 'sea' ? 'Sea zone' : `${reg.province} · ${holderName}`;
  let html = header ?? `<button class="close" aria-label="Close">×</button><h2>${reg.name}</h2><div class="sub">${sub}</div>`;
  html += rowsHtml(sim, rows, whyFor);
  if (!rows.length) html += `<div class="sub">${look.how === LOOK.none ? 'Your nation has no picture of here.' : 'Nothing here.'}</div>`;
  html += missionsHtml(sim, r);
  if (own || look.how !== LOOK.none) html += voicesHtml(sim, r);
  if (sim.player >= 0 && holder >= 0 && holder !== sim.player) html += diplomacy(sim, holder);
  return html;
}

type Row = { label: string; value: string; cell?: number; cls?: string; why?: () => WhyStep[] };

/** Who holds the sky over a place, in words, as the player's nation sees it; null where it is at war with nobody or nobody flies there. */
export function skyWords(sim: Sim, r: number): { words: string; cls: string } | null {
  const g = sim.world.geo, s = sim.world.state, p = sim.player, O = g.owners.length;
  if (p < 0 || !s.stance.subarray(p * O, p * O + O).includes(STANCE.war)) return null;
  const { ours, theirs } = skySeen(sim.world, sim.tally, sim.report(), sim.intents, p, r);
  if (ours + theirs <= 0) return null;
  const share = ours / (ours + theirs), hold = sim.params.skyHold, lead = sim.report().skyLead[r];
  const enemy = lead >= 0 && s.stance[p * O + lead] === STANCE.war ? `${g.owners[lead].name}'s` : 'the enemy\'s';
  const joint = lead >= 0 ? skyPartners(sim.world, sim.report(), r, p).map((b) => g.owners[b].name) : [];
  if (share >= hold) return { words: `yours${joint.length ? ` with ${joint.join(' and ')}` : ''}, ${theirs <= 0 ? 'none of theirs seen' : oddsText(ours, theirs).replace(/ in your favour$/, '')}`, cls: 'ok' };
  if (share <= 1 - hold) return { words: `${enemy}, ${ours <= 0 ? 'none of yours there' : oddsText(ours, theirs).replace(/ against you$/, '')}`, cls: 'bad' };
  return { words: `contested, ${oddsText(ours, theirs)}`, cls: 'warn' };
}

function skyRow(sim: Sim, r: number): Row | null {
  const sky = skyWords(sim, r);
  return sky && { label: 'Sky, as seen', value: capitalise(sky.words), cls: sky.cls };
}

/** The player's missions over a place, one line each with the one call a mission has: stand down. */
function missionsHtml(sim: Sim, r: number): string {
  const g = sim.world.geo, p = sim.player, rep = sim.report();
  return sim.intents.filter((it) => it.owner === p && it.verb === 'fly' && it.status === 'flying' && it.path[1] === r).map((it) => {
    const s = sim.world.state, salvo = isSalvo(s, it);
    const covers = !salvo && it.site < 0 && !strikesAt(sim.world, sim.tally, p, r);
    const lost = rep.strikes.filter((x) => x.order === it.id).reduce((a, x) => a + x.byFighters + x.byLaunchers, 0);
    const size = salvo ? `${fmt(sim.params.salvoShare * fullMissiles(s, it.forms))} missiles a day` : `${fmt(aircraftCarried(g, s, it))} aircraft${lost >= 0.5 ? ` · lost ${fmt(lost)} today` : ''}`;
    const what = `${covers ? 'Covering' : salvo ? 'Firing on' : 'Striking'}${it.site >= 0 ? ` ${g.sites[it.site].name}` : ''} from ${g.regions[it.path[0]].name} · ${size}`;
    return `<div class="mission"><span>${what}</span><button data-standdown="${it.id}" title="The wings go back to their posture">Stand down</button></div>`;
  }).join('');
}

const capitalise = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Rows, each opening its why-chain under it when its cell is whyFor. */
function rowsHtml(sim: Sim, rows: readonly Row[], whyFor: number): string {
  let html = '';
  for (const row of rows) {
    html += `<div class="row" data-cell="${row.cell ?? ''}"><span>${row.label}</span><span class="${row.cls ?? ''}">${row.value}</span></div>`;
    if (row.cell !== undefined && row.cell === whyFor) html += whyHtml(row.why ? row.why() : why(sim.world, sim.tally, sim.params, sim.causes, sim.report(), sim.intents, row.cell));
  }
  return html;
}

/** What was built here since the start and what it adds, so a finished building is seen where it stands. */
function worksRows(sim: Sim, r: number): Row[] {
  const s = sim.world.state, rows: Row[] = [];
  for (let b = 0; b < BUILDS; b++) {
    const n = s.works[r * BUILDS + b];
    if (n > 0) rows.push({ label: `Opened here: ${n > 1 ? `${n} × ` : ''}${aBuild(BUILD_KINDS[b]).replace(/^an? /, '')}`, value: worksAdd(sim.params, BUILD_KINDS[b], n) });
  }
  return rows;
}

/** The work under way in a region, each row asking why it stands where it does. */
function buildRows(sim: Sim, r: number): Row[] {
  const s = sim.world.state, rows: Row[] = [];
  for (let b = 0; b < BUILDS; b++) {
    if (s.building[r * BUILDS + b] < 0) continue;
    rows.push(buildRow(sim, r, BUILD_KINDS[b], `Building ${aBuild(BUILD_KINDS[b])}`));
  }
  return rows;
}

/** How far the work on one building has come and when it should open at its full pace. */
function buildRow(sim: Sim, r: number, kind: BuildKind, label: string): Row {
  const s = sim.world.state, c = buildCell(sim.world.geo, r, BUILD_KINDS.indexOf(kind)), done = Math.min(1, s.amount[c]);
  const opens = dateOf(s.day + Math.ceil((1 - done) * BUILD_DEFS[kind].days.value)).replace(/^\d+ /, '');
  return { label, value: `${Math.floor(done * 100)}% · opens about ${opens}`, cell: c };
}

/** The goods people feel (food, fuel, gas) always; the others only where they run short or dear. */
const ALWAYS_SHOWN = [GOOD.food, GOOD.fuel, GOOD.gas];

/** A region's goods as days left at today's use, with the price where it has moved, each row asking whyGood. */
function goodsRows(sim: Sim, r: number): Row[] {
  const w = sim.world, g = w.geo, rep = sim.report(), rows: Row[] = [];
  for (let k = 0; k < GOODS; k++) {
    const { days, normal } = goodDays(w, rep, r, k);
    if (!Number.isFinite(days)) continue;
    const ratio = rep.price[r * GOODS + k] / g.goods.price0[k];
    const off = days < 0.9 * normal || ratio > 1.05;
    if (!ALWAYS_SHOWN.includes(k as 0) && !off) continue;
    const price = ratio > 1.05 ? `, price +${Math.round((ratio - 1) * 100)}%` : '';
    const value = `${days < 1 ? 'under a day' : `${Math.round(days)} days`}${price}`;
    const cls = days < 0.25 * normal || days < 3 ? 'bad' : days < 0.6 * normal || ratio > 1.5 ? 'warn' : '';
    rows.push({ label: GOOD_DEFS[k].name, value, cell: cell(r, goodKind(k)), cls, why: () => whyGood(w, sim.tally, sim.params, sim.causes, rep, sim.intents, r, k) });
  }
  return rows;
}

/** The nation's rounds, counted over its formations' magazines, marked as they fall well below its stock at the start. */
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** A good's days left in a region, as words. */
function daysOf(sim: Sim, r: number, k: number): string {
  const { days } = goodDays(sim.world, sim.report(), r, k);
  return !Number.isFinite(days) ? 'more than it uses' : days < 1 ? 'under a day' : `${Math.round(days)} days`;
}

export const whyHtml = (steps: readonly WhyStep[]) => `<div class="why">${steps.map((st) => `<p>${st.text}</p>`).join('')}</div>`;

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
    const theyStopped = (s.embargo[b * O + p] === 1 ? ` ${name} no longer trades with you.` : '') + banWords(sim, b, p) + banWords(sim, p, b);
    const weStopped = s.embargo[p * O + b] === 1;
    const button = `<button class="act" data-trade="${b}" data-open="${weStopped ? 1 : 0}">${weStopped ? 'Resume trade' : 'Stop trading'} with ${name}</button>`;
    const lift = s.footing[p * O + b] === FOOTING.quarantine ? `<button class="act" data-lift="${b}">Lift the quarantine of ${name}</button>` : '';
    return `<div class="sub" style="margin-top:10px">${standing}${theyStopped}</div><p class="note">${favourWords(sim, b)}</p>${footingLine(sim, b)}${intelLine(sim, b)}${button}${lift}`;
  }
  const theyOffer = s.offers[b * O + p] === 1, weOffer = s.offers[p * O + b] === 1;
  const line = theyOffer ? `${name} offers peace on current lines.` : weOffer ? `You have offered ${name} peace on current lines.` : `You are at war with ${name}.`;
  const button = weOffer ? '' : `<button class="act" data-peace="${b}">${theyOffer ? 'Accept peace' : 'Offer peace on current lines'}</button>`;
  return `<div class="sub bad" style="margin-top:10px">${line}</div>${footingLine(sim, b)}${intelLine(sim, b)}${button}`;
}

/** What the player's nation reads of another gathering forces across from its land, with how sure it can be. */
function intelLine(sim: Sim, b: number): string {
  const g = sim.world.geo, seen = rivalSeen(sim.world, sim.tally, sim.player, b);
  if (!seen) return `<p class="intel"><span>Intelligence</span>No gathering seen across from your land.</p>`;
  const forces = forcesWords(seen);
  return `<p class="intel"><span>Intelligence</span>${forces} gathered at ${g.regions[seen.from].name}, across from your ${g.regions[seen.at].name}, up from the ${fmt(seen.before)} you usually see there; ${lookedWords(seen.age)}. Confidence ${seen.confidence}.</p>`;
}

/** Where the nation stands toward the others, under its stance: the face of its will. */
function footingLine(sim: Sim, b: number): string {
  return `<p class="intel"><span>Footing</span>${standingLines(sim, b).join(' ')}</p>`;
}

/**
 * Where nation b stands toward each nation it is not calm toward, one sentence each, with why: the
 * gathering behind a footing, as b has said it, the claim it presses once the player can see its
 * forces gather, and the reasons it fights a war. A nation calm toward everyone says so.
 */
function standingLines(sim: Sim, b: number): string[] {
  const w = sim.world, g = w.geo, s = w.state, O = g.owners.length, p = sim.player;
  const name = (x: number) => (x === p ? 'you' : g.owners[x].name);
  const who = g.owners[b].name, out: string[] = [];
  for (let x = 0; x < O; x++) {
    if (x === b || s.stance[b * O + x] === STANCE.ally) continue;
    if (s.footing[b * O + x] === FOOTING.threat) out.push(threatLine(sim, b, x));
    const lv = levelSeen(sim, b, x);
    if (lv === 'calm' || lv === 'threat') continue;
    if (lv === 'pressure') {
      out.push(pressureLine(sim, b, x));
      continue;
    }
    if (lv === 'quarantine') {
      out.push(`${who} quarantines ${x === p ? 'your' : `${g.owners[x].name}'s`} energy shipping since ${dateOf(s.footingDay[b * O + x])}: ${Math.round(turnedBack(g, s, sim.report(), x) * 100)}% of the tankers bound for ${x === p ? 'you' : 'it'} were turned back yesterday. It is not war.`);
      continue;
    }
    if (lv === 'limited' || lv === 'full') {
      const reasons = stake(read(w, sim.tally, b, sim.report(), sim.intents, sim.params), b, x).reasons;
      out.push(`${who} is at war with ${name(x)}, ${lv === 'full' ? 'in full' : 'with air strikes from its bases'}${reasons.length ? `: ${sayReasons(g, x, reasons)}` : ''}.`);
    } else if (lv === 'pressing') {
      out.push(`${who} presses its claim on ${name(x)}: its constitution claims ${x === p ? 'your' : `${g.owners[x].name}'s`} land.`);
    } else {
      const seen = gathering(w, sim.tally, b, x, 'still'), since = dateOf(s.footingDay[b * O + x]);
      out.push(`${who} has been ${lv} toward ${name(x)} since ${since}${seen ? `: ${sawWords(g, p, b, seen)}` : ''}.`);
    }
  }
  return out.length ? out : [`${who} is calm toward every nation.`];
}

/**
 * A nuclear threat, with the war support of those it bites on as their polls read today, and how far
 * the threat holds each down: its pull settled at the nation's pace over the days it has stood (laws/change).
 */
function threatLine(sim: Sim, b: number, x: number): string {
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length, p = sim.player, shares = nationalShares(g, s), since = s.footingDay[b * O + x];
  const { dread, threatener } = dreadOf(g, s, sim.params.dread);
  const polls = g.owners.filter((v) => threatener[v.id] === b && shares[v.id * 3 + 1] >= 0).map((v) => {
    const tau = sim.params.beliefTauDays / Math.max(0.05, g.pressFreedom[v.id]), down = dread[v.id] * (1 - (1 - 1 / tau) ** (s.day - since));
    return `${v.id === p ? 'yours' : v.name} ${Math.round(shares[v.id * 3 + 1] * 100)}%, ${Math.round(down * 100)} points down for it`;
  });
  return `${g.owners[b].name} threatens ${x === p ? 'you' : g.owners[x].name} with nuclear weapons since ${dateOf(since)}, with ${fmt(g.warheads[b])} warheads (sourced). War support: ${polls.join('; ')}.`;
}

/** A nation's pressure on another, with last week's count of its forces in that nation's waters as the nation whose waters they are reported it. */
function pressureLine(sim: Sim, b: number, x: number): string {
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length, p = sim.player;
  const at = (b * O + x) * 2 * PRESSED_KINDS + PRESSED_KINDS, ships = Math.round(s.pressed[at + PRESSED.ships] / 7), aircraft = Math.round(s.pressed[at + PRESSED.aircraft] / 7);
  const whose = x === p ? 'your' : `${g.owners[x].name}'s`;
  const week = ships + aircraft > 0 ? `${ships} ships and ${aircraft} aircraft a day in ${whose} waters last week, as ${x === p ? 'you' : g.owners[x].name} reported` : `none of its forces in ${whose} waters last week`;
  return `${g.owners[b].name} presses ${x === p ? 'you' : g.owners[x].name}: ${week}.`;
}

/** One nation's bans on another, as a sentence; '' when there are none. */
function banWords(sim: Sim, a: number, b: number): string {
  const g = sim.world.geo, list = bans(g, sim.world.state, a, b);
  if (!list.length) return '';
  const goods = list.filter((k) => k !== BOYCOTT).map((k) => GOOD_DEFS[k].name.toLowerCase());
  const you = a === sim.player, who = you ? 'You' : g.owners[a].name, whom = b === sim.player ? 'you' : g.owners[b].name;
  const theirs = b === sim.player ? 'your' : `${whom}'s`;
  const parts: string[] = [];
  if (goods.length) parts.push(`${who} ${you ? 'withhold' : 'withholds'} ${goods.join(' and ')} from ${whom}`);
  if (list.includes(BOYCOTT)) parts.push(goods.length ? `and boycott${you ? '' : 's'} ${theirs} goods` : `${who} ${you ? 'boycott' : 'boycotts'} ${theirs} goods`);
  return ` ${parts.join(' ')}.`;
}

/** How the nation's people see the player's, now and at the start, with the poll the start comes from. */
export function favourWords(sim: Sim, b: number): string {
  const g = sim.world.geo, s = sim.world.state, p = sim.player, O = g.owners.length;
  const now = s.favour[b * O + p], then = g.favourSeed[b * O + p], src = favourSource(g.owners.map((o) => o.iso), b, p);
  const moved = Math.abs(now - then) < 0.005 ? '' : `, ${now > then ? 'up' : 'down'} from ${pct(then)} at the start`;
  return `About ${pct(now)} of ${g.owners[b].name}'s people view your nation favourably${moved} (${src.label}: ${src.source}).`;
}

export function baseMilitary(sim: Sim, owner: number): number {
  const o = sim.world.geo.owners[owner];
  return (o.facts.militaryUsd?.value ?? 0) / 365;
}

/**
 * What the region's people believe, in plain words, each row opening its why-chain. Loyalty shows
 * where it decides something: under an occupier, and where polls find a rival identity at home.
 */
function beliefRows(sim: Sim, r: number): { label: string; value: string; cell: number; cls?: string; why: () => WhyStep[] }[] {
  const w = sim.world, g = w.geo, s = w.state, P = sim.params, home = g.homeOwner[r];
  if (home < 0) return [];
  const share = (b: Belief) => shareOf(s, r, b);
  const nation = g.owners[home].name, people = POLLS[g.owners[home].iso]?.people ?? `of ${nation}`;
  const atWar = s.stance.subarray(home * g.owners.length, (home + 1) * g.owners.length).includes(STANCE.war);
  const backing = share(KIND.backing), war = share(KIND.war), loyal = share(KIND.loyalty);
  const why = (b: Belief) => () => whyBelief(w, sim.tally, P, sim.causes, sim.report(), sim.intents, r, b);
  const rows = [
    { label: `${pct(backing)} back the government`, value: trend(sim, r, KIND.backing), cell: cell(r, KIND.backing), cls: backing < P.protestLine ? 'bad' : backing < seedOf(g, s, home, KIND.backing) - 0.05 ? 'warn' : '', why: why(KIND.backing) },
    { label: atWar ? `${pct(war)} back the war` : `${pct(war)} would back a war to defend ${nation}`, value: trend(sim, r, KIND.war), cell: cell(r, KIND.war), cls: war < P.desertLine ? 'bad' : war < P.draftLine ? 'warn' : '', why: why(KIND.war) },
  ];
  if (s.holder[r] !== home || POLLS[g.owners[home].iso]?.loyalty.label === 'sourced') rows.push({ label: `${pct(loyal)} see themselves as ${people}`, value: trend(sim, r, KIND.loyalty), cell: cell(r, KIND.loyalty), cls: '', why: why(KIND.loyalty) });
  return rows;
}

/** Under an occupier: who resists, and whether the garrison holds them down. The forces row's why-chain says what the resistance costs it. */
function unrestRows(sim: Sim, r: number): Row[] {
  const s = sim.world.state, u = unrestIn(sim.world.geo, s, sim.params, r);
  if (!u) return [];
  const whose = s.holder[r] === sim.player ? 'your garrison' : 'the garrison';
  const hold = u.short > 0 ? `is short of the ${fmt(u.needed)} it needs` : 'holds them down';
  return [{ label: 'Unrest', value: `${fmt(u.resisters)} resisters; ${whose} of ${fmt(u.garrison)} ${hold}`, cls: u.short > 0.5 ? 'bad' : u.short > 0 ? 'warn' : '' }];
}

/** Which way a belief is moving, in a word: by more than about half a point a month, or steady. */
function trend(sim: Sim, r: number, b: Belief): string {
  const perDay = b === KIND.loyalty ? 0 : sim.report().opinionDrift[r * 2 + (b === KIND.war ? 1 : 0)];
  return perDay > 0.0002 ? 'rising' : perDay < -0.0002 ? 'falling' : 'steady';
}

/** Where the nation's people stand and what it is costing, in a few calm sentences. */
function nationBeliefs(sim: Sim): string {
  const w = sim.world, g = w.geo, s = w.state, P = sim.params, p = sim.player;
  const shares = nationalShares(g, s), backing = shares[p * 3], war = shares[p * 3 + 1];
  if (backing < 0) return '';
  const atWar = s.stance.subarray(p * g.owners.length, (p + 1) * g.owners.length).includes(STANCE.war);
  const lines = [`${pct(backing)} of your people back the government; ${pct(war)} ${atWar ? 'back the war' : 'would back a war to defend the nation'}.`];
  if (backing < P.protestLine) lines.push('Protests and strikes are costing output.');
  if (atWar && war < P.desertLine) lines.push('Soldiers are deserting.');
  else if (atWar && war < P.draftLine) lines.push('Fewer answer the call-up.');
  if (s.unrest[p] > 0) {
    const left = Math.max(0, P.collapseDays - s.unrest[p]);
    lines.push(backing < P.collapseLine
      ? `Fewer than ${pct(P.collapseLine)} back the government. If that lasts ${left} more days, it falls.`
      : `The generals have turned against the war. If that lasts ${left} more days, they remove the government.`);
  }
  return `<p class="note">${lines.join(' ')}</p>`;
}

/**
 * The nation card: the treasury and the next election with their why-chains, where its people stand,
 * what the last month did, and the national levers (tax, budget, relief, the arms works, protests,
 * gifts and bans), which act on the whole nation and so live here rather than in any district.
 */
export function nationHtml(sim: Sim, whyFor: number): string {
  const g = sim.world.geo, s = sim.world.state, p = sim.player;
  const money = s.amount[cell(seatHolder(g, p), KIND.money)], owed = debtYears(g, s, p);
  const rows: Row[] = [{
    label: money < 0 ? 'National debt' : 'Treasury',
    value: money < 0 ? `$${fmt(-money)}, ${Math.round(owed * 100)}% of a year's output` : `$${fmt(money)}`,
    cell: cell(seatHolder(g, p), KIND.money),
    cls: owed > sim.params.debtTolerance ? 'bad' : owed > 0 ? 'warn' : '',
  }];
  const due = s.nextElection[p];
  if (due >= 0) rows.push({ label: 'Next election', value: dateOf(due) });
  const crack = s.setting[p * SETTINGS + SETTING.crackdown] > 0;
  return `<button class="close" aria-label="Close">×</button><h2>${g.owners[p].name}</h2><div class="sub">Your nation</div>${rowsHtml(sim, rows, whyFor)}${nationBeliefs(sim)}${nationEconomy(sim)}
    ${stepsHtml(sim, SETTING.taxRate)}${stepsHtml(sim, SETTING.relief)}${makesLine(sim)}
    <div class="build"><span>Protests</span><button class="makechip${crack ? ' on' : ''}" data-crackdown="${crack ? 0 : 1}" aria-pressed="${crack}" title="${crack ? 'Stop breaking up protests by force' : 'Break up protests and strikes by force'}">${crack ? 'Crackdown on' : 'Let them march'}</button></div>${craftLine(sim)}${warheadLine(sim)}`;
}

/** A hand row the player drags onto the map: the treasury (a gift, or a building) and the reservists (a battalion). */
export type HandDrag = 'treasury' | 'reservists';

/** What the nation holds that it spends: one row each, read as a count; a row with `drag` is picked up and spent on the map. */
const HAND: readonly { readonly label: (v: number) => string; readonly money?: true; readonly drag?: HandDrag; readonly of: (sim: Sim, o: number) => number | null }[] = [
  { label: (v) => (v < 0 ? 'National debt' : 'Treasury'), money: true, drag: 'treasury', of: (sim, o) => (sim.world.geo.books[o] ? sim.world.state.amount[cell(seatHolder(sim.world.geo, o), KIND.money)] : null) },
  { label: () => 'Reservists', drag: 'reservists', of: (sim, o) => (sim.world.geo.owners[o].facts.reservists?.value ? reservistsLeft(sim.world.geo, sim.world.state, sim.params, o) : null) },
  { label: () => 'Missiles', of: (sim, o) => (sim.world.geo.goods.armed[o] ? heldBy(sim.world.geo, sim.world.state, o, ROUNDS[1]) : null) },
  { label: () => 'Interceptors', of: (sim, o) => (sim.world.geo.goods.armed[o] ? heldBy(sim.world.geo, sim.world.state, o, ROUNDS[0]) : null) },
];

/** The hand's counts on one day, in HAND's order; null for a row the nation does not keep. */
export interface Hand { readonly day: number; readonly counts: readonly (number | null)[] }

export const handOf = (sim: Sim): Hand => ({ day: sim.world.state.day, counts: HAND.map((h) => h.of(sim, sim.player)) });

/**
 * The hand: the nation's name, which opens its card, then each count with its change over the last
 * day when the day before was kept, and for a treasury running down into debt the day it reaches
 * the lenders' limit.
 */
export function handHtml(sim: Sim, before: Hand | null): string {
  const g = sim.world.geo, p = sim.player, now = handOf(sim);
  const yesterday = before && before.day === now.day - 1 ? before : null;
  const rows = HAND.map((h, i) => {
    const v = now.counts[i];
    if (v === null) return '';
    const money = (x: number) => (h.money ? `$${fmt(Math.abs(x))}` : fmt(Math.abs(x)));
    const was = yesterday?.counts[i] ?? null, d = was === null ? 0 : v - was;
    const steady = Math.abs(d) < (h.money ? 1e6 : 1);
    const change = was === null ? '' : steady ? 'steady' : `${d > 0 ? '+' : '−'}${money(d)} a day`;
    let limit = '';
    if (h.money && d < 0 && !steady) {
      const floor = -sim.params.debtTolerance * gdp0(g, p), days = Math.ceil((v - floor) / -d);
      if (v > floor && days <= 3 * 365) limit = `<i>lenders' limit by ${dateOf(now.day + days)}</i>`;
    }
    const grip = h.drag ? ` data-hand="${h.drag}" title="${HAND_TITLE[h.drag]}"` : '';
    const row = `<div class="hrow${h.drag ? ' grip' : ''}"${grip}><span>${h.label(v)}</span><span class="d">${change}</span><b>${money(v)}</b>${limit}</div>`;
    return h.money ? row + stepsHtml(sim, SETTING.militaryBudget) : row;
  });
  return `<button class="nation" data-nation title="Open your nation's card">${g.owners[p].name}</button>${rows.join('')}`;
}

const HAND_TITLE: Record<HandDrag, string> = {
  treasury: 'Drag onto another nation to give it money, or onto your own district to build there (keys 1 to 7 pick what)',
  reservists: `Drag onto one of your towns to raise a battalion of ${BATTALION} there`,
};

/**
 * A national setting's few steps, the one in force marked: the military budget against its peacetime
 * size, the tax rate around the nation's usual one, and relief as a share of output.
 */
const STEPS: Record<number, { readonly label: string; readonly values: (sim: Sim) => readonly number[]; readonly word: (sim: Sim, v: number) => string }> = {
  [SETTING.militaryBudget]: { label: 'Budget', values: (sim) => [0.5, 1, 2, 3].map((x) => x * baseMilitary(sim, sim.player)), word: (sim, v) => `×${round1(v / (baseMilitary(sim, sim.player) || 1))}` },
  [SETTING.taxRate]: { label: 'Tax', values: (sim) => { const t = sim.world.geo.revenueShare[sim.player]; return [t - 0.05, t, t + 0.05, t + 0.1].filter((x) => x > 0.01); }, word: (_, v) => `${Math.round(v * 100)}%` },
  [SETTING.relief]: { label: 'Relief', values: () => [0, 0.01, 0.02, 0.03], word: (_, v) => (v > 0 ? `${round1(v * 100)}%` : 'none') },
};

const round1 = (x: number) => String(Math.round(x * 10) / 10);

/** One setting's steps as a row of buttons; each press is a change order at that value. */
export function stepsHtml(sim: Sim, setting: number): string {
  const st = STEPS[setting], now = sim.world.state.setting[sim.player * SETTINGS + setting];
  const values = st.values(sim), near = values.reduce((a, v, i) => (Math.abs(v - now) < Math.abs(values[a] - now) ? i : a), 0);
  const on = Math.abs(values[near] - now) <= 1e-6 * Math.max(1, Math.abs(now)) ? near : -1;
  const buttons = values.map((v, i) => `<button class="${i === on ? 'on' : ''}" data-step="${setting}" data-value="${v}" aria-pressed="${i === on}">${st.word(sim, v)}</button>`);
  return `<div class="steps"><span>${st.label}</span>${buttons.join('')}${on < 0 ? `<i>now ${st.word(sim, now)}</i>` : ''}</div>`;
}

/** What the last month did to output and the treasury, and what has changed since the start, in plain words. */
function nationEconomy(sim: Sim): string {
  const s = sim.world.state, p = sim.player, l = p * LEDGER, L = s.ledger;
  if (s.day < 31) return '';
  const pc = (a: number, b: number) => (b > 0 ? (a / b - 1) * 100 : 0);
  const growth = pc(L[l + 1], L[l + 5]), month = L[l] - L[l + 2], lastMonth = pc(L[l + 1], L[l + 3]);
  const years = Math.max(1 / 12, (s.day - 1) / 365), yearly = L[l + 5] > 0 ? (Math.pow(L[l + 1] / L[l + 5], 1 / years) - 1) * 100 : 0;
  const mil = s.setting[p * SETTINGS + SETTING.militaryBudget] / (baseMilitary(sim, p) || 1);
  const lines = [
    `Output is $${fmt(L[l + 1] * 365)} a year, ${growth >= 0 ? 'up' : 'down'} ${Math.abs(growth).toFixed(1)}% since the start, ${yearly.toFixed(1)}% a year; ${lastMonth >= 0 ? 'up' : 'down'} ${Math.abs(lastMonth).toFixed(2)}% over the last month.`,
    `The treasury ${month >= 0 ? 'gained' : 'lost'} $${fmt(Math.abs(month))} last month, with taxes at ${pct(s.setting[p * SETTINGS + SETTING.taxRate])} of output and the military budget at ${mil.toFixed(1)} times its peacetime size.`,
  ];
  return `<p class="note">${lines.join(' ')}</p>`;
}

/**
 * What the arms works make with war money beyond the peacetime budget: whatever the army is furthest
 * short of, or one kind the player picks by its silhouette.
 */
function makesLine(sim: Sim): string {
  const g = sim.world.geo, p = sim.player, now = sim.world.state.makes[p], ink = OWNER_INK[g.owners[p].iso] ?? '#485866';
  const pick = (kind: number, inner: string, title: string) => `<button class="makechip${now === kind ? ' on' : ''}" data-make="${kind}" title="${title}" aria-pressed="${now === kind}">${inner}</button>`;
  const chips = [pick(-1, 'Most needed', 'Make whatever the army is furthest short of'),
    ...KIT_ROWS.map(([e, k, word]) => pick(e, kitSvg(k, ink), `Make ${word}${typesOf(g.owners[p].iso, e).length ? `: ${typesOf(g.owners[p].iso, e)[0]}` : ''}`))];
  return `<div class="build"><span>Arms works make</span>${chips.join('')}</div>`;
}

/** Statecraft chips: each good the nation sells abroad, or its whole market, to drag onto another nation to withhold or lift. */
function craftLine(sim: Sim): string {
  const g = sim.world.geo, p = sim.player, O = g.owners.length;
  if (!g.books[p]) return '';
  const chips: string[] = [];
  for (let k = 0; k < GOODS; k++) {
    let sold = 0;
    for (let b = 0; b < O; b++) if (b !== p) sold += sells(g, p, b, k);
    if (sold > 0) chips.push(`<button class="craftchip" data-craft="ban:${k}" title="Drag onto another nation to stop or resume selling it ${GOOD_DEFS[k].name.toLowerCase()}">${GOOD_DEFS[k].name}</button>`);
  }
  chips.push(`<button class="craftchip" data-craft="ban:${BOYCOTT}" title="Drag onto another nation to boycott its goods, or buy them again">Their goods</button>`);
  return `<div class="build"><span>Withhold</span>${chips.join('')}</div>`;
}

/** A nuclear power's warheads, to drag onto a rival's land to threaten it, or onto it again to withdraw. */
function warheadLine(sim: Sim): string {
  const n = sim.world.geo.warheads[sim.player];
  if (!(n > 0)) return '';
  return `<div class="build"><span>Nuclear weapons</span><button class="craftchip" data-craft="threat" title="Drag onto another nation to threaten it with nuclear use, or onto it again to withdraw the threat">${fmt(n)} warheads</button></div>`;
}

/** A national setting's label, at a slider's value: the tax rate, or the military budget against its peacetime size. */
export function settingLabel(setting: number, value: number): string {
  if (setting === SETTING.taxRate) return `Tax rate ${(value * 100).toFixed(0)}%`;
  if (setting === SETTING.relief) return value > 0 ? `Relief ${(value * 100).toFixed(1)}% of output` : 'No relief for households';
  return `Military budget ×${value.toFixed(1)}`;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

const chipCache = new Map<string, string>();
/** A glyph on a coloured disc as an image, the same mark the map draws. */
export function chip(glyph: Glyph, colour: string): string {
  const key = `${glyph}${colour}`;
  let url = chipCache.get(key);
  if (!url) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(32, 32, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    drawGlyph(ctx, glyph, 32, 32, 19);
    url = c.toDataURL();
    chipCache.set(key, url);
  }
  return `<img class="chip" src="${url}" alt="">`;
}

function head(icon: string, title: string, sub: string): string {
  return `<button class="close" aria-label="Close">×</button><div class="head">${icon}<div><h2>${title}</h2><div class="sub">${sub}</div></div></div>`;
}

function facts(list: readonly [string, string, string?][]): string {
  return `<div class="facts">${list.map(([k, v, cls]) => `<div><b class="${cls ?? ''}">${v}</b><span>${k}</span></div>`).join('')}</div>`;
}

/** Forces of one owner and kind over some regions, as the player's nation knows them, or null where it has never looked. */
function forceSeen(sim: Sim, regions: readonly number[], o: number, f: TallyKind): number | null {
  if (regions.every((r) => lastLook(sim.world, sim.player, r).how === LOOK.none)) return null;
  return regions.reduce((a, r) => a + believed(sim.world, sim.tally, sim.player, r, o, f), 0);
}

/** Names come from open datasets; keep them text. */
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Within this many degrees, a district counts as the place's surroundings (the engine lands lanes on district centres). */
const NEAR_DEG = 0.6;

/** The engine lanes that serve a place: those ending or starting in its district, else in districts close by. */
export function lanesAt(g: Geography, site: Site): number[] {
  const at = (r: number) => g.regions[r]?.kind === 'land';
  const own = g.lanes.filter((l) => l.via.length && (l.to === site.region || (at(l.from) && l.from === site.region)));
  if (own.length) return own.map((l) => l.id);
  const near = (t: number) => Math.hypot((g.regions[t].lon - site.lon) * 0.85, g.regions[t].lat - site.lat) < NEAR_DEG;
  return g.lanes.filter((l) => l.via.length && at(l.to) && near(l.to)).map((l) => l.id);
}

/** One line on what the place is, from its source's size measure. */
function describe(site: Site): string {
  switch (site.kind) {
    case 'city': return `${fmt(site.population)} people${site.seat === 'capital' ? ', the national capital' : site.seat === 'province' ? ', a provincial capital' : ''}.`;
    case 'port': return `A ${site.harbour} harbour.`;
    case 'power': return `${site.mw >= 1000 ? `${(site.mw / 1000).toFixed(1)} GW` : `${Math.round(site.mw)} MW`} of ${site.fuel}.`;
    case 'refinery': return site.bpd ? `${fmt(site.bpd)} barrels of crude a day.` : 'An oil refinery.';
    case 'lng_terminal': return `Receives about ${fmt(site.tonnes)} tonnes of LNG a year.`;
    case 'airport': return [
      site.military ? (site.class === 'base' ? 'A military air base' : `A ${site.class} airfield used by the military`) : `A ${site.class} civil airport`,
      site.runwayM ? `, longest runway ${(site.runwayM / 1000).toFixed(1)} km` : '',
      site.operator === 'USA' ? ', run by the United States' : '', '.',
    ].join('');
    case 'naval_base': return site.weight === 3 ? 'A fleet headquarters.' : site.weight === 2 ? 'A main naval base.' : 'A naval base.';
    case 'fab': return `Chip fabs making about ${Math.round(site.share * 100)}% of the nation's chips (guess).`;
  }
}

/** What the map knows of a place's district today, for its hover line: lights out, and people leaving. */
export interface PlaceNews { readonly dark: boolean; readonly leaving: string }

/**
 * The one line a place shows on hover: its name, what it is, and whether it works and why, as the
 * player's nation knows it. "Houshi power station · 4.2 GW of coal · wrecked, 8% left, struck 3 Feb".
 */
export function placeLine(sim: Sim, place: Place, struck: number | undefined, news: PlaceNews): string {
  const w = sim.world, g = w.geo, s = w.state, p = sim.player, site = place.site, r = site.region, holder = s.holder[r];
  const what = describe(site).replace(/\.$/, '');
  const parts = [site.name, what.charAt(0).toLowerCase() + what.slice(1)];
  if (place.kind === 'fab') {
    const met = sim.report().energyMet[r];
    if (p < 0 || holder === p) parts.push(met < WRECKED ? `idle, its district's energy ${Math.round(met * 100)}% met` : met < 0.95 ? `short of power, its district's energy ${Math.round(met * 100)}% met` : 'working');
    else if (news.dark) parts.push('idle: lights out around it');
    return parts.join(' · ');
  }
  if (place.siteId < 0) {
    if (news.dark) parts.push('lights out');
    if (news.leaving) parts.push(news.leaving);
    return parts.join(' · ');
  }
  const own = p < 0 || holder === p, x = g.sites[place.siteId], left = siteSeen(w, p, place.siteId), work = workSeen(w, p, place.siteId);
  const look = lastLook(w, p, r), known = own || look.how >= LOOK.strike;
  const when = struck !== undefined ? `, struck ${dateOf(struck).replace(/ \d{4}$/, '')}` : '';
  const short = own && x.kind === 'power' && x.good >= 0 ? sim.report().burnMet[r * GOODS + x.good] : 1;
  if (work < DONE) parts.push(`being built, ${own ? '' : 'about '}${Math.round(work * 100)}% done`);
  else if (!known) parts.push('condition unseen');
  else if (left < WRECKED) parts.push(`wrecked, ${Math.round(left * 100)}% left${when}`);
  else if (left < SITE_WHOLE) parts.push(`damaged, ${Math.round(left * 100)}% working${when}`);
  else if (short < WRECKED) parts.push(`idle for want of ${GOOD_DEFS[x.good].name.toLowerCase()}`);
  else parts.push('working');
  if (known && !own) parts[parts.length - 1] += ` (${seenWhen(look.how, s.day - look.day)})`;
  if (holder >= 0 && holder !== g.homeOwner[r]) parts.push(`held by ${g.owners[holder].name}`);
  return parts.join(' · ');
}

/** The panel for a real place: what it is, what it is doing now, and what the map now shows of it. */
export function placeHtml(sim: Sim, place: Place, source: SiteSource | undefined, lanes: readonly number[], whyFor: number): string {
  const w = sim.world, g = w.geo, s = w.state, rep = sim.report(), site = place.site, r = site.region, holder = s.holder[r], p = sim.player;
  const own = holder === p || p < 0, nation = holder >= 0 ? g.owners[holder].name : 'Unheld';
  const style = place.kind === 'city' ? { glyph: 'star' as Glyph, colour: '#1d2933', label: 'City' } : PLACE_STYLE[place.kind];
  const known = (x: number | null) => (x === null ? 'unseen' : `${own ? '' : '~'}${fmt(x)}`);
  const list: [string, string, string?][] = [];
  const based = g.regions.filter((t) => t.kind === 'land' && s.holder[t.id] === holder && (t.id === r || Math.hypot((t.lon - site.lon) * 0.85, t.lat - site.lat) < NEAR_DEG)).map((t) => t.id);
  const laneOpen = lanes.length ? lanes.reduce((a, l) => a + rep.laneOpen[l], 0) / lanes.length : 1;
  switch (place.kind) {
    case 'city': {
      list.push(['district people now', fmt(peopleIn(s, r))]);
      if (own && g.homeOwner[r] >= 0) list.push(['back the government', pct(shareOf(s, r, KIND.backing))]);
      list.push(['garrison', known(holder >= 0 ? forceSeen(sim, [r], holder, TALLY.troops) : null)]);
      break;
    }
    case 'port':
      list.push(['sea lanes in', `${lanes.length}`], ['shipping open', `${Math.round(laneOpen * 100)}%`, laneOpen < 0.6 ? 'bad' : laneOpen < 0.95 ? 'warn' : 'ok']);
      if (holder >= 0) list.push(['sailors alongside', known(forceSeen(sim, based, holder, TALLY.sailors))]);
      if (own) list.push(['district output', `$${fmt(rep.output[r] * 365)}/yr`]);
      break;
    case 'power':
    case 'refinery':
    case 'terminal':
    case 'airport': {
      if (own) {
        const cap = s.amount[cell(r, KIND.capacity)];
        list.push(['energy demand met', `${Math.round(rep.energyMet[r] * 100)}%`, rep.energyMet[r] < 0.85 ? 'warn' : 'ok']);
        list.push(['district output', `${Math.round(cap > 0 ? (rep.output[r] / cap) * 100 : 0)}%`]);
      } else list.push(['held by', nation]);
      break;
    }
    case 'airbase':
      list.push(['aircraft based', known(holder >= 0 ? forceSeen(sim, based, holder, TALLY.aircraft) : null)], ['reach', `${Math.round(sim.params.airRangeKm)} km`]);
      break;
    case 'navalbase':
      list.push(['sailors based', known(holder >= 0 ? forceSeen(sim, based, holder, TALLY.sailors) : null)], ['sea lanes in', `${lanes.length}`]);
      break;
  }
  const siteBlock = place.siteId >= 0 ? siteHtml(sim, place.siteId, whyFor) : '';
  const credit = source ? ` <span class="credit">${esc(source.name)}, ${esc(source.license || 'compiled by hand')}.</span>` : '';
  const header = head(chip(style.glyph, style.colour), esc(site.name), `${style.label} · ${nation}`) + `<p class="note">${place.siteId >= 0 && workSeen(w, sim.player, place.siteId) < DONE ? 'When finished: ' : ''}${describe(site)}${credit}</p>` +
    siteBlock + facts(list) + `<div class="section">District · ${g.regions[r].name}</div>`;
  // A site being built and its district's row share the work's cell; its why-chain opens once, under the site.
  return panelHtml(sim, r, siteBlock.includes('class="why"') ? -1 : whyFor, header);
}

/**
 * What an engine site is worth now: its condition (a row whose why-chain names what wrecked or
 * repaired it), what it carries, and for the player's own, what repairing it will take.
 */
function siteHtml(sim: Sim, id: number, whyFor: number): string {
  const w = sim.world, g = w.geo, s = w.state, P = sim.params, site = g.sites[id], r = site.region;
  const own = s.holder[r] === sim.player || sim.player < 0, left = siteSeen(w, sim.player, id), c = siteCell(g, id);
  const look = lastLook(w, sim.player, r), work = workSeen(w, sim.player, id);
  // A look taken today saw what the why-chain would explain, so it may be asked; an older one may not.
  const asks = own || (look.how >= LOOK.strike && look.day === s.day);
  if (work < DONE) {
    const kind = site.kind as SiteBuildKind, mine = buildRow(sim, r, kind, s.building[r * BUILDS + BUILD_KINDS.indexOf(kind)] >= 0 ? 'Being built' : 'Work stopped');
    const row: Row = own ? mine : { label: 'Being built', value: `about ${Math.round(work * 100)}%, ${seenWhen(look.how, s.day - look.day)}`, cell: asks ? mine.cell : undefined };
    return `<div class="row" data-cell="${row.cell ?? ''}"><span>${row.label}</span><span>${row.value}</span></div>${row.cell !== undefined && whyFor === row.cell ? whyHtml(why(w, sim.tally, P, sim.causes, sim.report(), sim.intents, row.cell)) : ''}`;
  }
  const value = own ? `${Math.round(left * 100)}%` : look.how >= LOOK.strike ? `about ${Math.round(left * 100)}%, ${seenWhen(look.how, s.day - look.day)}` : 'unseen';
  const cls = !own && look.how < LOOK.strike ? '' : left >= 0.9 ? 'ok' : left >= 0.5 ? 'warn' : 'bad';
  let html = `<div class="row" data-cell="${asks ? c : ''}"><span>Condition</span><span class="${cls}">${value}</span></div>`;
  if (whyFor === c) html += whyHtml(why(w, sim.tally, P, sim.causes, sim.report(), sim.intents, c));
  html += `<p class="note">${supplies(sim, id, own)}</p>`;
  if (own && left < 1 && s.holder[r] === g.homeOwner[r]) {
    const struck = sim.report().strikes.some((x) => x.site === id);
    const days = Math.ceil((1 - left) / P.repairPerDay), cost = (1 - left) * site.size * SITE_KINDS[site.kind].repairUsd.value;
    html += `<p class="note">${struck ? 'Repairs wait while it is under attack. ' : ''}Crews restore ${Math.round(P.repairPerDay * 1000) / 10}% a day: whole in about ${days} days, for $${fmt(cost)} more from the treasury.</p>`;
  }
  return html;
}

/** What a site carries, as a share of what it serves, and for the player's own, how that whole stands now. */
function supplies(sim: Sim, id: number, own: boolean): string {
  const [what, now] = carries(sim, id);
  return own ? `${what} ${now}` : what;
}

function carries(sim: Sim, id: number): [string, string] {
  const w = sim.world, g = w.geo, s = w.state, P = sim.params, rep = sim.report(), site = g.sites[id], r = site.region;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const place = g.regions[r].name, home = g.homeOwner[r], nation = home >= 0 ? g.owners[home].name : place;
  const sameKind = (test: (i: number) => boolean) => g.sites.reduce((a, x) => a + (x.kind === site.kind && test(x.region) ? siteSize(g, s, x) : 0), 0)
    + g.regions.reduce((a, x) => a + (test(x.id) ? restOf(g, x.id, site.kind) : 0), 0);
  const size = siteSize(g, s, site);
  switch (site.kind) {
    case 'power': {
      const net = rep.network[r] >= 0 ? rep.network[r] : r;
      const inNet = (x: number) => (rep.network[x] >= 0 ? rep.network[x] : x) === net;
      const grid = new Float64Array(g.regions.length), worst = new Int32Array(g.regions.length);
      gridShares(g, s, rep.network, rep.burnMet, grid, worst);
      const districts = g.regions.filter((x) => inNet(x.id)).length;
      const gw = (mw: number) => (mw >= 1000 ? `${(mw / 1000).toFixed(1)} GW` : `${Math.round(mw)} MW`);
      const total = sameKind(inNet), loss = powerLoss(P, grid[net]);
      return [`Gives ${pct(site.size / total)} of the generating capacity (${gw(site.size)} of ${gw(total)}) of the ${districts} district${districts === 1 ? '' : 's'} on its grid.`,
        `That grid has ${pct(grid[net])} of its capacity now${loss > 0.005 ? `, which costs them ${pct(loss)} of their output` : ''}.`];
    }
    case 'port': {
      const share = size / sameKind((x) => x === r), now = regionShare(g, s, r, 'port');
      const what = g.regions[r].ports > 0 ? `${place}'s port capacity, which lands troops and supplies fleets, and of the sea lanes into it` : `the sea lanes into ${place}`;
      return [`Carries ${pct(share)} of ${what}.`, `They run at ${pct(now)} now.`];
    }
    case 'refinery': {
      const shares = new Float64Array(g.owners.length), worst = new Int32Array(g.owners.length);
      nationShares(g, s, 'refinery', shares, worst);
      const share = site.size / sameKind((x) => g.homeOwner[x] === home), now = home >= 0 ? shares[home] : 1;
      return [`Refines ${pct(share)} of ${nation}'s crude into fuel.`, `${nation}'s refining runs at ${pct(now)} now; ${place} has ${daysOf(sim, r, GOOD.fuel)} of fuel left.`];
    }
    case 'terminal': {
      const share = site.size / sameKind((x) => g.homeOwner[x] === home), now = regionShare(g, s, r, 'terminal');
      return [`Lands ${pct(share)} of ${nation}'s LNG.`, `The terminals at ${place} run at ${pct(now)} now; ${place} has ${daysOf(sim, r, GOOD.gas)} of gas left.`];
    }
    case 'airbase': {
      const share = site.size / sameKind((x) => x === r), now = regionShare(g, s, r, 'airbase');
      return [`Holds ${pct(share)} of the airfields in ${place}. A strike on it also catches planes on the ground.`, `Air wings there fly ${pct(1 - P.sortieBase * (1 - now))} of their sorties now.`];
    }
    case 'navalbase': {
      const shares = new Float64Array(g.owners.length), worst = new Int32Array(g.owners.length);
      nationShares(g, s, 'navalbase', shares, worst);
      const share = site.size / sameKind((x) => g.homeOwner[x] === home), now = home >= 0 ? shares[home] : 1;
      return [`Holds ${pct(share)} of ${nation}'s naval base capacity.`, `That capacity is at ${pct(now)} now. Its ships recover to ${pct(1 - P.navalBaseNeed * (1 - now))} of the readiness their supply allows.`];
    }
  }
}

/** What dragging onto a site does, from where the player stands with its holder. */
export interface UnitPick {
  owner: number;
  arm: BadgeArm;
  regions: readonly number[];
  /** The command it was picked as, when the map shows whole commands; its garrisons behind the lines when it shows them so. */
  command?: { name: string; whole: boolean };
  /** The named formations it is, for the player's own and its allies'; none for forces known only by sightings. */
  forms: readonly number[];
  name: string;
  kit: Kit;
  echelon: string;
}

const SERVICE: Record<string, Record<BadgeArm, string>> = {
  CHN: { army: 'PLA Ground Force', fleet: 'PLA Navy', air: 'PLA Air Force' },
  TWN: { army: 'ROC Army', fleet: 'ROC Navy', air: 'ROC Air Force' },
  JPN: { army: 'JGSDF', fleet: 'JMSDF', air: 'JASDF' },
  KOR: { army: 'ROK Army', fleet: 'ROK Navy', air: 'ROK Air Force' },
  PRK: { army: 'KPA Ground Force', fleet: 'KPA Navy', air: 'KPA Air Force' },
  USA: { army: 'US Army', fleet: 'US Navy', air: 'US Air Force' },
};
export const ARM_WORD: Record<BadgeArm, string> = { army: 'troops', fleet: 'sailors', air: 'aircraft' };

/** The pieces of kit an army's card lists, each with its silhouette. */
const KIT_ROWS: readonly [EquipKind, Kit, string][] = [[EQUIP.armour, 'tank', KIT_WORD[EQUIP.armour]], [EQUIP.artillery, 'gun', KIT_WORD[EQUIP.artillery]], [EQUIP.airDefence, 'sam', KIT_WORD[EQUIP.airDefence]]];
/** A wing's card tells its sorties once its runways launch fewer than this share (guess: under 1% is repair noise). */
const SORTIES_TOLD = 0.99;
/** How many formations a card lists by name before it stops. */
const LISTED = 8;

/** The card for one formation, or a group of them: its name and parent, its strength and kit, what it is made of, and what dragging it does. */
export function unitHtml(sim: Sim, u: UnitPick, colour: string): string {
  const w = sim.world, g = w.geo, s = w.state, rep = sim.report(), p = sim.player, O = g.owners.length, f = s.forms;
  const mine = u.owner === p || p < 0, iso = g.owners[u.owner].iso, arm = ARM_FORCE[u.arm];
  const at = (r: number) => believed(w, sim.tally, p, r, u.owner, arm);
  const named = u.forms.length > 0;
  // A named formation's card follows it as it moves; a group seen from afar stays where it was seen.
  const regions = named ? [...new Set(u.forms.map((i) => f.region[i]))] : u.regions;
  const strength = named ? u.forms.reduce((a, i) => a + unitCount(g, s, i, arm), 0) : u.regions.reduce((a, r) => a + at(r), 0);
  const looks = regions.map((r) => lastLook(w, p, r));
  const exact = named || mine || s.stance[p * O + u.owner] === STANCE.ally || looks.every((l) => l.how === LOOK.own);
  const how = Math.min(...looks.map((l) => l.how)) as Look, age = s.day - Math.min(...looks.map((l) => l.day));
  const biggest = [...regions].sort((a, b) => at(b) - at(a))[0];
  const forming = u.forms.length === 1 && isForming(s, u.forms[0]) ? u.forms[0] : -1;
  const name = forming >= 0 ? formationName(g, f, forming) : u.name || (SERVICE[iso]?.[u.arm] ?? `${g.owners[u.owner].name} ${u.arm}`);
  const parent = u.forms.length === 1 ? formationParent(g, f, u.forms[0]) : '';
  const where = u.command ? (u.command.whole ? u.command.name : `${u.command.name}, behind the lines`) : regions.length > 1 ? `around ${g.regions[biggest].name}` : `at ${g.regions[biggest].name}`;
  const sub = [parent, mine ? where : `${g.owners[u.owner].name}, ${seenWhen(how, age)}`].filter(Boolean).join(' · ');
  const card = `<button class="close" aria-label="Close">×</button><div class="card${exact ? '' : ' ghost'}">${u.echelon ? `<div class="ech">${u.echelon}</div>` : ''}<h2>${name}</h2>`
    + `<div class="sub"><span class="sideline" style="background:${colour};border-color:${colour}"></span>${sub}</div>${named ? homeLine(sim, u.forms) : ''}</div>`;
  const list: [string, string, string?][] = [[ARM_WORD[u.arm], `${exact ? '' : '~'}${fmt(strength)}`]];
  if (named && u.arm === 'air') list.push(['people', fmt(u.forms.reduce((a, i) => a + peopleOf(g, s, i), 0))]);
  if (u.forms.length > 1) list.push(['formations', `${u.forms.length}`]);
  else if (regions.length > 1) list.push(['districts', `${regions.length}`]);
  if (forming >= 0) list.push([`reservists reported, all by ${dateOf(f.forming[forming] - 1)}`, `${fmt(peopleOf(g, s, forming))} of ${fmt(f.full[forming])}`]);
  if (mine) {
    const sup = Math.min(...regions.map((r) => rep.supplied[r * O + u.owner]));
    list.push(['supplied', `${Math.round(sup * 100)}%`, sup < 0.5 ? 'bad' : sup < 0.95 ? 'warn' : 'ok']);
    const meeting = named ? meetingWho(sim, u.owner, u.forms) : [];
    const rest = named ? restingOf(s, sim.intents) : null, resting = u.forms.find((i) => rest!.has(i));
    if (named && !meeting.length) {
      const people = u.forms.reduce((a, i) => a + peopleOf(g, s, i), 0);
      const ready = u.forms.reduce((a, i) => a + f.readiness[i] * peopleOf(g, s, i), 0) / Math.max(1, people);
      const it = resting === undefined ? null : rest!.get(resting)!, back = it && it.path.length > 1 ? `, then back to ${g.regions[it.path[0]].name}` : '';
      if (it) list.push([`ready, resting until ${Math.round(REST_BACK * 100)}%${back}`, `${Math.round(ready * 100)}%`, 'warn']);
      else if (ready < REST_BACK) list.push(['ready', `${Math.round(ready * 100)}%`, ready < 0.5 ? 'bad' : 'warn']);
    }
    if (meeting.length) {
      const people = u.forms.reduce((a, i) => a + peopleOf(g, s, i), 0);
      const ready = u.forms.reduce((a, i) => a + f.readiness[i] * peopleOf(g, s, i), 0) / Math.max(1, people);
      list.push([`ready, meeting ${meeting.map((x) => `${g.owners[x].name}'s patrols`).join(' and ')}`, `${Math.round(ready * 100)}%`, 'warn']);
    }
  }
  if (mine && named && u.arm === 'air') {
    // A wing flies as many sorties as its base's runways launch; the worst of its bases says why.
    const flies = (r: number) => 1 - sim.params.sortieBase * (1 - regionShare(g, s, r, 'airbase'));
    const worst = [...regions].sort((a, b) => flies(a) - flies(b))[0], now = flies(worst);
    if (now < SORTIES_TOLD) list.push([`sorties, ${g.regions[worst].name}'s runways cratered`, `${Math.round(now * 100)}%`, now < 0.5 ? 'bad' : 'warn']);
  }
  const by = [0, 0];
  for (const i of u.forms) by[f.posture[i]] += peopleOf(g, s, i);
  const posture = named && exact ? POSTURES[arm][by[1] > by[0] ? 1 : 0] : null;
  if (posture) list.push(['posture', posture]);
  const stores = (mine && named ? orderLine(sim, u.forms) : '') + (mine && named ? storesHtml(sim, u.forms, regions.length === 1 ? regions[0] : biggest, u.owner) : '');
  let kit = '';
  if (named && u.arm === 'army') {
    for (const [e, k, word] of KIT_ROWS) {
      const n = u.forms.reduce((a, i) => a + kitOf(g, s, i, e), 0);
      const types = typesOf(iso, e);
      if (n >= 1) kit += `<div class="kitrow">${kitSvg(k, colour)}<b>${fmt(n)}</b><span>${word}${types.length ? `<i>${types.join(', ')}</i>` : ''}</span></div>`;
    }
  }
  let parts = '';
  if (u.forms.length === 1) {
    const i = u.forms[0], fought = battlesOf(s, i);
    if (f.seasoned[i] >= 1) list.push(['days in battle', `${Math.round(f.seasoned[i])}`]);
    if (fought.length) parts = `<div class="section">Battles</div>${fought.slice(-LISTED).reverse().map((b) => `<div class="row"><span>${battleLine(sim, b, f.owner[i])}</span><span class="faint">${dateOf(b.ended >= 0 ? b.ended : b.started)}</span></div>`).join('')}`;
  }
  if (u.forms.length > 1) {
    const rows = [...u.forms].sort((a, b) => unitCount(g, s, b, arm) - unitCount(g, s, a, arm));
    parts = `<div class="section">Made up of</div>${rows.slice(0, LISTED).map((i) => `<div class="row" tabindex="0" data-form="${i}"><span>${formationName(g, f, i)}</span><span>${fmt(unitCount(g, s, i, arm))}</span></div>`).join('')}`
      + (rows.length > LISTED ? `<div class="row"><span class="faint">and ${rows.length - LISTED} more</span><span></span></div>` : '');
  }
  return card + facts(list) + stores + kit + parts;
}

/**
 * Where the formations are from and the people they have lost to the enemy, as the player's nation
 * knows them: "home Quanzhou · 212 lost". Losses show for its own, its allies' and its enemies' formations.
 */
function homeLine(sim: Sim, forms: readonly number[]): string {
  const g = sim.world.geo, s = sim.world.state, f = s.forms, p = sim.player, O = g.owners.length, o = f.owner[forms[0]];
  const homes = [...new Set(forms.map((i) => homeOf(g, f, i)))];
  const home = homes.length === 1 && homes[0] >= 0 ? `home ${g.regions[homes[0]].name}` : '';
  const lost = forms.reduce((a, i) => a + f.lost[i], 0), known = p < 0 || knowsLosses(s, O, p, o);
  const text = [home, known && lost >= 1 ? `${fmt(lost)} lost` : ''].filter(Boolean).join(' · ');
  return text ? `<div class="sub home">${text}</div>` : '';
}

/** The nations whose forces in o's waters today any of these formations meet. */
function meetingWho(sim: Sim, o: number, forms: readonly number[]): number[] {
  const { geo: g, state: s } = sim.world, out = new Set<number>();
  for (const x of sim.report().presence) if (x.on === o && x.met && meeters(g, s, sim.params, o, x.zone).some((i) => forms.includes(i))) out.add(x.by);
  return [...out];
}

/** Where its order has the formation, in a line: aboard which fleet, and what holds its troops up today. */
function orderLine(sim: Sim, forms: readonly number[]): string {
  const g = sim.world.geo, f = sim.world.state.forms, set = new Set(forms);
  const it = sim.intents.find((x) => x.status === 'moving' && x.forms.some((i) => set.has(i)));
  if (!it) return '';
  const ship = forms.find((i) => f.aboard[i] >= 0);
  const parts = [ship !== undefined ? `Aboard ${formationName(g, f, f.aboard[ship])}` : '', it.stall ? capital(stallText(g, it.stall)) : ''].filter(Boolean);
  return parts.length ? `<div class="supplies">${parts.join('. ')}.</div>` : '';
}

/**
 * What formations carry: days of food at today's eating and of fuel at a fighting pace in their own
 * stores, the rounds in their magazines, and where the stores refill from: their own district, on
 * enemy ground the friendly one behind it, or nowhere when they are cut off.
 */
function storesHtml(sim: Sim, forms: readonly number[], r: number, o: number): string {
  const w = sim.world, g = w.geo, s = w.state, P = sim.params, src = sourceOf(g, s, r, o);
  const sum = (x: (i: number) => number) => forms.reduce((a, i) => a + x(i), 0);
  const days = (k: FormKind, need: number) => (need > 0 ? sum((i) => s.amount[formCell(g, i, k)]) / need : Infinity);
  const food = days(FORM.food, sum((i) => foodNeed(g, s, P, i))), fuel = days(FORM.fuel, sum((i) => fuelNeed(g, s, P, i)));
  const left = (d: number, what: string) => {
    const cls = d < 3 ? 'bad' : d < 0.6 * P.storeDays ? 'warn' : '';
    return `<span class="${cls}">${!Number.isFinite(d) ? 'no need of' : d < 1 ? 'under a day of' : `${Math.round(d)} days of`} ${what}</span>`;
  };
  const rounds = ([[FORM.missiles, 'missiles'], [FORM.interceptors, 'interceptors']] as const)
    .map(([k, word]) => [sum((i) => s.amount[formCell(g, i, k)]), word] as const).filter(([n]) => n >= 1).map(([n, word]) => `${fmt(n)} ${word}`);
  const from = src < 0 ? 'Cut off: no friendly ground behind it to refill from.' : `Refills from ${src === r ? 'the district it stands in' : `${g.regions[src].name} behind it`}.`;
  return `<div class="supplies${src < 0 ? ' bad' : ''}">Carries ${left(food, 'food')} and ${left(fuel, 'fuel in battle')}${rounds.length ? `, ${rounds.join(' and ')}` : ''}. ${from}</div>`;
}

/** One battle as a formation's history reads it, from its own side. */
function battleLine(sim: Sim, b: Battle, owner: number): string {
  const s = sim.world.state, place = sim.world.geo.regions[b.region].name, side = sideOf(s, sim.world.geo.owners.length, b, owner);
  if (b.outcome === 'fighting') return `Fighting at ${place}`;
  return side === 0 ? (b.outcome === 'taken' ? `Took ${place}` : `Beaten off at ${place}`) : b.outcome === 'taken' ? `Lost ${place}` : `Held ${place}`;
}

/** Odds as a person says them: "3 to 2 in your favour", whole numbers to one from two to one up. */
export function oddsText(mine: number, theirs: number): string {
  if (theirs <= 0) return 'nothing left against you';
  if (mine <= 0) return 'nothing left on your side';
  const r = mine / theirs, hi = Math.max(r, 1 / r);
  if (hi < 1.12) return 'even';
  const near = ODDS.reduce((a, b) => (Math.abs(b[0] / b[1] - hi) < Math.abs(a[0] / a[1] - hi) ? b : a));
  const words = hi > 5.5 ? 'more than 5 to 1' : hi >= 1.85 ? `${Math.round(hi)} to 1` : `${near[0]} to ${near[1]}`;
  return `${words} ${r > 1 ? 'in your favour' : 'against you'}`;
}
const ODDS: readonly [number, number][] = [[5, 4], [4, 3], [3, 2], [5, 3]];

/** The player's live battles, largest first, with each side's strength on its last day. */
function battlesBySize(sim: Sim): { b: Battle; st: [number, number] }[] {
  return liveBattles(sim.world.state, sim.world.geo.owners.length, sim.player).map((b) => ({ b, st: strengths(b) })).sort((x, y) => y.st[0] + y.st[1] - (x.st[0] + x.st[1]));
}

/** The battle the margin's card shows: the one last picked while it goes on, else the largest. */
export function cardBattle(sim: Sim, picked: number): Battle | null {
  const live = battlesBySize(sim);
  return live.find((x) => x.b.id === picked)?.b ?? live[0]?.b ?? null;
}

/**
 * The player's battles: one card, for the battle last picked or else the largest, with where, how
 * long, each side's troops and strength, the odds, the last moment and the two calls; every other
 * battle as one line that picks it.
 */
export function battlesHtml(sim: Sim, picked: number): string {
  const g = sim.world.geo, s = sim.world.state, p = sim.player, O = g.owners.length;
  const live = battlesBySize(sim);
  if (!live.length) return '';
  const first = Math.max(0, live.findIndex((x) => x.b.id === picked));
  // Troops on land, sailors at sea.
  const troops = (b: Battle, side: 0 | 1) => {
    const kind = g.regions[b.region].kind === 'sea' ? TALLY.sailors : TALLY.troops;
    let n = 0;
    for (let o = 0; o < O; o++) if (friendly(s, O, o, b.sides[side])) n += forcesAt(sim.tally, O, b.region, o, kind);
    return n;
  };
  // The heavy kit each side has in the fight, as silhouettes with counts; none at sea.
  const kit = (b: Battle, side: 0 | 1, ink: string) => {
    if (g.regions[b.region].kind === 'sea') return '';
    return KIT_ROWS.map(([e, k, words]) => {
      let n = 0;
      for (let o = 0; o < O; o++) if (friendly(s, O, o, b.sides[side])) n += kitAt(sim.tally, O, b.region, o, e);
      return n >= 1 ? `<span title="${words}">${kitSvg(k, ink)}${fmt(n)}</span>` : '';
    }).join('');
  };
  const card = ({ b, st }: (typeof live)[number]) => {
    const me = sideOf(s, O, b, p), them = (1 - me) as 0 | 1, share = st[0] + st[1] > 0 ? st[me] / (st[0] + st[1]) : 0.5;
    const inkOf = (side: 0 | 1) => OWNER_INK[g.owners[b.sides[side]].iso] ?? '#485866';
    const last = b.beats[b.beats.length - 1];
    const reserves = reservesFor(g, s, sim.tally, p, b.region).reduce((a, v) => a + forcesAt(sim.tally, O, v, p, TALLY.troops), 0);
    const out = wayOut(g, s, sim.tally, sim.params, b.region, p);
    const back = !out ? 'No way off the field: beaten here, they would surrender' : out.fleet < 0 ? `Fall back to ${g.regions[out.to].name}` : `Re-embark onto ${formationName(g, s.forms, out.fleet)} and sail home`;
    return `<div class="battle" data-battle="${b.id}"><div class="head"><span class="k">Battle · day ${s.day - b.started + 1}</span><button class="v" data-zoom="${b.region}">${g.regions[b.region].name}</button></div>`
      + `<div class="bar"><i style="width:${(share * 100).toFixed(1)}%;background:${inkOf(me)}"></i><i style="background:${inkOf(them)}"></i></div>`
      + `<div class="sides"><span>${g.owners[b.sides[me]].name} ${fmt(troops(b, me))}</span><span>${fmt(troops(b, them))} ${g.owners[b.sides[them]].name}</span></div>`
      + `<div class="kitrow"><span>${kit(b, me, inkOf(me))}</span><span>${kit(b, them, inkOf(them))}</span></div>`
      + `<div class="odds">Odds ${oddsText(st[me], st[them])}</div>${last ? `<div class="beat">${beatText(sim.world, sim.player, b, last)}</div>` : ''}`
      + `<div class="calls"><button data-commit="${b.id}"${reserves >= 1 ? '' : ' disabled'} title="${reserves >= 1 ? 'Send your troops from the quiet districts next to it' : 'No quiet district of yours next to it has troops'}">Commit reserve${reserves >= 1 ? ` · ${fmt(reserves)}` : ''}</button>`
      + `<button data-pullback="${b.id}"${out ? '' : ' disabled'} title="${back}">Pull back</button></div></div>`;
  };
  const line = ({ b, st }: (typeof live)[number]) => {
    const me = sideOf(s, O, b, p);
    return `<button class="bline" data-pick="${b.id}"><b>${g.regions[b.region].name}</b> · day ${s.day - b.started + 1} · ${oddsText(st[me], st[1 - me])}</button>`;
  };
  return card(live[first]) + live.filter((_, i) => i !== first).map(line).join('');
}

/** Peace offered to the player, one line each with its answer. */
export function offersHtml(sim: Sim): string {
  const g = sim.world.geo, s = sim.world.state, p = sim.player, O = g.owners.length;
  let html = '';
  for (let b = 0; b < O; b++) {
    if (b !== p && s.offers[b * O + p] === 1 && s.stance[p * O + b] === STANCE.war) html += `<div class="offer"><span>${g.owners[b].name} offers peace on current lines.</span><button data-peace="${b}">Accept peace</button></div>`;
  }
  return html;
}

/** A small pennant in a nation's ink: the player's will, dragged onto the map to set an aim. */
export const flagSvg = (ink: string) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 14.5V1.8" stroke="${ink}" stroke-width="1.3" fill="none"/><path d="M4 2h9l-2.4 3.2L13 8.4H4z" fill="${ink}"/></svg>`;

const AIM_WORD: Record<AimVerb, string> = { take: 'Take', protect: 'Protect' };

/** The aim strip: what the nation aims at, then each obstacle as a number and the plain words for it. */
export function aimHtml(sim: Sim, aim: Aim): string {
  const g = sim.world.geo, s = sim.world.state, place = g.regions[aim.at].name, holder = s.holder[aim.at];
  const seen = (age: number) => (age < 0 ? ', never seen' : age > 1 ? `, seen ${age} days ago` : '');
  const ob = (n: string, w: string) => `<div class="ob"><span class="n">${n}</span><span class="w">${w}</span></div>`;
  const parts = obstacles(sim.world, sim.tally, sim.params, sim.player, aim, sim.report(), sim.intents).map((o) => {
    switch (o.key) {
      case 'defenders': return ob(o.age < 0 ? '?' : fmt(o.value), `${holder >= 0 ? g.owners[holder].name : 'Enemy'} troops in and around ${place}${seen(o.age)}. ${o.overland ? `Yours next to it: ${fmt(o.against)}` : `Your ships in reach land ${fmt(o.against)} at a time`}`);
      case 'warships': return ob(o.age < 0 ? '?' : fmt(o.value), `sailors on their warships off it${seen(o.age)}. Yours there: ${fmt(o.against)}`);
      case 'airDefence': return ob(o.age < 0 ? '?' : fmt(o.value), aim.verb === 'take' ? `air defence launchers guard it${seen(o.age)}` : 'of your air defence launchers cover it');
      case 'threat': return ob(o.age < 0 ? '?' : fmt(o.value), `foreign troops within a crossing of it${seen(o.age)}. Yours there: ${fmt(o.against)}`);
      case 'weather': return ob(`${o.value >= 366 ? '365+' : o.value} days`, o.open ? 'until the crossing window closes' : 'until the crossing window opens');
      case 'backing': return ob(`${Math.round(o.value * 100)}%`, 'of your people back the government');
      case 'sky': {
        const share = o.ours / Math.max(o.ours + o.theirs, 1e-9), hold = sim.params.skyHold, over = g.regions[o.over];
        const who = o.ours + o.theirs <= 0 ? 'Empty' : share >= hold ? 'Yours' : share <= 1 - hold ? 'Theirs' : 'Contested';
        const odds = o.ours + o.theirs <= 0 ? 'nobody flies there' : o.theirs <= 0 ? 'none of theirs seen' : o.ours <= 0 ? 'none of yours there' : oddsText(o.ours, o.theirs).replace(/ (in your favour|against you)$/, who === 'Contested' ? ' $1' : '');
        return ob(who, `air over ${over.kind === 'sea' ? 'the ' : ''}${over.name}, ${odds}, as seen`);
      }
    }
  });
  return `<button class="close" aria-label="Drop the aim">×</button><div class="lead"><span class="k">Your aim</span><span class="v">${AIM_WORD[aim.verb]} ${place}</span></div>${parts.join('')}`;
}
