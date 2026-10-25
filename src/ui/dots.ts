// People as dots: each dot stands for a fixed number of civilians, scattered where the population
// grid says people live inside the region. Places are chosen once, so a dot stays put; the number
// drawn follows the region's people, so the dead, the fled and the called-up disappear and refugees
// appear where they go.

import { peopleIn, type World } from '../engine/world';
import { project, type Geometry, type Shapes } from './shapes';
import type { PopGrid } from './sites';

/** Civilians one dot stands for at the finest zoom; zoomed out, each dot stands for more. */
const FINEST = 40_000;
/** Finer dots inside the showcase, the Taiwan Strait. */
const FINEST_STRAIT = 10_000;
const STRAIT = { lon0: 115, lon1: 123.5, lat0: 21.5, lat1: 30.5 };
/** Room for a region to hold this many times its snapshot people, for those who flee into it. */
const HEADROOM = 2;
/** Each population cell is split this many times each way, so a coastal cell's people stay ashore. */
const SPLIT = 2;
const MAX_TRIES = 40;

export interface Dots {
  /** Per region: candidate places, flat [x, y, x, y, ...]. */
  readonly at: Float32Array[];
  /** Per region: the fewest civilians one dot stands for. */
  readonly finest: Float64Array;
  /** Per region: its bounding box in world coordinates. */
  readonly bounds: readonly (readonly [number, number, number, number])[];
}

/** A fine lon/lat grid over the population grid, each cell holding the region its centre falls in, or -1. */
interface RegionGrid { readonly lon0: number; readonly lat0: number; readonly res: number; readonly cols: number; readonly rows: number; readonly region: Int32Array }

/** Even-odd scanline fill of every region's outline at the centres of a fine grid; exact and deterministic. */
function regionGrid(w: World, geometry: Geometry, pop: PopGrid): RegionGrid {
  const res = pop.cellDeg / SPLIT, cols = pop.columns * SPLIT;
  const rows = (Math.floor(pop.cells.reduce((a, b) => Math.max(a, b), 0) / pop.columns) + 1) * SPLIT;
  const lon0 = pop.originLon, lat0 = pop.originLat;
  const region = new Int32Array(cols * rows).fill(-1);
  for (const f of geometry.features) {
    if (w.geo.regions[f.id]?.kind !== 'land') continue;
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][][];
    const cross = new Map<number, number[]>();
    for (const poly of polys) for (const ring of poly) {
      for (let i = 0; i < ring.length; i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
        if (ay === by) continue;
        const lo = Math.min(ay, by), hi = Math.max(ay, by);
        for (let j = Math.max(0, Math.ceil((lo - lat0) / res - 0.5)); j < rows; j++) {
          const lat = lat0 + (j + 0.5) * res;
          if (lat >= hi) break;
          if (lat < lo) continue;
          const list = cross.get(j) ?? [];
          list.push(ax + ((lat - ay) * (bx - ax)) / (by - ay));
          cross.set(j, list);
        }
      }
    }
    for (const [j, xs] of cross) {
      xs.sort((a, b) => a - b);
      for (let n = 0; n + 1 < xs.length; n += 2) {
        const i0 = Math.max(0, Math.ceil((xs[n] - lon0) / res - 0.5)), i1 = Math.min(cols, Math.ceil((xs[n + 1] - lon0) / res - 0.5));
        region.fill(f.id, j * cols + i0, j * cols + Math.max(i0, i1));
      }
    }
  }
  return { lon0, lat0, res, cols, rows, region };
}

export function buildDots(w: World, shapes: Shapes, geometry: Geometry, pop: PopGrid): Dots {
  const probe = new OffscreenCanvas(1, 1).getContext('2d')!;
  const grid = regionGrid(w, geometry, pop);
  // Per region, the fine cells people live in and how many live in each.
  const cellsOf: number[][] = w.geo.regions.map(() => []), peopleOf: number[][] = w.geo.regions.map(() => []);
  for (let c = 0; c < pop.cells.length; c++) {
    const key = pop.cells[c], row = Math.floor(key / pop.columns), col = key % pop.columns;
    for (let dy = 0; dy < SPLIT; dy++) for (let dx = 0; dx < SPLIT; dx++) {
      const fine = (row * SPLIT + dy) * grid.cols + col * SPLIT + dx, r = grid.region[fine];
      if (r < 0) continue;
      cellsOf[r].push(fine);
      peopleOf[r].push(pop.people[c] / (SPLIT * SPLIT));
    }
  }
  const at: Float32Array[] = [];
  const finest = new Float64Array(w.geo.regions.length);
  for (const r of w.geo.regions) {
    const inStrait = r.lon > STRAIT.lon0 && r.lon < STRAIT.lon1 && r.lat > STRAIT.lat0 && r.lat < STRAIT.lat1;
    finest[r.id] = inStrait ? FINEST_STRAIT : FINEST;
    const want = r.kind === 'land' ? Math.ceil((HEADROOM * r.people0) / finest[r.id]) : 0;
    const out = new Float32Array(want * 2);
    const [x0, y0, x1, y1] = shapes.bounds[r.id];
    let seed = (r.id * 2654435761) >>> 0;
    const rand = () => ((seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296);
    const cells = cellsOf[r.id], cum = new Float64Array(cells.length);
    peopleOf[r.id].reduce((a, p, i) => (cum[i] = a + p), 0);
    const total = cum.length ? cum[cum.length - 1] : 0;
    let n = 0;
    for (let tries = 0; n < want && tries < want * MAX_TRIES; tries++) {
      let x: number, y: number;
      if (total > 0) {
        const pick = rand() * total;
        let lo = 0, hi = cum.length - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < pick) lo = mid + 1; else hi = mid; }
        const fine = cells[lo];
        [x, y] = project(grid.lon0 + (fine % grid.cols + rand()) * grid.res, grid.lat0 + (Math.floor(fine / grid.cols) + rand()) * grid.res);
      } else {
        x = x0 + rand() * (x1 - x0);
        y = y0 + rand() * (y1 - y0);
      }
      if (!probe.isPointInPath(shapes.paths[r.id], x, y)) continue;
      out[n * 2] = x;
      out[n * 2 + 1] = y;
      n++;
    }
    at[r.id] = out.subarray(0, n * 2);
  }
  return { at, finest, bounds: shapes.bounds };
}

/**
 * Draw each region's people inside `box` (world [x0, y0, x1, y1]), `size` world units across, one
 * dot per `perDot` civilians (at least the region's finest). Places are drawn in a random order, so
 * any leading run is a fair sample.
 */
export function drawDots(ctx: CanvasRenderingContext2D, w: World, dots: Dots, size: number, perDot: number, box: readonly [number, number, number, number]) {
  ctx.fillStyle = 'rgba(150,96,60,0.32)';
  for (const r of w.geo.regions) {
    const places = dots.at[r.id];
    if (!places || !places.length) continue;
    const [x0, y0, x1, y1] = dots.bounds[r.id];
    if (x1 < box[0] || x0 > box[2] || y1 < box[1] || y0 > box[3]) continue;
    const per = Math.max(dots.finest[r.id], perDot);
    const n = Math.min(places.length / 2, Math.round(peopleIn(w.state, r.id) / per));
    for (let i = 0; i < n; i++) ctx.fillRect(places[i * 2] - size / 2, places[i * 2 + 1] - size / 2, size, size);
  }
}
