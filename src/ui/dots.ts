// People as dots: each dot stands for a fixed number of civilians, scattered inside its region.
// Places are chosen once, so a dot stays put; the number drawn follows the region's people, so the
// dead, the fled and the called-up disappear from where they lived and refugees appear where they go.

import { peopleIn, type World } from '../engine/world';
import type { Shapes } from './shapes';

/** Civilians one dot stands for at the finest zoom; zoomed out, each dot stands for more. */
const FINEST = 40_000;
/** Room for a region to hold this many times its snapshot people, for those who flee into it. */
const HEADROOM = 2;
const MAX_TRIES = 40;

export interface Dots {
  /** Per region: candidate places, flat [x, y, x, y, ...]. */
  readonly at: Float32Array[];
}

export function buildDots(w: World, shapes: Shapes): Dots {
  const probe = new OffscreenCanvas(1, 1).getContext('2d')!;
  const at: Float32Array[] = [];
  for (const r of w.geo.regions) {
    const want = r.kind === 'land' ? Math.ceil((HEADROOM * r.people0) / FINEST) : 0;
    const out = new Float32Array(want * 2);
    const [x0, y0, x1, y1] = shapes.bounds[r.id];
    let seed = (r.id * 2654435761) >>> 0;
    const rand = () => ((seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296);
    let n = 0;
    for (let tries = 0; n < want && tries < want * MAX_TRIES; tries++) {
      const x = x0 + rand() * (x1 - x0), y = y0 + rand() * (y1 - y0);
      if (!probe.isPointInPath(shapes.paths[r.id], x, y)) continue;
      out[n * 2] = x;
      out[n * 2 + 1] = y;
      n++;
    }
    at[r.id] = out.subarray(0, n * 2);
  }
  return { at };
}

/**
 * Draw each region's people, `size` world units across, one dot per `perDot` civilians (at least
 * FINEST). Places are random, so any leading run of them is an even scatter at a coarser scale.
 */
export function drawDots(ctx: CanvasRenderingContext2D, w: World, dots: Dots, size: number, perDot: number) {
  const per = Math.max(FINEST, perDot);
  ctx.fillStyle = 'rgba(31,42,51,0.45)';
  for (const r of w.geo.regions) {
    const places = dots.at[r.id];
    if (!places || !places.length) continue;
    const n = Math.min(places.length / 2, Math.round(peopleIn(w.state, r.id) / per));
    for (let i = 0; i < n; i++) ctx.fillRect(places[i * 2] - size / 2, places[i * 2 + 1] - size / 2, size, size);
  }
}
