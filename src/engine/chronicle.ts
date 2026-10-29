// The chronicle: every moment the player's nation knows of, written down as one plain line on the
// day it happens, kept in the state so a saved game keeps its story. Wars, entries, warnings, peace
// and fallen governments are momentous: the margin inks the newest in as its headline and the clock
// slows. Each line names a place and, where one tells it, the why-chain of the number behind it as
// it stood that day.
// The lines say what is true and never what to do.

import type { DayReport, PressureWord, QuarantineWord, StepWord, Word } from './report';
import { watersOf } from './laws/shared';
import { dreadOf } from './laws/change';
import type { Intent } from './orders';
import type { Params } from './rules';
import type { Causes } from './reactions';
import { why as explain } from './why';
import { believed, gathering, sight, skyPartners, skySeen, type RivalSeen } from './knowledge';
import { claims } from './aims';
import { sayReasons } from './will/stakes';
import { TALLY, forcesAt, formationName, formationsAt, peopleOf, type Tally } from './formations';
import { liveBattles, sideOf, type Battle, type Beat } from './battles';
import { national } from './beliefs';
import { BUILD_DEFS, aBuild, buildWord } from './build';
import { typesOf } from './arsenal';
import { GOOD_DEFS } from './goods';
import { BANS, BOYCOTT, banAt, grievance, quarantined } from './statecraft';
import { WHY } from './will/will';
import { COMMIT, EQUIP, EQUIP_KINDS, FORM, FOOTING, KIND, SETTING, SETTINGS, STANCE, cap, cell, formCell, seatHolder, type BuildKind, type EquipKind, type Geography, type State, type World } from './world';

export interface Line {
  readonly day: number;
  readonly text: string;
  /** Momentous: inked in as the headline, and the clock slows. */
  readonly big: boolean;
  /** The region it happened in, or -1. */
  readonly at: number;
  /** The why-chain of the number behind it, as it stood when the line was written; empty when the line is its own reason. */
  readonly why: readonly string[];
}

export interface Chronicle {
  readonly lines: Line[];
  /** Heavy equipment the player's arms works made since the month began, by kind, told on the 1st. */
  readonly made: Float64Array;
  /** Per region, the side the player was last told holds its sky (the player, an enemy, or -1), and today's candidate to replace it. */
  readonly sky: Int16Array;
  readonly skyNext: Int16Array;
}

/** guess: a long war writes a few thousand lines a year; the oldest go past this many, to keep a save small. */
const MAX_LINES = 1500;

export const createChronicle = (regions: number): Chronicle => ({ lines: [], made: new Float64Array(EQUIP_KINDS), sky: new Int16Array(regions).fill(-1), skyNext: new Int16Array(regions).fill(-1) });

/** The player's ties to every nation, as they stood before an order or a day: what a change is measured from. */
export interface Ties { readonly stance: Int8Array; readonly offers: Uint8Array; readonly cut: Uint8Array; readonly bans: Uint8Array }

export function tiesOf(w: World, p: number): Ties | null {
  if (p < 0) return null;
  const s = w.state, O = w.geo.owners.length;
  return {
    stance: s.stance.slice(p * O, p * O + O),
    offers: Uint8Array.from({ length: O }, (_, b) => s.offers[b * O + p]),
    cut: Uint8Array.from({ length: O }, (_, b) => s.embargo[b * O + p]),
    bans: Uint8Array.from({ length: O * BANS }, (_, i) => s.ban[banAt(O, Math.floor(i / BANS), p, i % BANS)]),
  };
}

/** A line dated `day`: the day it happened, which for the step's own lines is the day the step played. */
function write(s: State, day: number, text: string, big: boolean, at = -1, why: readonly string[] = []) {
  const lines = s.chronicle.lines;
  lines.push({ day, text: cap(text), big, at, why });
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
}

/** A formation's people cell while it lives, for a line whose why-chain follows it. */
const formWhy = (g: Geography, s: State, [i, gen]: readonly [number, number]) => (i >= 0 && s.forms.alive[i] && s.forms.gen[i] === gen ? formCell(g, i, FORM.people) : -1);

/** What a look over r found, as the player's nation now sees it, and what it cost: "A reconnaissance flight over Zhangpingxian counted about 120k China troops." */
function lookWords(w: World, t: Tally, p: number, r: number, cost: string): string {
  const g = w.geo, O = g.owners.length, found: string[] = [];
  for (let b = 0; b < O; b++) {
    if (b === p) continue;
    const troops = believed(w, t, p, r, b, TALLY.troops), sailors = believed(w, t, p, r, b, TALLY.sailors);
    if (troops + sailors >= 1) found.push(`${forcesWords({ troops, sailors })} of ${g.owners[b].the}`);
  }
  return `A reconnaissance flight over ${g.regions[r].name} counted ${found.length ? `about ${found.join(' and ')}` : 'no foreign forces'}${cost ? `; ${cost}` : ''}.`;
}

/**
 * What changed in the player's ties since `before`: wars begun and ended, peace offered, trade cut and
 * goods withheld. A nation that entered a war under way speaks for itself in `words`.
 */
export function tellTies(w: World, p: number, before: Ties | null, words: readonly Word[] = [], day = w.state.day) {
  if (!before) return;
  const g = w.geo, s = w.state, O = g.owners.length;
  const capital = (b: number) => g.capital[b];
  for (let b = 0; b < O; b++) {
    if (b === p) continue;
    const name = g.owners[b].the;
    if (s.offers[b * O + p] === 1 && !before.offers[b]) write(s, day, `${name} offers peace on current lines.`, true, capital(b));
    const stance = s.stance[p * O + b];
    if (stance !== before.stance[b]) {
      if (stance === STANCE.war) {
        const spoke = words.some((x) => x.kind === 'enter' && x.owner === b);
        if (s.started[b * O + p]) write(s, day, atWarWords(g, b, p), true, capital(b));
        else if (s.started[p * O + b]) write(s, day, `War with ${name}.`, true, capital(b));
        else if (!spoke) write(s, day, `${name} is at war with you too.`, true, capital(b));
      } else if (before.stance[b] === STANCE.war) write(s, day, `Peace with ${name}.`, true, capital(b));
    }
    const cut = s.embargo[b * O + p];
    if (cut !== before.cut[b]) write(s, day, cut ? `${name} stopped trading with you.` : `${name} trades with you again.`, false, capital(b));
    for (let k = 0; k < BANS; k++) {
      const now = s.ban[banAt(O, b, p, k)];
      if (now === before.bans[b * BANS + k]) continue;
      const thing = k === BOYCOTT ? 'your goods' : GOOD_DEFS[k].name.toLowerCase();
      const over = grievance(g, s, b, p, 'ban'), q = over === 'quarantine' ? quarantined(g, s, b, p) : -1;
      const why = over === 'quarantine' ? ` over your quarantine${q === b ? '' : ` of ${g.owners[q].the}`}` : over === 'ban' ? ' over your ban' : '';
      const feel = `${why}; ${Math.round(s.favour[b * O + p] * 100)}% of its people view you favourably`;
      write(s, day, now ? (k === BOYCOTT ? `${name} boycotts your goods${feel}.` : `${name} stops selling you ${thing}${feel}.`) : (k === BOYCOTT ? `${name} buys your goods again.` : `${name} sells you ${thing} again.`), false, capital(b));
    }
  }
}

/** Yesterday's places where the player's troops stood cut off out of battle, to tell only fresh ones. */
export function cutOff(w: World, t: Tally, rep: DayReport, p: number): Set<number> {
  const g = w.geo, O = g.owners.length, out = new Set<number>();
  if (p < 0) return out;
  const fighting = new Set(rep.battles.map((b) => b.region));
  for (let r = 0; r < g.regions.length; r++) if (forcesAt(t, O, r, p, TALLY.troops) >= 100 && rep.supplied[r * O + p] < 0.5 && !fighting.has(r)) out.add(r);
  return out;
}

/** The day's moments as the player's nation knows them, after its step; p < 0 watches the whole world. */
export function tellDay(w: World, t: Tally, P: Params, causes: Causes, intents: readonly Intent[], rep: DayReport, p: number, before: Ties | null, short: Set<number>) {
  const g = w.geo, s = w.state, O = g.owners.length, today = s.day - 1;
  const chain = (c: number) => (c < 0 ? [] : explain(w, t, P, causes, rep, intents, c).map((x) => cap(x.text)));
  tellTies(w, p, before, rep.words, today);
  for (const word of rep.words) {
    const text = sayWord(w, t, word, p);
    if (!text) continue;
    // Momentous for the player: what is said to it, an entry beside it, and a warning given over a gathering against its land.
    const onYou = word.kind === 'enter' ? word.beside === p : word.kind === 'footing' && word.footing !== FOOTING.calm && (word.seen?.for === p || (word.why === WHY.quarantine && quarantined(g, s, word.owner, word.toward) === p));
    // A nuclear threat is public and momentous for every nation.
    const big = word.kind !== 'pressure' && word.kind !== 'quarantine' && (word.toward === p || onYou || (word.kind === 'footing' && word.footing === FOOTING.threat));
    write(s, today, text, big, word.kind === 'footing' && word.seen ? word.seen.from : word.kind === 'step' ? (word.rung === 'press' && word.to === 'floor' ? word.from : g.capital[word.toward]) : word.kind === 'requisition' ? word.at : word.kind === 'pressure' ? pressedZone(g, s, word.owner, word.toward)
      : word.kind === 'quarantine' || (word.kind === 'footing' && word.footing === FOOTING.quarantine) ? g.capital[word.toward] : g.capital[word.owner]);
  }
  if (p >= 0) {
    const fresh = [...cutOff(w, t, rep, p)].filter((r) => !short.has(r));
    if (fresh.length) write(s, today, `Your troops at ${fresh.slice(0, 3).map((r) => g.regions[r].name).join(', ')}${fresh.length > 3 ? ` and ${fresh.length - 3} more` : ''} are out of supply: their own stores are spent and food and fuel are not getting through.`, false, fresh[0]);
    for (const b of liveBattles(s, O, p)) {
      if (b.started === today) write(s, today, battleWords(w, intents, b, p), b.sides.includes(p), b.region, chain(formWhy(g, s, lead(g, s, b, p))));
      // A surrender is told below from the day's report, with its prisoners and the formations given up.
      for (const beat of b.beats) if (beat.day === today && beat.kind !== 'surrender') write(s, today, beatText(w, p, b, beat), false, b.region, chain(formWhy(g, s, beat.form)));
    }
    for (const b of s.battles) {
      if (b.ended !== today || b.outcome !== 'held' || sideOf(s, O, b, p) !== 1) continue;
      write(s, today, `Held ${g.regions[b.region].name}: ${g.owners[b.sides[0]].whose} attack was beaten off after ${b.ended - b.started} days.`, false, b.region);
    }
  }
  if (p >= 0) tellRaids(w, rep, p, today);
  if (p >= 0) tellSky(w, t, P, intents, rep, p, today);
  for (const it of rep.ended) {
    if (it.owner !== p || it.origin !== 'will') continue;
    const place = g.regions[it.to].name;
    const text = it.status === 'impossible' ? `The order to ${it.verb} ${place} ended: ${it.reason}.`
      : it.status === 'arrived' && it.verb === 'fly' ? lookWords(w, t, p, it.to, it.reason)
        : it.status === 'arrived' && it.verb !== 'take' && g.regions[it.to].kind === 'land' ? (it.verb === 'give' ? `The gift reached ${place}.` : `Forces arrived at ${place}.`) : '';
    // One drag sends an order from each region of its badge: each way they end is told once.
    const issued = intents.find((x) => x.id === it.id)?.issuedDay ?? s.day;
    if (text && !s.chronicle.lines.some((l) => l.day >= issued && l.text === text)) write(s, today, text, false, it.to);
  }
  for (const ev of rep.politics) {
    const mine = ev.owner === p, name = g.owners[ev.owner].the, whose = g.owners[ev.owner].whose;
    const atWar = s.stance.subarray(ev.owner * O, ev.owner * O + O).includes(STANCE.war);
    const after = atWar ? ` The new government offers peace to ${mine ? 'every enemy' : 'its enemies'}.` : '';
    const backing = () => `${Math.round(national(g, s, ev.owner, KIND.backing) * 100)}%`;
    const text = {
      held: mine ? 'Your government won the election.' : `${name} held its election; the government stays.`,
      lost: `${mine ? 'Your' : whose} government lost the election.${after}`,
      postponed: `${mine ? 'Your' : whose} election is put off while enemies hold ${mine ? 'your' : 'its'} land.`,
      toppled: `${mine ? 'Your' : whose} government fell: ${mine ? 'your' : 'its'} people turned against it.${after}`,
      coup: `${mine ? 'Your' : whose} generals removed the government over a war ${mine ? 'your' : 'its'} people no longer back.${after}`,
      capital: `${mine ? 'Your' : whose} capital has fallen. The nation is shaken.`,
      protests: `Protests and strikes spread in ${mine ? 'your nation' : name}: only ${backing()} back the government.`,
      calm: `Protests die down in ${mine ? 'your nation' : name}: ${backing()} back the government again.`,
    }[ev.kind];
    const enemy = p >= 0 && s.stance[p * O + ev.owner] === STANCE.war;
    const big = (mine && ev.kind !== 'protests' && ev.kind !== 'calm') || (enemy && ev.kind !== 'held' && ev.kind !== 'postponed' && ev.kind !== 'calm' && ev.kind !== 'protests');
    const seat = g.capital[ev.owner];
    write(s, today, text, big, seat, chain(seat >= 0 ? cell(seat, KIND.backing) : -1));
  }
  for (const ev of rep.builds) {
    if (ev.owner !== p) continue;
    const place = g.regions[ev.region].name;
    write(s, today, ev.done ? `The ${ev.kind === 'arms' ? 'new arms works' : buildWord(ev.kind)} at ${place} ${ev.kind === 'arms' ? 'are' : 'is'} open: ${worksAdd(P, ev.kind, 1)}.` : `Work on ${aBuild(ev.kind)} at ${place} stopped: the ground was lost.`, false, ev.region);
  }
  // A side's surrender at a place is told once: its stragglers giving up there the days straight after make no new line.
  const gaveUp = (e: (typeof rep.surrenders)[number], day: number) => s.battles.some((b) => b.region === e.region && b.beats.some((x) => x.kind === 'surrender' && x.day === day && x.side === sideOf(s, O, b, e.owner)));
  for (const e of rep.surrenders) {
    if (p >= 0 && e.owner !== p && e.by !== p) continue;
    if (gaveUp(e, today - 1)) continue;
    write(s, today, `${e.owner === p ? 'Your' : g.owners[e.owner].whose} ${names(e.names)} surrendered at ${g.regions[e.region].name}: ${fmt(e.prisoners)} taken prisoner by ${e.by === p ? 'your forces' : g.owners[e.by].the}, their kit abandoned.`, false, e.region);
  }
  for (const e of rep.evacuations) {
    if (p >= 0 && e.owner !== p) continue;
    write(s, today, `Beaten at ${g.regions[e.region].name}, ${fmt(e.people)} ${e.owner === p ? 'of your troops' : `${g.owners[e.owner].the} troops`} went aboard ${formationName(g, s.forms, e.fleet)} to sail home.`, false, e.region, chain(e.forms.length ? formCell(g, e.forms[0], FORM.people) : -1));
  }
  let seen: Uint8Array | null = null;
  for (const c of rep.captures) {
    const ours = p < 0 || c.from === p || c.to === p;
    if (!ours && !(seen ??= sight(w, t, p))[c.region]) continue;
    write(s, today, `${g.regions[c.region].name} taken by ${c.to === p ? 'you' : g.owners[c.to].the}${c.from >= 0 ? ` from ${c.from === p ? 'you' : g.owners[c.from].the}` : ''}.`, ours, c.region);
  }
  if (p >= 0) {
    for (let e = 0; e < EQUIP_KINDS; e++) s.chronicle.made[e] += rep.made[p * EQUIP_KINDS + e];
    if (new Date(Date.UTC(2025, 0, 1 + s.day)).getUTCDate() === 1) {
      const base = (g.owners[p].facts.militaryUsd?.value ?? 0) / 365;
      const text = deliveredText(g.owners[p].iso, s.chronicle.made, s.setting[p * SETTINGS + SETTING.militaryBudget] > base * 1.01);
      if (text) write(s, today, text, false, -1, chain(cell(seatHolder(g, p), KIND.money)));
      s.chronicle.made.fill(0);
    }
  }
}

/** Share of the aircraft a raid flew in a day whose loss is told. A guess. */
const RAID_LOSS_TOLD = 0.03;

/**
 * The day's raids the player flew or suffered, by target: a heavy day's losses, split between fighters
 * and launchers, the aircraft caught on the ground at its air bases, and the first day a place's air
 * defence had no interceptors left to fire.
 */
function tellRaids(w: World, rep: DayReport, p: number, today: number) {
  const g = w.geo, s = w.state;
  const days = new Map<string, { owner: number; to: number; planes: number; fighters: number; launchers: number; dry: boolean; caught: number }>();
  for (const x of rep.strikes) {
    if (x.owner !== p && s.holder[x.to] !== p) continue;
    const key = `${x.owner},${x.to}`, d = days.get(key) ?? { owner: x.owner, to: x.to, planes: 0, fighters: 0, launchers: 0, dry: false, caught: 0 };
    d.planes += x.planes;
    d.caught += x.caught;
    d.fighters += x.byFighters;
    d.launchers += x.byLaunchers;
    d.dry ||= x.dry;
    days.set(key, d);
  }
  for (const d of days.values()) {
    const place = g.regions[d.to].name, lost = Math.round(d.fighters + d.launchers);
    if (lost >= 1 && lost > RAID_LOSS_TOLD * d.planes) {
      const split = `${fmt(Math.round(d.fighters))} to fighters, ${fmt(Math.round(d.launchers))} to air defence`;
      write(s, today, d.owner === p ? `Your raid on ${place} lost ${fmt(lost)} of ${fmt(Math.round(d.planes))} aircraft: ${split}.`
        : `${g.owners[d.owner].whose} raid on ${place} lost ${fmt(lost)} of ${fmt(Math.round(d.planes))} aircraft: ${split}.`, false, d.to);
    }
    if (d.caught >= 1) write(s, today, `${fmt(Math.round(d.caught))} aircraft destroyed on the ground at ${place}.`, false, d.to);
    const dry = `${place}'s air defence fired its last interceptors.`;
    if (d.dry && !s.chronicle.lines.some((l) => l.text === dry)) write(s, today, dry, s.holder[d.to] === p, d.to);
  }
}

/** A sky neither side holds, in Chronicle.sky: fought over today, with neither at `skyHold`. */
const CONTESTED = -2;

/**
 * A sea zone's sky changing hands, as the player's nation sees it: told as a headline once the new
 * holder has held it two days running, so a sky won and lost from one day to the next says nothing.
 * A held sky that turns contested for two days is told too, naming the two sides fighting for it. A
 * joint sky names every nation of the holding side that flies a real part of it (skyPartners).
 */
function tellSky(w: World, t: Tally, P: Params, intents: readonly Intent[], rep: DayReport, p: number, today: number) {
  const g = w.geo, s = w.state, O = g.owners.length, hold = w.state.chronicle, won = new Map<number, number[]>(), contested: number[] = [];
  const skyHold = P.skyHold;
  // At peace nobody holds a sky: patrols flown over another's waters fight no one.
  if (!s.stance.subarray(p * O, p * O + O).includes(STANCE.war)) return;
  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'sea' || (rep.skyLead[r] < 0 && hold.sky[r] < 0 && hold.skyNext[r] < 0)) continue;
    let h = -1;
    if (rep.skyLead[r] >= 0) {
      const { ours, theirs } = skySeen(w, t, rep, intents, p, r), share = ours / Math.max(ours + theirs, 1e-9);
      if (share >= skyHold) h = p;
      else if (share <= 1 - skyHold) {
        let most = -1;
        for (let b = 0; b < O; b++) if (s.stance[p * O + b] === STANCE.war && rep.skyAir[r * O + b] > most) { most = rep.skyAir[r * O + b]; h = b; }
      } else h = CONTESTED;
    }
    if (h === hold.sky[r]) { hold.skyNext[r] = h; continue; }
    if (h !== hold.skyNext[r]) { hold.skyNext[r] = h; continue; }
    const was = hold.sky[r];
    hold.sky[r] = h;
    if (h >= 0) won.set(h, [...(won.get(h) ?? []), r]);
    else if (h === CONTESTED && was >= 0) contested.push(r);
  }
  const partners = (h: number, r: number) => skyPartners(w, rep, r, h).map((b) => g.owners[b].the);
  const side = (h: number, r: number) => list([g.owners[h].the, ...partners(h, r)]);
  for (const r of contested) {
    const lead = rep.skyLead[r], weight = (b: number) => rep.skyAir[r * O + b] + rep.skySam[r * O + b];
    let foe = -1;
    for (let b = 0; b < O; b++) if (s.stance[lead * O + b] === STANCE.war && (foe < 0 || weight(b) > weight(foe))) foe = b;
    if (foe >= 0) write(s, today, `The air over the ${g.regions[r].name} is contested: ${side(lead, r)} against ${side(foe, r)}.`, true, r);
  }
  const told = new Map<string, number[]>();
  for (const [h, zones] of won) for (const r of zones) {
    const joint = partners(h, r).length > 0;
    const who = h === p ? `${list(['You', ...partners(h, r)])} now hold` : `${side(h, r)} now hold${joint ? '' : 's'}`;
    told.set(who, [...(told.get(who) ?? []), r]);
  }
  for (const [who, zones] of told) {
    const more = zones.length > 1 ? ` and ${zones.length - 1} more sea zone${zones.length > 2 ? 's' : ''}` : '';
    write(s, today, `${who} the air over the ${g.regions[zones[0]].name}${more}.`, true, zones[0]);
  }
}

/** The player's largest formation in a battle's place: the one its why-chain follows. */
function lead(g: Geography, s: State, b: Battle, p: number): [number, number] {
  let best: [number, number] = [-1, 0], most = 0;
  for (const i of formationsAt(s.forms, b.region, p)) {
    const n = peopleOf(g, s, i);
    if (n > most) { most = n; best = [i, s.forms.gen[i]]; }
  }
  return best;
}

/** A battle joined: where, and who came at whom, ashore from the sea when the attackers' order lands them there. */
function battleWords(w: World, intents: readonly Intent[], b: Battle, p: number): string {
  const g = w.geo, place = g.regions[b.region].name, [a, d] = b.sides;
  const whose = (o: number) => (o === p ? 'your' : g.owners[o].whose);
  if (g.regions[b.region].kind === 'sea') return `Battle at sea in ${place}: ${whose(a)} fleet engages ${d === p ? 'yours' : g.owners[d].whose}.`;
  const ashore = intents.some((it) => it.owner === a && it.beach === b.region);
  return `Battle at ${place}: ${whose(a)} troops ${ashore ? 'come ashore against' : 'attack'} ${d === p ? 'yours' : g.owners[d].whose}.`;
}

/** A formation named by slot and generation, with its nation unless it is the player's, if it still lives; else the side's nation. */
function beatWho(w: World, p: number, b: Battle, beat: Beat): string {
  const g = w.geo, f = w.state.forms, [i, gen] = beat.form;
  const nation = g.owners[b.sides[beat.side]].the;
  if (i < 0 || !f.alive[i] || f.gen[i] !== gen) return nation;
  return f.owner[i] === p ? formationName(g, f, i) : `${g.owners[f.owner[i]].whose} ${formationName(g, f, i)}`;
}

/** A moment of a battle in one plain line. */
export function beatText(w: World, p: number, b: Battle, beat: Beat): string {
  const place = w.geo.regions[b.region].name, who = beatWho(w, p, b, beat);
  switch (beat.kind) {
    case 'breakthrough': return `${who} broke through at ${place}.`;
    case 'rout': return `${who} fell back from ${place}.`;
    case 'last stand': return `${who} holds on at ${place}, outnumbered three to one for a week.`;
    case 'out of supply': return `${who} at ${place} is out of supply.`;
    case 'surrender': return `${who} surrendered at ${place}.`;
  }
}

/** What `n` finished buildings of a kind add, in plain words. */
export function worksAdd(P: Params, kind: BuildKind, n: number): string {
  const def = BUILD_DEFS[kind];
  if (kind === 'factory') return `+$${fmt((n * def.costUsd.value) / P.rebuildCostYears)} output a year`;
  if (kind === 'arms') return `+$${fmt(n * def.size * 365)} of equipment a year`;
  const unit = kind === 'power' ? `${fmt(n * def.size)} MW` : kind === 'refinery' ? `${fmt(n * def.size)} barrels a day` : kind === 'terminal' ? `${fmt(n * def.size / 1e6)}m t of LNG a year` : kind === 'port' ? `${n * def.size} berths` : `room for ${n * def.size} wings`;
  return `+${unit}`;
}

/** The heavy kit the arms works make, as a month's delivery counts it. */
export const KIT_WORD: Record<EquipKind, string> = { [EQUIP.armour]: 'tanks', [EQUIP.artillery]: 'guns and rocket launchers', [EQUIP.airDefence]: 'air defence launchers' };

/**
 * What the arms works delivered over a month, in whole pieces by kind with the leading type named.
 * With war money spent and nothing made, says where the money went; otherwise empty when nothing was made.
 */
function deliveredText(iso: string, made: ArrayLike<number>, warMoney: boolean): string {
  const kinds = [EQUIP.armour, EQUIP.artillery, EQUIP.airDefence] as const;
  const parts = kinds.filter((e) => made[e] >= 1).map((e) => `${fmt(made[e])} ${KIT_WORD[e]}${typesOf(iso, e).length ? ` (${typesOf(iso, e)[0]})` : ''}`);
  if (parts.length) return `This month your arms works made ${parts.join(', ')}.`;
  return warMoney ? 'Your arms works made no heavy equipment this month: the war money went first to troops and munitions.' : '';
}

/** Troops and sailors as the intelligence line counts them. */
export function forcesWords(x: Pick<RivalSeen, 'troops' | 'sailors'>): string {
  return [x.troops >= 1 ? `${fmt(x.troops)} troops` : '', x.sailors >= 1 ? `${fmt(x.sailors)} sailors on warships` : ''].filter(Boolean).join(' and ');
}

/** Whether news of nation x is the player's to hear: the player, its allies and partners, or anyone in watch mode. */
function concerns(g: Geography, s: State, p: number, x: number): boolean {
  const O = g.owners.length;
  return p < 0 || x === p || (x >= 0 && (s.stance[p * O + x] === STANCE.ally || g.partners[p * O + x] === 1));
}

/** A gathering as the nation that saw it says it: where, across from whose land, and against what it usually sees. */
export function sawWords(g: Geography, p: number, speaker: number, seen: RivalSeen): string {
  const land = g.regions[seen.at].name;
  const whose = seen.for === p ? `your ${land}` : seen.for === speaker ? `its ${land}` : `${g.owners[seen.for].whose} ${land}`;
  return `it has seen ${forcesWords(seen)} gather at ${g.regions[seen.from].name}, across from ${whose}, up from the ${fmt(seen.before)} it usually sees there`;
}

/** A word as the player hears it, or null when it is not the player's to hear. A claim stood down from is heard only by a player who could see the claimant's forces gather, as the panel's press line; a quarantine is announced. */
/**
 * A nuclear power's threat or its withdrawal, said to every nation: who threatens whom, with how many
 * warheads, and whose people it bites on.
 */
function threatWords(g: Geography, s: State, w: Extract<Word, { kind: 'footing' }>, p: number): string {
  const you = w.owner === p, at = w.toward === p;
  const who = you ? 'You' : g.owners[w.owner].the, them = at ? 'you' : g.owners[w.toward].the;
  if (w.footing !== FOOTING.threat) return `${who} ${you ? 'withdraw your' : 'withdraws its'} nuclear threat against ${them}.`;
  const { threatener } = dreadOf(g, s, 1);
  const side = g.owners.filter((x) => threatener[x.id] === w.owner).map((x) => x.the);
  const list = side.length > 1 ? `${side.slice(0, -1).join(', ')} and ${side[side.length - 1]}` : side[0];
  const demand = you ? ' behind it' : ` behind its demand that ${at ? 'your' : 'the'} troops leave its land`;
  return `${who} ${you ? 'threaten' : 'threatens'} ${them} with nuclear weapons: ${you ? 'your' : 'its'} ${Math.round(g.warheads[w.owner]).toLocaleString('en-US')} warheads stand${demand}. People in ${list} back the war less while it stands.`;
}

export function sayWord(world: World, t: Tally, w: Word, p: number): string | null {
  const text = wordText(world, t, w, p);
  return text && cap(text);
}

function wordText(world: World, t: Tally, w: Word, p: number): string | null {
  const g = world.geo, s = world.state;
  const name = (x: number) => (x === p ? 'you' : g.owners[x].the);
  const who = g.owners[w.owner].the;
  if (w.kind === 'step') {
    if (!concerns(g, s, p, w.owner) && !concerns(g, s, p, w.toward)) return null;
    if (w.rung === 'press' && w.to === 'floor' && p >= 0 && !gathering(world, t, p, w.owner, 'watch')) return null;
    return stepWords(g, w, p);
  }
  if (w.kind === 'footing' && w.why === WHY.nuclear) return threatWords(g, s, w, p);
  if (w.kind === 'footing') {
    if (!concerns(g, s, p, w.owner) && !concerns(g, s, p, w.toward)) return null;
    // A claimant's own steps on the ladder are said by its step word.
    if (w.why === WHY.ladder) return null;
    if (w.footing === FOOTING.calm) return `${who} stands down toward ${name(w.toward)}.`;
    const theirs = w.toward === p ? 'your' : g.owners[w.toward].whose;
    if (w.footing === FOOTING.pressure) return `${who} presses ${name(w.toward)}: its coast guard and aircraft patrol ${theirs} waters.`;
    if (w.footing === FOOTING.quarantine) return `${who} quarantines ${theirs} energy shipping: its ships inspect the tankers bound for ${w.toward === p ? 'your' : 'its'} ports and turn them back. Food and other goods pass. It is not war.`;
    if (w.why === WHY.quarantine) {
      const v = quarantined(g, s, w.owner, w.toward);
      if (v < 0) return null;
      const whose = (x: number) => (x === p ? 'your' : g.owners[x].whose);
      const what = v === w.owner || v === p ? `${whose(w.toward)} quarantine` : `${whose(w.toward)} quarantine of ${v === p ? 'you' : g.owners[v].the}`;
      return `${w.owner === p ? 'You answer' : `${who} answers`} ${what}: ${w.owner === p ? 'you stand' : 'it stands'} ready, and ${w.owner === p ? 'your' : 'its'} fleets sail to escort ${v === w.owner ? (w.owner === p ? 'your' : 'its') : whose(v)} tankers through the cordon.`;
    }
    if (!w.seen) return `${who} is watching ${name(w.toward)}: ${theirs} forces are in ${w.owner === p ? 'your' : 'its'} waters.`;
    return `${who} ${w.footing === FOOTING.ready ? 'warns' : 'is watching'} ${name(w.toward)}: ${sawWords(g, p, w.owner, w.seen)}.`;
  }
  if (w.kind === 'pressure') return s.footing[w.owner * g.owners.length + w.toward] === FOOTING.quarantine ? null : pressureWords(g, w, p);
  if (w.kind === 'quarantine') return quarantineWords(g, w, p);
  if (w.kind === 'requisition') {
    if (!concerns(g, s, p, w.owner) && s.stance[p * g.owners.length + w.owner] !== STANCE.war) return null;
    const mine = w.owner === p;
    return `${mine ? 'You requisition your' : `${who} requisitions its`} civilian ferries at ${g.regions[w.at].name} for the war: ${fmt(w.berths)} troop berths join ${mine ? 'your' : 'its'} lift.`;
  }
  if (!concerns(g, s, p, w.owner) && !concerns(g, s, p, w.toward) && !concerns(g, s, p, w.beside)) return null;
  const why = w.reasons.length ? `: ${sayReasons(g, w.toward, w.reasons)}` : '';
  const how = w.level === COMMIT.limited ? ', with air strikes from its bases' : '';
  if (!w.joined) return `${who} now fights ${name(w.toward)} in full${why}.`;
  if (w.beside === p) return `${who} enters the war beside you against ${g.owners[w.toward].the}${how}${why}.`;
  return `${who} enters the war against ${name(w.toward)}${w.beside >= 0 && w.toward !== p ? `, beside ${g.owners[w.beside].the}` : ''}${how}${why}.`;
}

/**
 * A week of a nation's forces in another's waters, as the nation whose waters they are counted it: told
 * to that nation and to the one whose forces they were, each in its own words, and to a watcher. A
 * quarantine's ships are told in its own weekly line, not again here.
 */
function pressureWords(g: Geography, w: PressureWord, p: number): string | null {
  if (p >= 0 && p !== w.owner && p !== w.toward) return null;
  const day = (n: number) => Math.round(n / 7), they = g.owners[w.owner].whose, there = g.owners[w.toward].whose;
  const forces = `${count(day(w.ships), 'ship')} and ${count(day(w.aircraft), 'aircraft')} a day`;
  const met = w.met / (w.aircraft + w.ships), share = met >= 0.995 ? 'all' : w.met > 0 ? `${Math.round(100 * met)}%` : 'none';
  if (p === w.owner) return `${g.owners[w.toward].the} met ${share} of your forces in its waters this week: ${forces}.`;
  const cost = `${share} of them, at a cost of US$${fmt(w.usd)}`;
  if (p === w.toward) return `${they} forces in your waters this week: ${forces}. You met ${cost}.`;
  return `${they} forces in ${there} waters this week: ${forces}. ${g.owners[w.toward].the} met ${cost}.`;
}

/** A week of a quarantine, told to the nation inspected, to the one inspecting and to a watcher: what was turned back, and how long the target's energy lasts. */
function quarantineWords(g: Geography, w: QuarantineWord, p: number): string | null {
  if (p >= 0 && p !== w.owner && p !== w.toward) return null;
  const they = g.owners[w.owner].the, there = g.owners[w.toward].the, turned = `${Math.round(w.inspected * 100)}%`;
  const days = (n: number) => (!Number.isFinite(n) ? 'indefinitely' : n < 1 ? 'under a day' : `${Math.round(n)} days`);
  const grid = Math.round(w.power * 100);
  const by = list(w.escorts.map((e) => (e === p ? 'your' : g.owners[e].whose)));
  const escorts = by ? ` ${cap(by)} ships escort ${p === w.toward ? 'your' : 'its'} tankers.` : '';
  if (p === w.toward) return `Quarantine, week ${w.week}: ${they} turned back ${turned} of the tankers bound for you.${escorts} Your LNG lasts ${days(w.gasDays)} and your oil ${days(w.oilDays)}; your grid meets ${grid}% of need.`;
  const whose = p === w.owner ? 'you' : they;
  return `Quarantine of ${there}, week ${w.week}: ${whose} turned back ${turned} of the tankers bound for it.${escorts} Its LNG lasts ${days(w.gasDays)} and its oil ${days(w.oilDays)}; its grid meets ${grid}% of need.`;
}

const count = (n: number, what: string) => (n === 0 ? `no ${what === 'ship' ? 'ships' : what}` : `${n} ${what === 'ship' && n !== 1 ? 'ships' : what}`);

/** A sea zone of b's waters where x's forces stood this week, for the line's place; b's capital if none. */
function pressedZone(g: Geography, s: State, x: number, b: number): number {
  const O = g.owners.length;
  for (const z of watersOf(g)[b]) if (s.pressedDay[z * O + x] >= s.day - 7) return z;
  return g.capital[b];
}

/** A war begun on the player by a nation, not entered: its constitution's claim when it has one. */
function atWarWords(g: Geography, b: number, p: number): string {
  return `${g.owners[b].the} is at war with you${claims(g, b, p) ? `: its constitution claims your land` : ''}.`;
}

/** A claimant's step on the ladder: its quarantine and the reading behind it, or its stand-down, where it had gathered, and the reason as it read it. */
function stepWords(g: Geography, w: StepWord, p: number): string {
  const who = g.owners[w.owner].the, rival = w.toward === p ? 'you' : g.owners[w.toward].the;
  const whose = (x: number) => (x === p ? 'your' : g.owners[x].whose), its = w.toward === p ? 'your' : 'its';
  const nations = list(w.backers.map((x) => (x.b === p ? 'you' : g.owners[x.b].the)));
  if (w.to === 'quarantine') {
    const read = nations ? `it reads that ${nations} would not fight a quarantine` : `a landing is out of its reach, and a quarantine is not war`;
    return `${who} quarantines ${whose(w.toward)} energy shipping: ${read}. Its coast guard inspects the tankers bound for ${its} ports and turns them back; food and other goods pass.`;
  }
  const months = Math.round(w.days / 30);
  const near = w.toward === p ? 'your land' : g.owners[w.toward].the;
  const fight = w.backers.map((x) => `${x.b === p ? 'you' : g.owners[x.b].the} would fight ${x.level === COMMIT.full ? 'in full' : 'with air strikes from its bases'}`);
  const forces = w.from >= 0 ? ` its forces at ${g.regions[w.from].name}` : '';
  const why = w.why === 'home' ? 'too few of its people back a war'
    : w.why === 'window' ? `it pressed for ${months} months without seeing its moment to strike`
    : w.why === 'escorted' ? `${escortWords(g, w, p)} escort ${its} tankers through its cordon`
    : w.rung === 'quarantine' ? `${list(fight)} over the quarantine`
    : fight.length ? `${list(fight)}, so the sea and air near ${near} would not be its own` : `the sea and air near ${near} are no longer its own`;
  if (w.rung === 'quarantine') return `${who} lifts its quarantine of ${rival}${forces ? ` and stands down${forces}` : ''}: ${why}.`;
  return `${who} ${forces ? `stands down${forces}` : `stands down from its claim on ${rival}`}: ${why}.`;
}

/** Whose ships broke a quarantine: its friends', then the rival's own. */
function escortWords(g: Geography, w: StepWord, p: number): string {
  const friends = w.backers.filter((x) => x.b !== w.toward).map((x) => (x.b === p ? 'your' : g.owners[x.b].whose));
  const own = w.backers.some((x) => x.b === w.toward), mine = w.toward === p;
  if (!friends.length) return `${mine ? 'your' : 'its'} own ships`;
  return `${list(friends)} ships${own ? (mine ? ' and yours' : ' and its own') : ''}`;
}

/** A name's possessive: Taiwan's, the United States'. */
/** A nation's name inside a sentence, with its article: the United States. */
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const names = (all: readonly string[]) => { const xs = [...new Set(all)]; return xs.length > 3 ? `${xs.slice(0, 3).join(', ')} and ${xs.length - 3} more` : xs.join(' and '); };

/** A count as the map prints it: exact below ten thousand, then 12k, 1.2m, 3.4bn. */
const fmt = (x: number) =>
  x >= 1e9 ? `${(x / 1e9).toFixed(1)}bn` : x >= 1e6 ? `${(x / 1e6).toFixed(1)}m` : x >= 1e4 ? `${Math.round(x / 1e3)}k` : Math.round(x).toLocaleString('en-US');
