// People as dots: each dot stands for a fixed number of civilians, placed where people live. Most
// dots cluster around the region's towns and the known cities inside it, the rest spread thinly over
// the countryside. Places are chosen once, so a dot stays put; the number drawn follows the region's
// people, so the dead, the fled and the called-up disappear and refugees appear where they go.

import { peopleIn, type World } from '../engine/world';
import { project, type Shapes } from './shapes';

/** Civilians one dot stands for at the finest zoom; zoomed out, each dot stands for more. */
const FINEST = 40_000;
/** Finer dots inside the showcase, the Taiwan Strait. */
const FINEST_STRAIT = 10_000;
const STRAIT = { lon0: 115, lon1: 123.5, lat0: 21.5, lat1: 30.5 };
/** Room for a region to hold this many times its snapshot people, for those who flee into it. */
const HEADROOM = 2;
/** Share of dots placed around towns and cities rather than over open country. */
const URBAN = 0.8;
const MAX_TRIES = 40;

export interface Dots {
  /** Per region: candidate places, flat [x, y, x, y, ...]. */
  readonly at: Float32Array[];
  /** Per region: the fewest civilians one dot stands for. */
  readonly finest: Float64Array;
}

export interface Town { lon: number; lat: number; pop: number }

export function buildDots(w: World, shapes: Shapes, towns: readonly Town[]): Dots {
  const probe = new OffscreenCanvas(1, 1).getContext('2d')!;
  const at: Float32Array[] = [];
  const finest = new Float64Array(w.geo.regions.length);
  const townXY = towns.map((t) => ({ xy: project(t.lon, t.lat), pop: t.pop }));
  for (const r of w.geo.regions) {
    const inStrait = r.lon > STRAIT.lon0 && r.lon < STRAIT.lon1 && r.lat > STRAIT.lat0 && r.lat < STRAIT.lat1;
    finest[r.id] = inStrait ? FINEST_STRAIT : FINEST;
    const want = r.kind === 'land' ? Math.ceil((HEADROOM * r.people0) / finest[r.id]) : 0;
    const out = new Float32Array(want * 2);
    const [x0, y0, x1, y1] = shapes.bounds[r.id];
    let seed = (r.id * 2654435761) >>> 0;
    const rand = () => ((seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296);
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
    const span = Math.min(x1 - x0, y1 - y0);
    const kernels = [{ x: shapes.centre[r.id][0], y: shapes.centre[r.id][1], w: 1, sd: Math.max(0.02, span * 0.12) }];
    if (want) {
      for (const t of townXY) {
        const [tx, ty] = t.xy;
        if (tx < x0 || tx > x1 || ty < y0 || ty > y1 || !probe.isPointInPath(shapes.paths[r.id], tx, ty)) continue;
        kernels.push({ x: tx, y: ty, w: 2 * t.pop / Math.max(1, r.people0), sd: 0.03 + 0.05 * Math.sqrt(t.pop / 5e6) });
      }
    }
    const wsum = kernels.reduce((a, k) => a + k.w, 0);
    let n = 0;
    for (let tries = 0; n < want && tries < want * MAX_TRIES; tries++) {
      let x: number, y: number;
      if (rand() < URBAN) {
        let pick = rand() * wsum, k = kernels[0];
        for (const kk of kernels) { pick -= kk.w; if (pick <= 0) { k = kk; break; } }
        x = k.x + gauss() * k.sd;
        y = k.y + gauss() * k.sd;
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
  return { at, finest };
}

/**
 * Draw each region's people, `size` world units across, one dot per `perDot` civilians (at least
 * the region's finest). Places are drawn in a random order, so any leading run is a fair sample.
 */
export function drawDots(ctx: CanvasRenderingContext2D, w: World, dots: Dots, size: number, perDot: number) {
  ctx.fillStyle = 'rgba(150,96,60,0.32)';
  for (const r of w.geo.regions) {
    const places = dots.at[r.id];
    if (!places || !places.length) continue;
    const per = Math.max(dots.finest[r.id], perDot);
    const n = Math.min(places.length / 2, Math.round(peopleIn(w.state, r.id) / per));
    for (let i = 0; i < n; i++) ctx.fillRect(places[i * 2] - size / 2, places[i * 2 + 1] - size / 2, size, size);
  }
}
