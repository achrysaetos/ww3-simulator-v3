// A city close in: built-up land read from the population grid as flat tones with clean edges, the
// way an atlas prints a town, denser drawn darker; graphite over the built-up land of a district
// whose lights are out. It shows only at close zoom and fades out as the map pulls back.

import { project } from './shapes';
import type { PopGrid } from './sites';

/** People per km² where land counts as built up: the Degree of Urbanisation's urban centre floor (sourced, UN Statistical Commission 2020). */
const BUILT_KM2 = 1_500;
/** People per km² where it is drawn as a dense core (guess: four times the urban centre floor). */
const DENSE_KM2 = 6_000;
/** The built-up layer fades in between these scales, so the strait view (about 136) never shows it (guess). */
export const CITY_FROM_K = 220;
const CITY_FULL_K = 320;
/** Tone of built-up land and of its dense core, and the blackout's graphite, as RGBA over the land tint (guesses, chosen by eye). */
const TONES = {
  lit: [[150, 140, 128, 0.3], [118, 108, 96, 0.42]],
  dark: [[44, 48, 56, 0.42], [30, 33, 40, 0.6]],
} as const;
type Tone = keyof typeof TONES;
const KM_PER_DEG = 111.32;
/** A tile spans this many grid cells each way and draws each cell as SUB × SUB pixels, so edges are smooth curves, not squares. */
const TILE = 20, SUB = 24;

export interface Urban {
  readonly pop: PopGrid;
  readonly rows: number;
  /** Per cell, row-major from the south-west: the log of one plus its people per km². */
  readonly density: Float32Array;
  readonly tiles: Map<string, HTMLCanvasElement | null>;
}

export function buildUrban(pop: PopGrid): Urban {
  const cols = pop.columns, rows = Math.floor(pop.cells.reduce((a, b) => Math.max(a, b), 0) / cols) + 1;
  const density = new Float32Array(cols * rows);
  for (let i = 0; i < pop.cells.length; i++) {
    const key = pop.cells[i], row = Math.floor(key / cols);
    const lat = pop.originLat + (row + 0.5) * pop.cellDeg;
    density[key] = Math.log1p(pop.people[i] / ((pop.cellDeg * KM_PER_DEG) ** 2 * Math.cos((lat * Math.PI) / 180)));
  }
  return { pop, rows, density, tiles: new Map() };
}

/** Built-up level from a cell's log density: 0 open land, 1 built up, 2 dense core. */
const LOG_BUILT = Math.log1p(BUILT_KM2), LOG_DENSE = Math.log1p(DENSE_KM2);

/**
 * One tile's image in a tone, north up, or null where nothing in it is built up. Made once, the first
 * time it is in view. Density is interpolated between cell centres in log space, so a city's edge
 * runs where its density crosses the floor rather than along cell borders.
 */
function tile(u: Urban, tone: Tone, tc: number, tr: number): HTMLCanvasElement | null {
  const key = `${tone} ${tc} ${tr}`;
  if (u.tiles.has(key)) return u.tiles.get(key)!;
  const cols = u.pop.columns, m = TILE + 2, near = new Float32Array(m * m);
  // The tile's cells and a ring around them, so the edge pixels interpolate toward their neighbours.
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const c = tc * TILE + i - 1, r = tr * TILE + j - 1;
    near[j * m + i] = c < 0 || r < 0 || c >= cols || r >= u.rows ? 0 : u.density[r * cols + c];
  }
  let out: HTMLCanvasElement | null = null;
  if (near.some((v) => v >= LOG_BUILT)) {
    const n = TILE * SUB;
    out = document.createElement('canvas');
    out.width = out.height = n;
    const ctx = out.getContext('2d')!, img = ctx.createImageData(n, n), data = new Uint32Array(img.data.buffer);
    const rgba = TONES[tone].map(([r, g, b, a]) => (Math.round(a * 255) << 24) | (b << 16) | (g << 8) | r);
    for (let py = 0; py < n; py++) {
      const y = TILE - (py + 0.5) / SUB + 0.5, j = Math.floor(y), fy = y - j;
      for (let px = 0; px < n; px++) {
        const x = (px + 0.5) / SUB + 0.5, i = Math.floor(x), fx = x - i, at = j * m + i;
        const v = (near[at] * (1 - fx) + near[at + 1] * fx) * (1 - fy) + (near[at + m] * (1 - fx) + near[at + m + 1] * fx) * fy;
        if (v >= LOG_BUILT) data[py * n + px] = rgba[v >= LOG_DENSE ? 1 : 0];
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  u.tiles.set(key, out);
  return out;
}

/** How much of the city layer shows at scale k: none at the strait view, all of it close in. */
export const cityShare = (k: number) => Math.min(1, Math.max(0, (k - CITY_FROM_K) / (CITY_FULL_K - CITY_FROM_K)));

/** Draws the built-up land inside `view` (world x0, y0, x1, y1), clipped to `land`, with graphite over the districts in `dark`. */
export function drawUrban(ctx: CanvasRenderingContext2D, u: Urban, k: number, view: readonly [number, number, number, number], land: Path2D, dark: readonly Path2D[]) {
  const share = cityShare(k);
  if (share <= 0) return;
  const { originLon, originLat, cellDeg } = u.pop, span = TILE * cellDeg;
  // World x grows with longitude and y falls with latitude; find the tiles the view's corners touch.
  const [ox, oy] = project(originLon, originLat), [ex, ey] = project(originLon + span, originLat + span), tw = ex - ox, th = oy - ey;
  const c0 = Math.max(0, Math.floor((view[0] - ox) / tw)), c1 = Math.floor((view[2] - ox) / tw);
  const r0 = Math.max(0, Math.floor((oy - view[3]) / th)), r1 = Math.min(Math.ceil(u.rows / TILE) - 1, Math.floor((oy - view[1]) / th));
  const blit = (tone: Tone) => {
    for (let tr = r0; tr <= r1; tr++) for (let tc = c0; tc <= c1 && tc * TILE < u.pop.columns; tc++) {
      const img = tile(u, tone, tc, tr);
      if (img) ctx.drawImage(img, ox + tc * tw, oy - (tr + 1) * th, tw, th);
    }
  };
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.globalAlpha = share;
  ctx.clip(land);
  blit('lit');
  for (const d of dark) {
    ctx.save();
    ctx.clip(d);
    blit('dark');
    ctx.restore();
  }
  ctx.restore();
}
