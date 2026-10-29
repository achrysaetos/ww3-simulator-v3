// Intel on the map, as the player's nation knows it (designs/look.md section 3: one mark, only where
// something departs from normal). A pencil bracket in a nation's ink rings what the player has seen
// it do, with the count beside it: its forces gathered across from the player's land, as the
// intelligence line reads them, and its forces in the player's waters this week, unless it
// quarantines the player, whose cordon marks them instead. Under a nation's capital, one word says
// where it stands toward the player when that is not calm.

import type { Sim } from '../engine/sim';
import { FOOTING, FOOTING_NAMES, PRESSED, PRESSED_KINDS, STANCE } from '../engine/world';
import { watersOf } from '../engine/laws/shared';
import { ERROR, gathering, lastLook, rivalSeen } from '../engine/knowledge';
import { forcesWords } from '../engine/chronicle';
import { level, type Level } from '../engine/will/will';
import { INK, OWNER_INK, SERIF, fmt, type Box } from './paint';
import type { Shapes } from './shapes';

export interface Bracket {
  readonly owner: number;
  /** The regions it rings: the place its forces gather, or the sea zones of the player's waters it stood in this week. */
  readonly regions: readonly number[];
  /** Its words: who, and what was counted a day. */
  readonly lines: readonly [string, string];
  /** Which way from the guarded land the zones lie, east and south positive: where the words go. */
  readonly away: readonly [number, number];
  /** How far its count may be off, as a share: the corners stand that much wider of the place, so a closer look draws them in. */
  readonly err: number;
}

/** Days a zone stays inside the bracket after the intruder was last there. */
const WEEK = 7;

/** How long ago the player's nation last looked at a gathering, as the intelligence line says it. */
export const lookedWords = (age: number) => (age <= 1 ? 'seen today' : `last seen ${age} days ago`);

/**
 * Where nation b stands toward x as the player can tell: a claim it presses shows only once the
 * player's nation has seen its forces gather (otherwise its footing).
 */
export function levelSeen(sim: Sim, b: number, x: number): Level {
  const s = sim.world.state, O = sim.world.geo.owners.length, lv = level(s, O, b, x);
  return lv === 'pressing' && sim.player >= 0 && !gathering(sim.world, sim.tally, sim.player, b, 'watch') ? FOOTING_NAMES[s.footing[b * O + x]] : lv;
}

/** The brackets of the day: gatherings across from the player's land, then forces in its waters. */
export const intelBrackets = (sim: Sim): Bracket[] => [...gatheringBrackets(sim), ...pressureBrackets(sim)];

/** One bracket per nation the player's nation has seen gather across from its land, read as its intelligence line reads it. */
function gatheringBrackets(sim: Sim): Bracket[] {
  const p = sim.player, g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  if (p < 0) return [];
  const out: Bracket[] = [];
  for (let x = 0; x < O; x++) {
    if (x === p || s.stance[p * O + x] === STANCE.ally) continue;
    const seen = rivalSeen(sim.world, sim.tally, p, x);
    if (!seen) continue;
    const from = g.regions[seen.from], at = g.regions[seen.at], err = ERROR[lastLook(sim.world, p, seen.from).how];
    out.push({
      owner: x, regions: [seen.from], away: [from.lon - at.lon, at.lat - from.lat], err,
      lines: [`${g.owners[x].name} · ${forcesWords(seen)}, up from ${fmt(seen.before)}`, `${lookedWords(seen.age)} · within ${Math.round(err * 100)}% · confidence ${seen.confidence}`],
    });
  }
  return out;
}

/** The levels said under a capital. Calm says nothing; pressure has its bracket and war its fronts. */
const SAID: ReadonlySet<Level> = new Set(['watchful', 'ready', 'pressing', 'quarantine', 'threat']);

export interface FootingWord {
  readonly owner: number;
  readonly word: Level;
}

/** Each other nation's word toward the player, to set under its capital. */
export function footingWords(sim: Sim): FootingWord[] {
  const p = sim.player, O = sim.world.geo.owners.length, out: FootingWord[] = [];
  if (p < 0) return out;
  for (let b = 0; b < O; b++) {
    const word = b === p ? 'calm' : levelSeen(sim, b, p);
    if (SAID.has(word)) out.push({ owner: b, word });
  }
  return out;
}

/** One bracket per nation whose forces stood in the player's waters in the last week. */
function pressureBrackets(sim: Sim): Bracket[] {
  const p = sim.player, g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  if (p < 0) return [];
  const out: Bracket[] = [];
  for (let x = 0; x < O; x++) {
    // A quarantine's cordon is the one mark for its ships (cordon.ts).
    if (x === p || s.footing[x * O + p] === FOOTING.quarantine) continue;
    const zones = watersOf(g)[p].filter((z) => s.pressedDay[z * O + x] >= 0 && s.day - s.pressedDay[z * O + x] <= WEEK);
    if (!zones.length) continue;
    const at = (x * O + p) * 2 * PRESSED_KINDS, last = at + PRESSED_KINDS, w = s.pressed;
    const lastWeek = w[last + PRESSED.ships] + w[last + PRESSED.aircraft] > 0, k = lastWeek ? last : at;
    const days = lastWeek ? 7 : Math.max(1, s.day % 7);
    const ships = Math.round(w[k + PRESSED.ships] / days), aircraft = Math.round(w[k + PRESSED.aircraft] / days);
    const seen = w[k + PRESSED.ships] + w[k + PRESSED.aircraft], met = seen > 0 ? w[k + PRESSED.met] / seen : 0;
    // A zone's day marks any nation's waters x stood in; only x's count in the player's waters makes a bracket.
    if (seen <= 0) continue;
    const lon = zones.reduce((a, z) => a + g.regions[z].lon, 0) / zones.length, lat = zones.reduce((a, z) => a + g.regions[z].lat, 0) / zones.length;
    const home = g.regions[g.capital[p]];
    out.push({
      owner: x, regions: zones, away: [lon - home.lon, home.lat - lat], err: 0,
      lines: [`${g.owners[x].name} · ${ships} ship${ships === 1 ? '' : 's'}, ${aircraft} aircraft a day`, `${lastWeek ? 'last week' : 'this week'} · you met ${met >= 0.995 ? 'all' : `${Math.round(met * 100)}%`}`],
    });
  }
  return out;
}

/**
 * Each bracket: pencil corners in the nation's ink round its regions, and its two lines beside the
 * corner farthest from the land it guards. Returns the lines' boxes in screen pixels, for names to keep clear of.
 */
export function drawBrackets(ctx: CanvasRenderingContext2D, brackets: readonly Bracket[], shapes: Shapes, iso: readonly string[], px: number): Box[] {
  const m = ctx.getTransform(), dpr = devicePixelRatio, boxes: Box[] = [];
  const toScreen = (x: number, y: number): [number, number] => [(m.a * x + m.e) / dpr, (m.d * y + m.f) / dpr];
  for (const b of brackets) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const z of b.regions) {
      const [a, c, d, e] = shapes.bounds[z];
      x0 = Math.min(x0, a); y0 = Math.min(y0, c); x1 = Math.max(x1, d); y1 = Math.max(y1, e);
    }
    const pad = (6 + 40 * b.err) * px;
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    const arm = Math.min(28 * px, (x1 - x0) / 3, (y1 - y0) / 3), ink = OWNER_INK[iso[b.owner]] ?? INK.ink2;
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2 * px;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x1, y1, -1, -1], [x0, y1, 1, -1]] as const) {
      ctx.moveTo(x + dx * arm, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * arm);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.font = `italic 500 ${12 * px}px ${SERIF}`;
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    // The words sit outside the corner farthest from the land the bracket guards, over open water.
    const east = b.away[0] > 0, south = b.away[1] > 0;
    ctx.textAlign = east ? 'left' : 'right';
    const tx = east ? x1 + 4 * px : x0 - 4 * px;
    b.lines.forEach((text, n) => {
      const ty = south ? y1 + (12 + n * 14) * px : y0 - (4 + (b.lines.length - 1 - n) * 14) * px;
      const tw = ctx.measureText(text).width, [sx0, sy0] = toScreen(east ? tx : tx - tw, ty - 11 * px), [sx1, sy1] = toScreen(east ? tx + tw : tx, ty + 3 * px);
      boxes.push({ x0: sx0, y0: sy0, x1: sx1, y1: sy1 });
      ctx.lineWidth = 3 * px;
      ctx.strokeStyle = 'rgba(245,246,244,0.9)';
      ctx.strokeText(text, tx, ty);
      ctx.fillStyle = n === 0 ? ink : INK.ink2;
      ctx.fillText(text, tx, ty);
    });
    ctx.restore();
  }
  return boxes;
}
