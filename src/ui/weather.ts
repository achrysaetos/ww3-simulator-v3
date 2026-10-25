// The weather at sea, drawn on the water: what the season table (engine/season.ts) says closes the
// crossing windows. Rough water shows as wind streaks, laid along the winter monsoon's northeasterly
// or curled in typhoon season, and the early-summer rains as a fog of short dashes; the more of a
// calm day's landings the season takes away, the denser they are. Calm water draws nothing, so the
// strait clearing in April is the moment a window opens. Land is painted over this layer.

import { LANDING_SEASON } from '../engine/aims';
import { seaState, type Weather } from '../engine/season';
import { unproject } from './shapes';

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Screen pixels between streak cells; each cell holds at most one streak. */
const CELL_PX = 26;
/** Share of a calm day at or under which every cell is drawn. */
const ROUGHEST = 0.3;
const INK: Record<Exclude<Weather, 'calm'>, string> = { monsoon: 'rgba(52,84,108,0.32)', typhoon: 'rgba(52,84,108,0.36)', plum: 'rgba(110,120,130,0.3)' };

const hash = (i: number, j: number, salt: number) => ((Math.imul(i * 73856093 ^ j * 19349663 ^ salt * 83492791, 2654435761) >>> 0) % 10007) / 10007;

/**
 * Wind streaks over the sea for game day `day` at map scale k (screen pixels per world unit), drifting
 * downwind with the motion clock t. Cells sit on a world grid, a power of two that follows the zoom, so
 * streaks hold still as the map pans. Returns the streaks drawn.
 */
export function drawWeather(ctx: CanvasRenderingContext2D, day: number, k: number, t: number, box: Box): number {
  const cell = 2 ** Math.round(Math.log2(CELL_PX / k)), px = 1 / k;
  const paths: Partial<Record<Weather, Path2D>> = {};
  let drawn = 0;
  for (let i = Math.floor(box.x0 / cell); i * cell < box.x1; i++) {
    for (let j = Math.floor(box.y0 / cell); j * cell < box.y1; j++) {
      const x = (i + hash(i, j, 1)) * cell, y = (j + hash(i, j, 2)) * cell;
      const [lon, lat] = unproject(x, y);
      const st = seaState(lat, lon, day);
      if (st.weather === 'calm' || st.share >= LANDING_SEASON) continue;
      const rough = Math.min(1, (LANDING_SEASON - st.share) / (LANDING_SEASON - ROUGHEST));
      if (hash(i, j, 3) > rough) continue;
      const p = (paths[st.weather] ??= new Path2D());
      const drift = ((t * 0.08 + hash(i, j, 4)) % 1) * cell * 0.5;
      const len = (7 + 6 * hash(i, j, 5)) * px;
      if (st.weather === 'monsoon') {
        // The northeast monsoon: streaks lie along the wind and drift southwest with it.
        const ux = -0.8, uy = 0.6, cx = x + ux * drift, cy = y + uy * drift;
        p.moveTo(cx - ux * len / 2, cy - uy * len / 2);
        p.lineTo(cx + ux * len / 2, cy + uy * len / 2);
      } else if (st.weather === 'typhoon') {
        const a = hash(i, j, 6) * Math.PI * 2 + t * 0.05;
        p.moveTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        p.arc(x, y, len, a, a + 1.6);
      } else {
        p.moveTo(x, y);
        p.lineTo(x + len * 0.5, y);
      }
      drawn++;
    }
  }
  ctx.lineWidth = 1 * px;
  ctx.lineCap = 'round';
  for (const [w, p] of Object.entries(paths) as [Exclude<Weather, 'calm'>, Path2D][]) {
    ctx.strokeStyle = INK[w];
    ctx.stroke(p);
  }
  ctx.lineCap = 'butt';
  return drawn;
}
