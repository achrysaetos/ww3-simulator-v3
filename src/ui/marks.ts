// Marks that stay: the map remembers where something happened. A condition is drawn only where it
// departs from normal, at the place it is true, as one mark, in graphite or ochre and never a
// nation's ink: a city gone dark, a queue under a hungry city, a crowd where protests run, the
// resisters in an occupied city, smoke over a struck site, craters on a struck air base until it is
// repaired, a stamp where a battle ended that shrinks to a scar, a stamp where one of the player's
// orders ended, a black ribbon on a home district that mourns its lost, people walking out of a fought
// or struck district, and at most two voices where people's minds moved most this month. Each is read from
// what the player's nation knows on the day, so nothing is drawn that it could not see.

import type { Sim } from '../engine/sim';
import type { DayReport } from '../engine/report';
import type { Battle } from '../engine/battles';
import type { Intent } from '../engine/orders';
import { LAW } from '../engine/reactions';
import { STRIKE_SEEN_DAYS, lastLook, siteSeen } from '../engine/knowledge';
import { standing } from '../engine/sites';
import { friendly, isOccupied, unrestIn } from '../engine/laws/shared';
import { FOOTING, KIND, cap, shareOf, siteCell, type Geography } from '../engine/world';
import { TOKEN_H, TOKEN_W, type Group } from './badges';
import { project } from './shapes';
import { said, speaker } from './voices';
import { SANS, SERIF, fmt, type Box } from './paint';
import { SITE_WHOLE } from './places';

/** guess: a stamp is drawn full for a month after its battle, then shrinks to a scar for the rest of the game. */
export const STAMP_FULL_DAYS = 30;
/** guess: smoke stands over a site under half its condition for two weeks after it was last struck. */
const PLUME_DAYS = 14;
const PLUME_BELOW = 0.5;
/** A city goes dark where under half its power and fuel needs are met (guess). */
const DARK_BELOW = 0.5;
/** A queue forms where under 90% of food needs are met (guess). */
const QUEUE_BELOW = 0.9;
/** guess: a voice speaks where backing for the government or the war moved 5 points or more in 30 days. */
const VOICE_MOVE = 0.05;
const VOICE_DAYS = 30;
const MAX_VOICES = 2;
/** guess: a home district carries its mourning tally once 100 of its people have been lost; fewer would scatter marks over every air base. */
const MOURN_FROM = 100;
/** A stream keeps the neighbours its people walked to in the last few days while they still leave (guess), so it does not jump each day. */
const FLIGHT_DAYS = 5;
/** Scales of the map (window.game's k) at which marks of each reach show: section 3 of designs/look.md. */
const THEATRE_K = 45, STRAIT_K = 100, WORDS_K = 250;

const GRAPHITE = '#59616a';
/** The softer lead an order's arrival is pencilled in before it is made. */
const PENCIL = '#7d8b96';
const OCHRE = '#b3762c';
const INK_DARK = '#1d2933';

export type MarkKind = 'stamp' | 'order' | 'scar' | 'plume' | 'crater' | 'blackout' | 'queue' | 'crowd' | 'resisters' | 'voice' | 'mourning' | 'flight';

/** One mark, as the day's facts give it: where it is true and what it says. */
export interface Mark {
  readonly kind: MarkKind;
  readonly region: number;
  /** The site it stands on, or -1. */
  readonly site: number;
  /** Words it carries; for a voice, the speaker after a newline. */
  readonly text: string;
  /** The day it happened: a battle's end, a site's last strike, today for a condition. */
  readonly day: number;
  /** Shown from the region view out: a capital's crowd or blackout, a capital taken. */
  readonly wide: boolean;
  /** For an air base's craters, how many: one to three by the share of it wrecked. */
  readonly craters?: number;
  /** For a refugee stream, the district they walk to. */
  readonly to?: number;
}

/** A mark placed on the screen at this view. */
export interface Placed extends Mark {
  readonly x: number;
  readonly y: number;
  /** For a refugee stream, where it ends. */
  readonly ex?: number;
  readonly ey?: number;
}

/**
 * How one of the player's orders ended, as its stamp says it, or null for a plain move that got where it
 * was sent (its token standing there says so). A beaten landing is stamped at its beach.
 */
export function orderEnd(it: Intent, day: number): { readonly region: number; readonly text: string } | null {
  const to = it.path[it.path.length - 1], when = shortDate(day);
  if (it.status === 'arrived') {
    if (it.verb === 'move' && it.beach < 0) return null;
    const head = it.verb === 'take' ? 'Taken' : it.verb === 'give' ? 'Handed over' : it.beach === to ? 'Ashore' : 'Arrived';
    const late = /^(\d+) days late/.exec(it.reason);
    return { region: to, text: `${head} ${when}${late ? `\n${late[1]} days late` : ''}` };
  }
  const beaten = /^beaten (off|back)/.exec(it.reason);
  if (beaten) return { region: beaten[1] === 'off' && it.beach >= 0 ? it.beach : it.path[Math.min(it.at, it.path.length - 1)], text: `${cap(beaten[0])} ${when}` };
  const why = it.reason.split(':')[0];
  return { region: it.path[Math.min(it.at, it.path.length - 1)], text: `${it.status === 'cancelled' ? 'Called off' : 'Ended'} ${when}${why ? `\n${why}` : ''}` };
}

/** A battle's stamp on `day`: full words for STAMP_FULL_DAYS after it ended, then a scar for good. */
export function stampOf(g: Geography, b: Battle, day: number): { readonly scar: boolean; readonly words: string } {
  const gave = b.beats.find((x) => x.kind === 'surrender'), got = gave && b.beats.some((x) => x.kind === 'rout' && x.side === gave.side);
  const what = b.outcome === 'taken' ? 'Taken' : gave && !got ? 'Surrendered' : 'Beaten off';
  const lost = `${g.owners[b.sides[0]].name} ${fmt(b.lost[0])} · ${g.owners[b.sides[1]].name} ${fmt(b.lost[1])} lost`;
  return { scar: day - b.ended > STAMP_FULL_DAYS, words: `${what} ${shortDate(b.ended)}\n${lost}` };
}

/** A count to two figures, in full: 118,220 is "120,000". */
const about = (n: number) => {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(n, 1))) - 1);
  return (Math.round(n / step) * step).toLocaleString('en-US');
};

export const shortDate = (day: number) => new Date(Date.UTC(2025, 0, 1 + day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * What the map keeps between days: the day each site was last struck where the player's nation saw it,
 * and the shares backing the government and the war over the last month, for the voices.
 */
export class Memory {
  readonly struck = new Map<number, number>();
  /** The player's orders that ended since the game was opened, by intent id: where and how, stamped on the day. */
  readonly ended = new Map<number, { readonly region: number; readonly day: number; readonly text: string }>();
  /** Refugee streams of the last FLIGHT_DAYS, by "from to": the day last walked and the people that day. */
  readonly fled = new Map<string, { readonly from: number; readonly to: number; readonly day: number; readonly people: number }>();
  /** Orders given before the game was opened end unstamped: the day they ended is not kept. */
  private readonly firstIntent: number;
  private shares: { readonly day: number; readonly backing: Float32Array; readonly war: Float32Array }[] = [];

  /** After an opened game: a site whose condition last moved by a strike was struck that day. */
  constructor(sim: Sim) {
    const g = sim.world.geo;
    this.firstIntent = sim.intents.reduce((a, it) => Math.max(a, it.id + 1), 0);
    for (const id of standing(g, sim.world.state, 'all')) {
      const c = siteCell(g, id);
      if (sim.causes.law[c] === LAW.strike) this.struck.set(id, sim.causes.day[c]);
    }
  }

  record(sim: Sim, rep: DayReport, seen: Uint8Array) {
    const g = sim.world.geo, s = sim.world.state, p = sim.player;
    for (const x of rep.strikes) {
      if (x.site < 0 || !x.hit) continue;
      if (p < 0 || x.owner === p || s.holder[x.to] === p || g.sites[x.site].operator === p || seen[x.to]) this.struck.set(x.site, s.day - 1);
    }
    for (const x of rep.fled) this.fled.set(`${x.from} ${x.to}`, { ...x, day: s.day });
    for (const [key, x] of this.fled) if (s.day - x.day > FLIGHT_DAYS) this.fled.delete(key);
    for (const it of sim.intents) {
      if (it.id < this.firstIntent || this.ended.has(it.id) || it.owner !== p || it.origin !== 'will' || it.verb === 'fly' || it.status === 'moving' || it.status === 'flying') continue;
      const end = orderEnd(it, s.day);
      this.ended.set(it.id, end ? { ...end, day: s.day } : { region: -1, day: s.day, text: '' });
    }
    for (const [id, e] of this.ended) if (s.day - e.day > STAMP_FULL_DAYS && !sim.intents.some((it) => it.id === id)) this.ended.delete(id);
    const R = g.regions.length, backing = new Float32Array(R), war = new Float32Array(R);
    for (let r = 0; r < R; r++) {
      if (g.homeOwner[r] < 0 || g.regions[r].kind !== 'land') continue;
      backing[r] = shareOf(s, r, KIND.backing);
      war[r] = shareOf(s, r, KIND.war);
    }
    this.shares.push({ day: s.day, backing, war });
    while (this.shares.length && this.shares[0].day < s.day - VOICE_DAYS) this.shares.shift();
  }

  /** The shares as the oldest day kept saw them, or null before a day has run. */
  baseline() {
    return this.shares[0] ?? null;
  }
}

/** The day's marks as the player's nation knows them, before any is placed on the screen. */
export function gatherMarks(sim: Sim, seen: Uint8Array, memory: Memory, town = (r: number) => sim.world.geo.regions[r].name): Mark[] {
  const w = sim.world, g = w.geo, s = w.state, p = sim.player, rep = sim.report(), P = sim.params, O = g.owners.length;
  const day = s.day, out: Mark[] = [];
  // A city's lights and queues are known where the nation sees today, or looked in the last few days (a strike's damage assessment among them).
  const known = (r: number) => seen[r] === 1 || day - lastLook(w, p, r).day <= STRIKE_SEEN_DAYS;
  const isCapital = (r: number) => g.capital.includes(r);
  const mark = (kind: MarkKind, region: number, text = '', site = -1, when = day, wide = false) => out.push({ kind, region, site, text, day: when, wide });

  const lastBattle = new Map<number, Battle>();
  for (const b of s.battles) {
    if (b.ended < 0 || g.regions[b.region].kind !== 'land') continue;
    if (p >= 0 && !friendly(s, O, p, b.sides[0]) && !friendly(s, O, p, b.sides[1])) continue;
    lastBattle.set(b.region, b);
  }
  for (const b of lastBattle.values()) {
    const st = stampOf(g, b, day);
    mark(st.scar ? 'scar' : 'stamp', b.region, st.words, -1, b.ended, b.outcome === 'taken' && isCapital(b.region));
  }
  // A nuclear threat is public: its stamp stands on the threatener's capital while it stands.
  for (let o = 0; o < O; o++) {
    const against = g.owners.filter((x) => s.footing[o * O + x.id] === FOOTING.threat);
    if (!against.length || g.capital[o] < 0) continue;
    const since = Math.min(...against.map((x) => s.footingDay[o * O + x.id]));
    mark('stamp', g.capital[o], `Nuclear threat ${shortDate(since)}\nagainst ${against.map((x) => (x.id === p ? 'you' : x.name)).join(', ')}`, -1, since, true);
  }
  // An order that ended in a battle is told by the battle's stamp, with its losses.
  for (const e of memory.ended.values()) {
    const b = lastBattle.get(e.region);
    if (e.region >= 0 && day - e.day <= STAMP_FULL_DAYS && !(b && Math.abs(b.ended - e.day) <= 1)) mark('order', e.region, e.text, -1, e.day);
  }

  // Air bases carry the air war's own marks: craters that stay until the runways are repaired.
  for (const [id, when] of memory.struck) {
    if (day - when > PLUME_DAYS || g.sites[id].kind === 'airbase') continue;
    if (siteSeen(w, p, id) < PLUME_BELOW) mark('plume', g.sites[id].region, '', id, when);
  }
  for (const x of g.sites) {
    if (x.kind !== 'airbase') continue;
    const left = siteSeen(w, p, x.id);
    if (left < SITE_WHOLE) out.push({ kind: 'crater', region: x.region, site: x.id, text: '', day, wide: false, craters: Math.min(3, 1 + Math.floor(3 * (1 - left))) });
  }

  for (let r = 0; r < g.regions.length; r++) {
    if (g.regions[r].kind !== 'land') continue;
    const h = g.homeOwner[r];
    if (known(r) && h >= 0) {
      if (rep.energyMet[r] < DARK_BELOW) mark('blackout', r, '', -1, day, isCapital(r));
      if (rep.foodMet[r] < QUEUE_BELOW) mark('queue', r);
    }
    if (h >= 0 && s.protesting[h] && s.holder[r] === h && (r === g.capital[h] || shareOf(s, r, KIND.backing) < P.protestLine)) mark('crowd', r, '', -1, day, r === g.capital[h]);
    if (isOccupied(g, s, r) && (p < 0 || s.holder[r] === p || h === p)) {
      const u = unrestIn(g, s, P, r);
      if (u && u.short > 0) mark('resisters', r, `${fmt(u.resisters)} resisters`);
    }
  }

  // Home districts mourn the people they lost, as the nation knows them; watching, every nation's own count.
  const R = g.regions.length;
  for (let r = 0; r < R; r++) {
    const n = s.mourned[(p >= 0 ? p : Math.max(0, g.homeOwner[r])) * R + r];
    if (n >= MOURN_FROM) mark('mourning', r, `${g.regions[r].name} mourns ${fmt(n)}`);
  }
  // People walking out of a fought or struck district, while they still leave today.
  const leaving = new Map<number, number>();
  for (const x of sim.report().fled) leaving.set(x.from, (leaving.get(x.from) ?? 0) + x.people);
  for (const x of memory.fled.values()) {
    const today = leaving.get(x.from);
    if (today === undefined || !(known(x.from) || s.holder[x.from] === p)) continue;
    out.push({ kind: 'flight', region: x.from, to: x.to, site: -1, text: `about ${about(today)} a day leaving ${town(x.from)}`, day, wide: false });
  }

  out.push(...voices(sim, memory));
  return out;
}

/** Up to MAX_VOICES of the player's own districts (any, watching) whose backing moved most this month, in a person's words. */
function voices(sim: Sim, memory: Memory): Mark[] {
  const g = sim.world.geo, s = sim.world.state, p = sim.player, base = memory.baseline();
  if (!base) return [];
  const moved: { r: number; b: 0 | 1; by: number }[] = [];
  for (let r = 0; r < g.regions.length; r++) {
    const h = g.homeOwner[r];
    if (h < 0 || g.regions[r].kind !== 'land' || !g.books[h] || s.holder[r] !== h || (p >= 0 && h !== p)) continue;
    const by0 = Math.abs(shareOf(s, r, KIND.backing) - base.backing[r]), by1 = Math.abs(shareOf(s, r, KIND.war) - base.war[r]);
    const [b, by] = by1 > by0 ? [1 as const, by1] : [0 as const, by0];
    if (by >= VOICE_MOVE) moved.push({ r, b, by });
  }
  moved.sort((a, z) => z.by - a.by || a.r - z.r);
  const out: Mark[] = [];
  for (const v of moved) {
    if (out.length >= MAX_VOICES) break;
    const text = said(sim, v.r, v.b);
    if (text && !out.some((m) => m.text.startsWith(`${text}\n`))) out.push({ kind: 'voice', region: v.r, site: -1, text: `${text}\n${speaker(sim, v.r, v.b)}`, day: s.day, wide: false });
  }
  return out;
}

/**
 * The marks to draw at scale k, placed: a city's marks on the largest city shown in its district,
 * a battle's at the district's centre, a plume on its site. From the region view out only the wide
 * marks show; theatre scale adds every stamp of the last month and the smoke; the strait view and
 * closer add the scars and the voices.
 */
export function placeMarks(g: Geography, marks: readonly Mark[], k: number, cityAt: (r: number) => readonly [number, number] | null, centre: readonly (readonly [number, number])[]): Placed[] {
  const out: Placed[] = [];
  for (const m of marks) {
    if (k < THEATRE_K && !m.wide) continue;
    if (k < STRAIT_K && (m.kind === 'scar' || m.kind === 'voice' || m.kind === 'flight')) continue;
    const at = m.site >= 0 ? project(g.sites[m.site].lon, g.sites[m.site].lat)
      : m.kind === 'stamp' || m.kind === 'order' || m.kind === 'scar' ? centre[m.region] : cityAt(m.region) ?? (m.kind === 'voice' || m.kind === 'resisters' || m.kind === 'mourning' ? centre[m.region] : null);
    if (!at) continue;
    const end = m.to !== undefined ? cityAt(m.to) ?? centre[m.to] : null;
    out.push(end ? { ...m, x: at[0], y: at[1], ex: end[0], ey: end[1] } : { ...m, x: at[0], y: at[1] });
  }
  return out;
}

export interface View { readonly k: number; readonly tx: number; readonly ty: number }

/** City marks, scars and smoke, under the formations; returns the screen boxes of the words drawn. Stamps are set over the tokens by layoutWords. */
export function drawUnder(ctx: CanvasRenderingContext2D, marks: readonly Placed[], v: View, radius: (r: number) => number, t: number): Box[] {
  const boxes: Box[] = [];
  ctx.save();
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  for (const m of marks) {
    const x = m.x * v.k + v.tx, y = m.y * v.k + v.ty, rad = radius(m.region);
    switch (m.kind) {
      case 'mourning':
        if (v.k < STRAIT_K) ribbon(ctx, x - rad - 7, y - 1);
        break;
      case 'flight':
        walk(ctx, x, y, m.ex! * v.k + v.tx, m.ey! * v.k + v.ty, t, m.region * 7 + (m.to ?? 0));
        break;
      case 'blackout':
        ctx.fillStyle = 'rgba(29,41,51,0.16)';
        ctx.beginPath();
        ctx.arc(x, y, rad + 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2f353b';
        ctx.strokeStyle = '#1d2933';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(x, y, rad + 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        break;
      case 'queue':
        ctx.strokeStyle = OCHRE;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const qx = x - 6 + i * 3, qy = y + rad + 3;
          ctx.moveTo(qx, qy);
          ctx.lineTo(qx, qy + 5);
        }
        ctx.stroke();
        break;
      case 'crowd':
        ctx.fillStyle = OCHRE;
        for (const [dx, dy] of CROWD) {
          ctx.beginPath();
          ctx.arc(x + rad + 4 + dx, y - rad - 2 + dy, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      case 'resisters':
        tally(ctx, x - rad - 13, y - 4);
        if (v.k >= WORDS_K) boxes.push(note(ctx, m.text, x + rad + 4, y + 3, GRAPHITE));
        break;
      case 'scar':
        ctx.strokeStyle = GRAPHITE;
        ctx.globalAlpha = 0.8;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x - 4.5, y - 31);
        ctx.lineTo(x + 4.5, y - 22);
        ctx.moveTo(x + 4.5, y - 31);
        ctx.lineTo(x - 4.5, y - 22);
        ctx.stroke();
        ctx.globalAlpha = 1;
        break;
      case 'plume':
        plume(ctx, x, y, v.k, t, m.site);
        break;
      case 'crater':
        for (let n = 0; n < (m.craters ?? 1); n++) crater(ctx, x + CRATER_AT[n][0], y + CRATER_AT[n][1], m.site + n);
        break;
    }
  }
  ctx.restore();
  return boxes;
}

/** A voice set out on the screen: its words broken into lines and the box they fill. */
/** A voice as laid out, with the mark it came from so a click can open that mark's chronicle line. */
export interface Voice { readonly lines: readonly string[]; readonly who: string; readonly box: Box; readonly region: number; readonly day: number }

/** Where each voice goes: beside its place, turned to its left when the right would run past `right`. */
export function layoutVoices(ctx: CanvasRenderingContext2D, marks: readonly Placed[], v: View, right: number): Voice[] {
  const out: Voice[] = [];
  for (const m of marks) {
    if (m.kind !== 'voice') continue;
    const [quote, who] = m.text.split('\n');
    ctx.font = QUOTE;
    const lines = wrap(ctx, `\u201c${quote}\u201d`, 210), quoteW = Math.max(...lines.map((l) => ctx.measureText(l).width));
    ctx.font = WHO;
    const w = Math.max(quoteW, ctx.measureText(who).width) + 14, h = lines.length * 15 + 16;
    const sx = m.x * v.k + v.tx, sy = m.y * v.k + v.ty;
    const x = sx + 14 + w > right ? sx - 14 - w : sx + 14, y = sy - 10;
    out.push({ lines, who, box: { x0: x, y0: y, x1: x + w, y1: y + h }, region: m.region, day: m.day });
  }
  return out;
}

/** The voices, over everything but the drag: a person's words beside their place. */
export function drawVoices(ctx: CanvasRenderingContext2D, voices: readonly Voice[]) {
  ctx.save();
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (const { lines, who, box } of voices) {
    ctx.fillStyle = 'rgba(245,246,244,0.88)';
    ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
    ctx.fillStyle = '#7d8b96';
    ctx.fillRect(box.x0, box.y0, 0.75, box.y1 - box.y0);
    ctx.font = QUOTE;
    ctx.fillStyle = '#1d2933';
    lines.forEach((l, i) => ctx.fillText(l, box.x0 + 8, box.y0 + 4 + i * 15));
    ctx.font = WHO;
    ctx.fillStyle = '#7d8b96';
    ctx.fillText(who, box.x0 + 8, box.y0 + 5 + lines.length * 15);
  }
  ctx.restore();
}

const QUOTE = `italic 400 12.5px ${SERIF}`, WHO = `400 10.5px ${SANS}`;
const CROWD: readonly [number, number][] = [[0, 0], [3.6, -0.8], [7.2, 0.2], [1.8, -3.4], [5.4, -3.8]];

/** A black mourning ribbon: a loop with its two tails crossed under it. */
function ribbon(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.strokeStyle = INK_DARK;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - 3, y + 6);
  ctx.bezierCurveTo(x + 4, y - 1, x + 3.5, y - 7, x, y - 7);
  ctx.bezierCurveTo(x - 3.5, y - 7, x - 4, y - 1, x + 3, y + 6);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

/** People walking out along the road to the next district: a file of dots that never stops while they still leave. */
function walk(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, t: number, seed: number) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 4) return;
  const nx = -(y1 - y0) / len, ny = (x1 - x0) / len, n = Math.min(28, Math.max(6, Math.round(len / 6)));
  ctx.fillStyle = INK_DARK;
  for (let i = 0; i < n; i++) {
    const u = (i / n + t * 0.08 + (seed % 13) * 0.07) % 1, side = Math.sin(i * 2.3 + seed) * 2.2;
    ctx.globalAlpha = 0.7 * Math.min(1, u * 5, (1 - u) * 5);
    ctx.beginPath();
    ctx.arc(x0 + (x1 - x0) * u + nx * side, y0 + (y1 - y0) * u + ny * side, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Four strokes and a fifth across: the count of those who resist, in graphite. */
function tally(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.strokeStyle = GRAPHITE;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.moveTo(x + i * 2.5, y);
    ctx.lineTo(x + i * 2.5, y + 8);
  }
  ctx.moveTo(x - 1.5, y + 6.5);
  ctx.lineTo(x + 9, y + 1.5);
  ctx.stroke();
}

function note(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string): Box {
  ctx.font = `500 10.5px ${SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(245,246,244,0.9)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = ink;
  ctx.fillText(text, x, y);
  const wide = ctx.measureText(text).width;
  return { x0: x, y0: y - 7, x1: x + wide, y1: y + 7 };
}

/**
 * Words set over the tokens: a rubber stamp above its place where a battle or an order ended, an order's
 * arrival pencilled in a ruled box above where it was sent, or the stall words beside a knot where troops wait.
 */
export interface Words {
  readonly kind: 'stamp' | 'arrival' | 'knot' | 'note' | 'mourning';
  readonly text: string;
  /** The screen point of its place. */
  readonly x: number;
  readonly y: number;
  readonly seed: number;
  /** For a mark's words, the day it happened: a click opens the chronicle line told of `seed` then. */
  readonly day?: number;
}
export interface Laid extends Words { readonly box: Box }

/** Pixels above its place a stamp is set, clear of the token standing there, and the steps it moves further up when that is taken. */
const STAMP_UP = 38, STAMP_STEP = 14;
/** Pixels a pencilled note runs before it turns a line. */
const NOTE_W = 190;
const STAMP_HEAD = `600 10px ${SANS}`, STAMP_FOOT = `400 9.5px ${SANS}`, NOTE = `italic 400 12px ${SERIF}`;

/** A token's frame on the screen, with its size mark above it. */
export const tokenBox = (gr: Group): Box => {
  const w = gr.radius * 2, h = (w * TOKEN_H) / TOKEN_W;
  return { x0: gr.sx - w / 2, y0: gr.sy - h / 2 - 9, x1: gr.sx + w / 2, y1: gr.sy + h / 2 };
};
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Where each stamp and note goes: the first of a few spots near its place that no token and no earlier words cover. */
export function layoutWords(ctx: CanvasRenderingContext2D, words: readonly Words[], avoid: readonly Box[]): Laid[] {
  const out: Laid[] = [], taken = [...avoid];
  for (const word of words) {
    let w = word, lines = w.text.split('\n'), tries: Box[];
    if (w.kind === 'stamp' || w.kind === 'arrival') {
      ctx.font = STAMP_HEAD;
      const tw = ctx.measureText(spaced(lines[0])).width;
      ctx.font = STAMP_FOOT;
      const fw = lines[1] ? ctx.measureText(lines[1]).width : 0, bw = Math.max(tw, fw) + 14, bh = lines[1] ? 28 : 18;
      tries = [0, 1, 2, 3].map((n) => ({ x0: w.x - bw / 2, y0: w.y - STAMP_UP - n * STAMP_STEP - bh / 2, x1: w.x + bw / 2, y1: w.y - STAMP_UP - n * STAMP_STEP + bh / 2 }));
    } else {
      ctx.font = NOTE;
      lines = w.kind === 'knot' ? wrap(ctx, w.text, NOTE_W) : [w.text];
      w = { ...w, text: lines.join('\n') };
      const lw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 8 + (w.kind === 'mourning' ? RIBBON_W : 0), lh = lines.length * 14 + 4;
      tries = [{ x0: w.x + 10, y0: w.y - lh / 2, x1: w.x + 10 + lw, y1: w.y + lh / 2 }, { x0: w.x - 10 - lw, y0: w.y - lh / 2, x1: w.x - 10, y1: w.y + lh / 2 }, { x0: w.x - lw / 2, y0: w.y + 12, x1: w.x + lw / 2, y1: w.y + 12 + lh }];
      if (w.kind !== 'knot') tries.push({ x0: w.x - lw / 2, y0: w.y - 12 - lh, x1: w.x + lw / 2, y1: w.y - 12 }, { x0: w.x + 10, y0: w.y + 10, x1: w.x + 10 + lw, y1: w.y + 10 + lh }, { x0: w.x - 10 - lw, y0: w.y + 10, x1: w.x - 10, y1: w.y + 10 + lh }, { x0: w.x - lw / 2, y0: w.y + 26 + lh, x1: w.x + lw / 2, y1: w.y + 26 + 2 * lh });
    }
    const free = tries.find((b) => !taken.some((t) => overlaps(b, t)));
    // A mark's note with no room waits for a closer view, a mourning tally keeping its ribbon; stamps and the pencil always stand.
    if (!free && w.kind === 'mourning') out.push({ ...w, text: '', box: { x0: w.x - 16, y0: w.y - 7, x1: w.x - 5, y1: w.y + 7 } });
    if (!free && (w.kind === 'note' || w.kind === 'mourning')) continue;
    const box = free ?? tries[0];
    taken.push(box);
    out.push({ ...w, box });
  }
  return out;
}

/** The stamps and notes, over the tokens, each where layoutWords set it. */
export function drawWords(ctx: CanvasRenderingContext2D, laid: readonly Laid[]) {
  ctx.save();
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  for (const w of laid) {
    if (w.kind === 'knot') knotNote(ctx, w);
    else if (w.kind === 'note' || w.kind === 'mourning') plainNote(ctx, w);
    else stamp(ctx, w);
  }
  ctx.restore();
}

const spaced = (t: string) => t.toUpperCase().split('').join(' ');

/**
 * A rubber stamp: two ruled frames round spaced capitals and a line under them, set a little askew.
 * An arrival not yet made is pencilled upright in a single frame, in a softer lead.
 */
function stamp(ctx: CanvasRenderingContext2D, { kind, text, box, seed }: Laid) {
  const [head, foot] = text.split('\n'), done = kind === 'stamp', ink = done ? GRAPHITE : PENCIL;
  const w = box.x1 - box.x0, h = box.y1 - box.y0;
  ctx.save();
  ctx.translate((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2);
  if (done) ctx.rotate(-0.09 + ((seed * 37) % 7) * 0.012);
  ctx.fillStyle = 'rgba(245,246,244,0.84)';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = ink;
  ctx.lineWidth = done ? 1.2 : 0.9;
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.lineWidth = 0.5;
  if (done) ctx.strokeRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = STAMP_HEAD;
  ctx.fillText(spaced(head), 0, foot ? -5 : 0.5);
  if (foot) {
    ctx.font = STAMP_FOOT;
    ctx.fillText(foot, 0, 7);
  }
  ctx.restore();
}

/**
 * The words of the strait view's marks, to be set beside their places over the tokens: once for each
 * district people leave, how many go a day, then each home district's mourning.
 */
export function markWords(marks: readonly Placed[], v: View): Words[] {
  if (v.k < STRAIT_K) return [];
  const out: Words[] = [], told = new Set<number>();
  for (const m of [...marks].sort((x, y) => Number(x.kind === 'mourning') - Number(y.kind === 'mourning'))) {
    if (m.kind === 'flight' && told.has(m.region)) continue;
    if (m.kind === 'flight') told.add(m.region);
    if (m.kind === 'mourning' || m.kind === 'flight') out.push({ kind: m.kind === 'mourning' ? 'mourning' : 'note', text: m.text, x: m.x * v.k + v.tx, y: m.y * v.k + v.ty, seed: m.region, day: m.day });
  }
  return out;
}

/** A mark's words on a little paper beside its place; a mourning tally carries its ribbon at the head. */
function plainNote(ctx: CanvasRenderingContext2D, { kind, text, box }: Laid) {
  const indent = kind === 'mourning' ? RIBBON_W : 0;
  if (text) {
    ctx.fillStyle = 'rgba(245,246,244,0.82)';
    ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
  }
  if (indent) ribbon(ctx, box.x0 + 7, (box.y0 + box.y1) / 2);
  ctx.font = NOTE;
  ctx.fillStyle = INK_DARK;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  text.split('\n').forEach((l, i) => ctx.fillText(l, box.x0 + 4 + indent, box.y0 + 3 + i * 14));
}
/** Room a ribbon takes at the head of a note, in pixels. */
const RIBBON_W = 11;

/** The stall words in pencil beside the place, on a little paper, a loop drawn at their head where the road knots. */
function knotNote(ctx: CanvasRenderingContext2D, { text, box, x, y }: Laid) {
  ctx.fillStyle = 'rgba(245,246,244,0.82)';
  ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
  const lx = box.x0 > x ? box.x0 - 1 : box.x1 + 1, ly = Math.min(Math.max(y, box.y0 + 6), box.y1 - 6);
  ctx.strokeStyle = GRAPHITE;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(lx, ly);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(lx, ly - 4, 3.6, 4.2, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = NOTE;
  ctx.fillStyle = GRAPHITE;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  text.split('\n').forEach((l, i) => ctx.fillText(l, box.x0 + 4, box.y0 + 3 + i * 14));
}

/** Smoke from a struck site, drifting north-east, with the ember at its foot. */
function plume(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, t: number, seed: number) {
  const z = Math.sqrt(Math.min(3, Math.max(0.6, k / 110))), LIFE = 6, N = 16;
  for (let i = 0; i < N; i++) {
    const u = ((t + i * LIFE / N + seed * 0.37) % LIFE) / LIFE;
    const px = x + (u * 26 + Math.sin(i * 1.7 + t * 0.3) * 2 * u) * z, py = y - u * 30 * z;
    ctx.fillStyle = `rgba(70,74,78,${(0.34 * (1 - u) * Math.min(1, u * 10)).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, (1.5 + u * 8) * z, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(196,96,52,0.85)';
  ctx.beginPath();
  ctx.arc(x, y, 1.8 * z, 0, Math.PI * 2);
  ctx.fill();
}

/** Where an air base's craters sit, in pixels: a row under the frame of the wing token based there, above the base's name. */
const CRATER_AT: readonly (readonly [number, number])[] = [[0, 16], [-9, 15], [9, 15]];

/** A crater stamp: a pale scooped ring in graphite with a few ejecta ticks, turned by the seed so no two match. */
function crater(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number) {
  ctx.fillStyle = 'rgba(89,97,106,0.18)';
  ctx.strokeStyle = GRAPHITE;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(x, y, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = seed * 1.3 + (i * Math.PI) / 3, r0 = 3.5, r1 = 4.4 + (i % 2) * 0.9;
    ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
    ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
  }
  ctx.stroke();
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}
