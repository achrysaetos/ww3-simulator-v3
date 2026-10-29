// Intel brackets on the map: a pencil bracket in a nation's ink around the place it presses, with
// what the player's nation counted there beside it (designs/look.md section 3: one mark, only where
// something departs from normal). Today that is one kind: another nation's forces in the player's
// waters this week, unless that nation quarantines the player, whose cordon marks them instead.

import type { Sim } from '../engine/sim';
import { FOOTING, PRESSED, PRESSED_KINDS } from '../engine/world';
import { watersOf } from '../engine/laws/shared';
import { INK, OWNER_INK, SERIF } from './paint';
import type { Shapes } from './shapes';

export interface Bracket {
  readonly owner: number;
  /** The sea zones of the player's waters it stood in this week. */
  readonly zones: readonly number[];
  /** Its words: who, and what was counted a day. */
  readonly lines: readonly [string, string];
  /** Which way from the guarded land the zones lie, east and south positive: where the words go. */
  readonly away: readonly [number, number];
}

/** Days a zone stays inside the bracket after the intruder was last there. */
const WEEK = 7;

/** One bracket per nation whose forces stood in the player's waters in the last week. */
export function pressureBrackets(sim: Sim): Bracket[] {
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
    const lon = zones.reduce((a, z) => a + g.regions[z].lon, 0) / zones.length, lat = zones.reduce((a, z) => a + g.regions[z].lat, 0) / zones.length;
    const home = g.regions[g.capital[p]];
    out.push({
      owner: x, zones, away: [lon - home.lon, home.lat - lat],
      lines: [`${g.owners[x].name} · ${ships} ship${ships === 1 ? '' : 's'}, ${aircraft} aircraft a day`, `${lastWeek ? 'last week' : 'this week'} · you met ${met >= 0.995 ? 'all' : `${Math.round(met * 100)}%`}`],
    });
  }
  return out;
}

/** Each bracket: pencil corners in the nation's ink round its zones, and its two lines beside the corner farthest from the land it guards. */
export function drawBrackets(ctx: CanvasRenderingContext2D, brackets: readonly Bracket[], shapes: Shapes, iso: readonly string[], px: number): number {
  for (const b of brackets) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const z of b.zones) {
      const [a, c, d, e] = shapes.bounds[z];
      x0 = Math.min(x0, a); y0 = Math.min(y0, c); x1 = Math.max(x1, d); y1 = Math.max(y1, e);
    }
    const pad = 6 * px;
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
      ctx.lineWidth = 3 * px;
      ctx.strokeStyle = 'rgba(245,246,244,0.9)';
      ctx.strokeText(text, tx, ty);
      ctx.fillStyle = n === 0 ? ink : INK.ink2;
      ctx.fillText(text, tx, ty);
    });
    ctx.restore();
  }
  return brackets.length;
}
