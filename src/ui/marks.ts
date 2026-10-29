// Marks that stay: the map remembers where something happened. A condition is drawn only where it
// departs from normal, at the place it is true, as one mark, in graphite or ochre and never a
// nation's ink: a city gone dark, a queue under a hungry city, a crowd where protests run, the
// resisters in an occupied city, smoke over a struck site, craters on a struck air base until it is
// repaired, a stamp where a battle ended that shrinks
// to a scar, and at most two voices where people's minds moved most this month. Each is read from
// what the player's nation knows on the day, so nothing is drawn that it could not see.

import type { Sim } from '../engine/sim';
import type { DayReport } from '../engine/report';
import type { Battle } from '../engine/battles';
import { LAW } from '../engine/reactions';
import { STRIKE_SEEN_DAYS, lastLook, siteSeen } from '../engine/knowledge';
import { standing } from '../engine/sites';
import { friendly, isOccupied, unrestIn } from '../engine/laws/shared';
import { KIND, shareOf, siteCell, type Geography } from '../engine/world';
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
/** Scales of the map (window.game's k) at which marks of each reach show: section 3 of designs/look.md. */
const THEATRE_K = 45, STRAIT_K = 100, WORDS_K = 250;

const GRAPHITE = '#59616a';
const OCHRE = '#b3762c';

export type MarkKind = 'stamp' | 'scar' | 'plume' | 'crater' | 'blackout' | 'queue' | 'crowd' | 'resisters' | 'voice';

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
}

/** A mark placed on the screen at this view. */
export interface Placed extends Mark {
  readonly x: number;
  readonly y: number;
}

/** A battle's stamp on `day`: full words for STAMP_FULL_DAYS after it ended, then a scar for good. */
export function stampOf(g: Geography, b: Battle, day: number): { readonly scar: boolean; readonly words: string } {
  const gave = b.beats.find((x) => x.kind === 'surrender'), got = gave && b.beats.some((x) => x.kind === 'rout' && x.side === gave.side);
  const what = b.outcome === 'taken' ? 'Taken' : gave && !got ? 'Surrendered' : 'Beaten off';
  const lost = `${g.owners[b.sides[0]].name} ${fmt(b.lost[0])} · ${g.owners[b.sides[1]].name} ${fmt(b.lost[1])} lost`;
  return { scar: day - b.ended > STAMP_FULL_DAYS, words: `${what} ${shortDate(b.ended)}\n${lost}` };
}

const shortDate = (day: number) => new Date(Date.UTC(2025, 0, 1 + day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * What the map keeps between days: the day each site was last struck where the player's nation saw it,
 * and the shares backing the government and the war over the last month, for the voices.
 */
export class Memory {
  readonly struck = new Map<number, number>();
  private shares: { readonly day: number; readonly backing: Float32Array; readonly war: Float32Array }[] = [];

  /** After an opened game: a site whose condition last moved by a strike was struck that day. */
  constructor(sim: Sim) {
    const g = sim.world.geo;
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
export function gatherMarks(sim: Sim, seen: Uint8Array, memory: Memory): Mark[] {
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
    if (k < STRAIT_K && (m.kind === 'scar' || m.kind === 'voice')) continue;
    const at = m.site >= 0 ? project(g.sites[m.site].lon, g.sites[m.site].lat)
      : m.kind === 'stamp' || m.kind === 'scar' ? centre[m.region] : cityAt(m.region) ?? (m.kind === 'voice' || m.kind === 'resisters' ? centre[m.region] : null);
    if (at) out.push({ ...m, x: at[0], y: at[1] });
  }
  return out;
}

export interface View { readonly k: number; readonly tx: number; readonly ty: number }

/** City marks, stamps, scars and smoke, under the formations; returns the screen boxes of the words drawn. */
export function drawUnder(ctx: CanvasRenderingContext2D, marks: readonly Placed[], v: View, radius: (r: number) => number, t: number): Box[] {
  const boxes: Box[] = [];
  ctx.save();
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  for (const m of marks) {
    const x = m.x * v.k + v.tx, y = m.y * v.k + v.ty, rad = radius(m.region);
    switch (m.kind) {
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
      case 'stamp':
        boxes.push(stamp(ctx, m.text, x, y - 38, m.region));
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
export interface Voice { readonly lines: readonly string[]; readonly who: string; readonly box: Box }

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
    out.push({ lines, who, box: { x0: x, y0: y, x1: x + w, y1: y + h } });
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

/** A rubber stamp: two ruled frames round spaced capitals and a line of losses, set a little askew. */
function stamp(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, seed: number): Box {
  const [head, foot] = text.split('\n');
  const title = head.toUpperCase().split('').join(' ');
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.09 + ((seed * 37) % 7) * 0.012);
  ctx.font = `600 10px ${SANS}`;
  const tw = ctx.measureText(title).width;
  ctx.font = `400 9.5px ${SANS}`;
  const fw = ctx.measureText(foot).width, w = Math.max(tw, fw) + 14, h = 28;
  ctx.fillStyle = 'rgba(245,246,244,0.78)';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = GRAPHITE;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.lineWidth = 0.5;
  ctx.strokeRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4);
  ctx.fillStyle = GRAPHITE;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 10px ${SANS}`;
  ctx.fillText(title, 0, -5);
  ctx.font = `400 9.5px ${SANS}`;
  ctx.fillText(foot, 0, 7);
  ctx.restore();
  return { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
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
