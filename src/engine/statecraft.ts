// Peacetime statecraft: what nations give each other, what they refuse to sell each other, and how
// their people come to see each other for it. Favour is a stored share of each nation's people
// favourable to each other nation, seeded from polls; aid warms it at once, and bans, stopped trade
// and war pull it down toward a lower target while they last. Nations answer a grievance (a war on a
// partner, a quarantine, a ban) by the same orders the player gives. Every coefficient here is labelled.

import {
  FOOTING, GOOD, GOODS, KIND, STANCE, cell, gdp0, seatHolder, type Fact, type Geography, type State, type World,
} from './world';
import type { Order } from './orders';
import type { Params } from './rules';
import { STREAM, wander } from './noise';
import type { DayReport } from './report';

const RECALL = 'recalled, not fetched:';
const f = (value: number, label: Fact['label'], source: string): Fact => ({ value, unit: 'share of people', label, source });
const pew23 = (x: number, who: string, of: string) => f(x, 'sourced', `${RECALL} Pew Research Center, spring 2023 Global Attitudes survey: ${Math.round(x * 100)}% of ${who} view ${of} favourably`);
const genron = (x: number, who: string, of: string) => f(x, 'sourced', `${RECALL} Genron NPO and East Asia Institute joint poll, 2023: ${Math.round(x * 100)}% of ${who} have a good impression of ${of}`);
const gallup = (x: number, of: string) => f(x, 'sourced', `${RECALL} Gallup World Affairs, February 2024: ${Math.round(x * 100)}% of Americans view ${of} favourably`);
const guess = (x: number, why: string) => f(x, 'guess', why);

/** Viewer nation, then the nation it views: the share of its people favourable. Pairs missing here start at DEFAULT_FAVOUR. */
export const FAVOUR: Readonly<Record<string, Readonly<Record<string, Fact>>>> = {
  JPN: { CHN: pew23(0.13, 'Japanese', 'China'), USA: pew23(0.73, 'Japanese', 'the United States'), KOR: genron(0.37, 'Japanese', 'South Korea'), TWN: guess(0.75, 'Japanese polls name Taiwan among the most liked places; no Pew figure'), PRK: guess(0.02, 'abductions and missile tests; almost no one in Japan views the North favourably'), RUS: pew23(0.02, 'Japanese', 'Russia') },
  KOR: { CHN: pew23(0.19, 'South Koreans', 'China'), USA: pew23(0.77, 'South Koreans', 'the United States'), JPN: genron(0.29, 'South Koreans', 'Japan'), TWN: guess(0.45, 'no regular poll'), PRK: guess(0.1, 'Korea Institute for National Unification surveys find few who see the North as a partner'), RUS: pew23(0.15, 'South Koreans', 'Russia') },
  USA: { CHN: pew23(0.14, 'Americans', 'China'), JPN: gallup(0.8, 'Japan'), KOR: gallup(0.77, 'South Korea'), TWN: gallup(0.77, 'Taiwan'), PRK: guess(0.03, 'Gallup finds North Korea among the least liked nations'), RUS: pew23(0.07, 'Americans', 'Russia') },
  CHN: { USA: guess(0.3, 'no free polling; Tsinghua CISS surveys find most Chinese view the US unfavourably'), JPN: genron(0.38, 'Chinese', 'Japan'), KOR: guess(0.3, 'no free polling; views cooled after the 2017 THAAD dispute'), TWN: guess(0.3, 'no free polling'), PRK: guess(0.3, 'no free polling'), RUS: guess(0.6, 'no free polling; state media favour Russia') },
  TWN: { CHN: guess(0.22, 'Taiwanese polls find a large majority wary of Beijing; no Pew favourability figure'), USA: f(0.68, 'sourced', `${RECALL} Pew Research Center, 2020: 68% of Taiwanese view the United States favourably`), JPN: guess(0.77, 'Japan-Taiwan Exchange Association polls rank Japan the most liked country'), KOR: guess(0.45, 'no regular poll'), PRK: guess(0.03, 'no regular poll') },
  PRK: { CHN: guess(0.5, 'no polling of any kind'), RUS: guess(0.5, 'no polling of any kind'), USA: guess(0.05, 'no polling; the state teaches hatred of the US'), JPN: guess(0.05, 'no polling'), KOR: guess(0.05, 'no polling') },
};
export const DEFAULT_FAVOUR = guess(0.4, 'no poll; most publics are mildly favourable to distant nations at peace');
const ALLY_FAVOUR = guess(0.6, 'no poll; allies are generally viewed favourably');

/** The seed table as owners x owners, by iso; allies at the snapshot start warmer than strangers. */
export function favourSeed(isos: readonly string[], stance: Int8Array): Float64Array {
  const O = isos.length, out = new Float64Array(O * O);
  for (let a = 0; a < O; a++) for (let b = 0; b < O; b++) {
    out[a * O + b] = a === b ? 1 : (FAVOUR[isos[a]]?.[isos[b]] ?? (stance[a * O + b] === STANCE.ally ? ALLY_FAVOUR : DEFAULT_FAVOUR)).value;
  }
  return out;
}

/** The source of a seeded pair, for the panel. */
export function favourSource(isos: readonly string[], a: number, b: number): Fact {
  return FAVOUR[isos[a]]?.[isos[b]] ?? DEFAULT_FAVOUR;
}

/** A ban per good, and one more for a boycott of everything a nation buys from another. */
export const BANS = GOODS + 1;
export const BOYCOTT = GOODS;
export const banAt = (O: number, a: number, b: number, k: number) => (a * O + b) * BANS + k;

export const STATECRAFT = {
  /** Share of favour a ban aimed at a nation takes from its people's view of the banner. */
  banHit: { value: 0.7, unit: 'share', label: 'sourced', source: `${RECALL} Gallup Korea: about 41% of South Koreans viewed Japan favourably in 2018 and 12% in July 2019, weeks after Japan restricted three chemicals for chipmakers` } as Fact,
  /** Share of favour a full stop to trade takes. */
  cutHit: { value: 0.8, unit: 'share', label: 'guess', source: 'a full stop to trade is felt more than one good withheld' } as Fact,
  /** Share of favour a nation's grey-zone pressure takes from its target's people while it stands at pressure; the target's allies and partners take half. */
  pressHit: { value: 0.3, unit: 'share', label: 'guess', source: 'patrols in a nation\'s waters are felt less than goods withheld (banHit 0.7); a rung seeded at the start is already in the polls the favour starts from' } as Fact,
  /** Share of favour a war between them takes. */
  warHit: { value: 0.9, unit: 'share', label: 'guess', source: 'publics at war view the enemy favourably in single digits' } as Fact,
  /** Days over which a grievance pulls favour down, while the cause lasts. */
  fallDays: { value: 60, unit: 'days', label: 'sourced', source: `${RECALL} Gallup Korea, 2019: the fall above took about two months` } as Fact,
  /** Days over which favour eases back toward where it stands without a grievance, warmth from aid included. */
  easeDays: { value: 730, unit: 'days', label: 'sourced', source: `${RECALL} Genron NPO-EAI: Korean views of Japan took until 2023, four years, to climb back near 30%` } as Fact,
  /** Gift, as a share of the receiver's yearly output, that closes half the gap to full favour. */
  aidHalf: { value: 0.01, unit: 'share of output', label: 'guess', source: 'Pew: Japanese favour toward the US rose from 66% to 85% in 2011 after Operation Tomodachi, a relief effort far smaller than 1% of Japan\'s output; money alone warms less than help in a disaster' } as Fact,
  /** Share of what a nation sells another that a boycott by that other stops. */
  boycottShare: { value: 0.08, unit: 'share', label: 'guess', source: 'China\'s informal boycott over THAAD in 2017 cost South Korea about 0.4% of output by Bank of Korea estimates (recalled), about 8% of what China bought from it' } as Fact,
  /** Favour below which a banned nation bans back. */
  retaliateLine: { value: 0.3, unit: 'share of people', label: 'guess', source: 'South Korea answered Japan\'s 2019 controls within weeks, struck Japan from its trusted-buyer list, and its people boycotted Japanese goods' } as Fact,
  /** Gift a player's drag sends, as a share of its own yearly output. */
  giftShare: { value: 0.0025, unit: 'share of output', label: 'sourced', source: `${RECALL} OECD DAC: South Korea gave about US$3.9bn of official development aid in 2023, 0.2% of its income` } as Fact,
} as const;

/**
 * Where chips go is far from where a nation's goods go on average: most of East Asia's chip exports
 * go to China (with Hong Kong) for assembly. Seller, buyer: the buyer's share of the seller's chips.
 */
const CHIP_BUYERS: Readonly<Record<string, Readonly<Record<string, Fact>>>> = {
  KOR: { CHN: { value: 0.55, unit: 'share of chip exports', label: 'sourced', source: `${RECALL} Korea International Trade Association, 2023: China and Hong Kong took about 55% of South Korea's chip exports` } },
  TWN: { CHN: { value: 0.58, unit: 'share of chip exports', label: 'sourced', source: `${RECALL} Taiwan Ministry of Finance, 2023: China and Hong Kong took about 58% of Taiwan's integrated-circuit exports` } },
  JPN: { CHN: { value: 0.3, unit: 'share of chip exports', label: 'guess', source: 'Japan sells more chipmaking tools and materials than chips; about a third of its chips go to China' } },
};

/** What `a` sells `b` of good k a day, in its units: its net exports of k split among buyers as its chips go, or else as its exports go (guess). */
export function sells(g: Geography, a: number, b: number, k: number): number {
  const chips = k === GOOD.chips ? CHIP_BUYERS[g.owners[a].iso]?.[g.owners[b].iso]?.value : undefined;
  return Math.max(0, -g.goods.net0[a * GOODS + k]) * (chips ?? g.tradeShare[a * g.owners.length + b]);
}

/** Share of `b`'s imports of good k that bans on it stop. */
export function importCut(g: Geography, s: State, b: number, k: number): number {
  const O = g.owners.length, imports = g.goods.net0[b * GOODS + k];
  if (!(imports > 0)) return 0;
  let cut = 0;
  for (let a = 0; a < O; a++) if (s.ban[banAt(O, a, b, k)]) cut += sells(g, a, b, k);
  return Math.min(1, cut / imports);
}

/** Share of `a`'s gross exports lost to its own bans and to boycotts of it. */
export function exportLoss(g: Geography, s: State, a: number): number {
  const O = g.owners.length, gross = (g.owners[a].facts.exportsUsd?.value ?? 0) / 365;
  if (!(gross > 0)) return 0;
  let lost = 0;
  for (let b = 0; b < O; b++) {
    if (b === a) continue;
    for (let k = 0; k < GOODS; k++) if (s.ban[banAt(O, a, b, k)]) lost += (sells(g, a, b, k) * g.goods.price0[k]) / gross;
    if (s.ban[banAt(O, b, a, BOYCOTT)]) lost += g.tradeShare[a * O + b] * STATECRAFT.boycottShare.value;
  }
  return Math.min(1, lost);
}

export const bans = (g: Geography, s: State, a: number, b: number): number[] => {
  const out: number[] = [];
  for (let k = 0; k < BANS; k++) if (s.ban[banAt(g.owners.length, a, b, k)]) out.push(k);
  return out;
};

/** Where the share of `v`'s people favourable to `a` settles while things stand as they are today, and whether a grievance holds it there. */
export function favourTarget(g: Geography, s: State, P: Params, v: number, a: number): { target: number; grievance: boolean } {
  const O = g.owners.length, seed = g.favourSeed[v * O + a];
  let keep = 1;
  if (s.stance[v * O + a] === STANCE.war) keep *= 1 - STATECRAFT.warHit.value;
  if (s.embargo[a * O + v]) keep *= 1 - STATECRAFT.cutHit.value;
  if (bans(g, s, a, v).length) keep *= 1 - STATECRAFT.banHit.value;
  keep *= 1 - pressing(g, s, a, v);
  // A nuclear threat against anyone costs a's standing with every people as a war with them would.
  if (s.stance[v * O + a] !== STANCE.war && s.footing.subarray(a * O, a * O + O).includes(FOOTING.threat)) keep *= 1 - STATECRAFT.warHit.value;
  return { target: seed * keep + P.wander * wander(s.seed, v, a, STREAM.favour, s.day, P.wanderDays), grievance: keep < 1 };
}

/**
 * How far a's rung above ready costs it v's favour: `pressHit` while a stands at pressure toward v,
 * `cutHit` while it quarantines v, as a stopped trade does; half that while it does so to v's ally or
 * partner. A rung a held from the first day is already in the polls.
 */
function pressing(g: Geography, s: State, a: number, v: number): number {
  const O = g.owners.length;
  const hit = (b: number) => {
    const rung = s.footing[a * O + b];
    return rung === FOOTING.quarantine ? STATECRAFT.cutHit.value : rung === FOOTING.pressure && g.floor[a * O + b] !== FOOTING.pressure ? STATECRAFT.pressHit.value : 0;
  };
  let most = hit(v);
  for (let b = 0; b < O; b++) if (b !== v && b !== a && (s.stance[v * O + b] === STANCE.ally || g.partners[v * O + b])) most = Math.max(most, hit(b) / 2);
  return most;
}

/** Each day favour moves toward its target: quickly under a grievance, slowly back otherwise. */
export function favourDrift(g: Geography, s: State, P: Params) {
  const O = g.owners.length;
  for (let v = 0; v < O; v++) for (let a = 0; a < O; a++) {
    if (v === a) continue;
    const i = v * O + a, { target, grievance } = favourTarget(g, s, P, v, a);
    const days = grievance && target < s.favour[i] ? STATECRAFT.fallDays.value : STATECRAFT.easeDays.value;
    s.favour[i] += (target - s.favour[i]) / days;
  }
}

/** A gift of money from one treasury to another: it lands at once and warms the receiver's people. */
export function giveMoney(g: Geography, s: State, from: number, to: number, usd: number): number {
  const O = g.owners.length;
  s.amount[cell(seatHolder(g, from), KIND.money)] -= usd;
  s.amount[cell(seatHolder(g, to), KIND.money)] += usd;
  const i = to * O + from, before = s.favour[i], y = gdp0(g, to);
  const closes = y > 0 ? 1 - Math.pow(0.5, usd / y / STATECRAFT.aidHalf.value) : 0;
  s.favour[i] += closes * (1 - s.favour[i]);
  return s.favour[i] - before;
}

export const LEDGER = 6;
/** Every 30 days, the treasury and output of each nation, kept for the last two marks and the start, so the panel can say what a month did. */
export function keepLedger(g: Geography, s: State, report: DayReport) {
  if (s.day % 30 !== 0) return;
  const O = g.owners.length, out = new Float64Array(O);
  for (let r = 0; r < g.regions.length; r++) if (s.holder[r] >= 0) out[s.holder[r]] += report.output[r];
  for (let o = 0; o < O; o++) {
    const l = o * LEDGER, money = s.amount[cell(seatHolder(g, o), KIND.money)];
    s.ledger[l + 2] = s.ledger[l];
    s.ledger[l + 3] = s.ledger[l + 1];
    s.ledger[l] = money;
    s.ledger[l + 1] = out[o];
    if (s.day === 0) { s.ledger[l + 2] = s.ledger[l + 4] = money; s.ledger[l + 3] = s.ledger[l + 5] = out[o]; }
  }
}

/**
 * The nation b quarantines among o and o's allies and partners: o itself first, else the first such
 * friend, or -1. A quarantine is public: its inspections are announced.
 */
export function quarantined(g: Geography, s: State, o: number, b: number): number {
  const O = g.owners.length;
  if (s.footing[b * O + o] === FOOTING.quarantine) return o;
  for (let v = 0; v < O; v++) {
    if (v !== o && v !== b && (s.stance[o * O + v] === STANCE.ally || g.partners[o * O + v]) && s.footing[b * O + v] === FOOTING.quarantine) return v;
  }
  return -1;
}

/** Whether a started a war on a partner of x. */
function startedOnPartner(g: Geography, s: State, x: number, a: number): boolean {
  const O = g.owners.length;
  for (let p = 0; p < O; p++) if (p !== a && g.partners[x * O + p] === 1 && s.stance[p * O + a] === STANCE.war && s.started[a * O + p]) return true;
  return false;
}

export type Grievance = 'war' | 'quarantine' | 'ban';

/**
 * What o can hold against a, and how it answers, by the rule the player's own orders follow. A war a
 * started on a partner of o, or of o's ally, stops o's trade with a until it ends. A quarantine on o or
 * its ally or partner, or a ban on o, draws a ban once o's people have turned against a (retaliateLine),
 * lifted once no such grievance holds.
 */
export const GRIEVANCES: Readonly<Record<Grievance, { readonly answer: 'embargo' | 'ban'; readonly holds: (g: Geography, s: State, o: number, a: number) => boolean }>> = {
  war: {
    answer: 'embargo',
    holds: (g, s, o, a) => {
      const O = g.owners.length;
      if (startedOnPartner(g, s, o, a)) return true;
      for (let x = 0; x < O; x++) if (x !== o && x !== a && s.stance[o * O + x] === STANCE.ally && startedOnPartner(g, s, x, a)) return true;
      return false;
    },
  },
  quarantine: { answer: 'ban', holds: (g, s, o, a) => quarantined(g, s, o, a) >= 0 },
  ban: { answer: 'ban', holds: (g, s, o, a) => bans(g, s, a, o).length > 0 },
};

/** The first grievance o holds against a that its answer `kind` answers, or null. */
export function grievance(g: Geography, s: State, o: number, a: number, kind: 'embargo' | 'ban'): Grievance | null {
  for (const [k, row] of Object.entries(GRIEVANCES) as [Grievance, (typeof GRIEVANCES)[Grievance]][]) if (row.answer === kind && row.holds(g, s, o, a)) return k;
  return null;
}

/**
 * A nation's answers to every nation it is at peace with: trade stopped or opened as a war grievance
 * holds, and a ban on the good it sells the other most of (a boycott of the other's goods when it
 * sells none the other needs) once its people have turned against it, lifted with the grievance.
 */
export function answer(w: World, o: number): Order[] {
  const g = w.geo, s = w.state, O = g.owners.length, out: Order[] = [];
  for (let a = 0; a < O; a++) {
    if (a === o || s.stance[o * O + a] === STANCE.war) continue;
    const cut = grievance(g, s, o, a, 'embargo') !== null;
    if (cut !== (s.embargo[o * O + a] === 1)) out.push({ owner: o, origin: 'habit', act: { verb: 'trade', with: a, open: !cut } });
    const mine = bans(g, s, o, a);
    if (!grievance(g, s, o, a, 'ban')) {
      for (const k of mine) out.push({ owner: o, origin: 'habit', act: { verb: 'ban', with: a, good: k, on: false } });
      continue;
    }
    if (mine.length || s.favour[o * O + a] >= STATECRAFT.retaliateLine.value) continue;
    let best = BOYCOTT, most = 0;
    for (let k = 0; k < GOODS; k++) {
      const v = g.goods.net0[a * GOODS + k] > 0 ? sells(g, o, a, k) * g.goods.price0[k] : 0;
      if (v > most) { most = v; best = k; }
    }
    out.push({ owner: o, origin: 'habit', act: { verb: 'ban', with: a, good: best, on: true } });
  }
  return out;
}
