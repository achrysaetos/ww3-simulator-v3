// The theatre as a plane in kilometres, a raster of land and ground, and routes over it.

import theatre from './theatre.json';

export interface Pt { x: number; y: number }

const [LON0, LON1, LAT0, LAT1] = theatre.box;
const KX = 111.32 * Math.cos(((LAT0 + LAT1) / 2) * Math.PI / 180), KY = 110.57;
export const project = (lon: number, lat: number): Pt => ({ x: (lon - LON0) * KX, y: (LAT1 - lat) * KY });
export const unproject = (p: Pt): [number, number] => [LON0 + p.x / KX, LAT1 - p.y / KY];
export const WIDTH_KM = (LON1 - LON0) * KX, HEIGHT_KM = (LAT1 - LAT0) * KY;
export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** guess: 4 km cells, fine enough that Kinmen and Penghu exist and a route search stays a few milliseconds. */
export const CELL = 4;
export const GW = Math.ceil(WIDTH_KM / CELL), GH = Math.ceil(HEIGHT_KM / CELL);

export const OWNER_CODE: Record<string, number> = { CHN: 1, TWN: 2 };

export interface Ground {
  /** 0 sea, 1 land. */
  land: Uint8Array;
  /** 0 none, 1 China, 2 Taiwan, 3 anyone else. */
  owner: Uint8Array;
  /** ETOPO1 ruggedness of the region under the cell, 400 m of relief = 1 (measured, world.json). */
  rug: Float32Array;
  /** Connected component id per cell: a landmass for land, a body of water for sea. */
  mass: Int32Array;
  /** The component id of the open sea, the largest body of water; ships sail only on it. */
  ocean: number;
}

export type Ring = number[];

/** Land outlines in plane kilometres, each ring a flat x, y list, with its owner and ruggedness. */
export const LAND: { owner: string; rug: number; rings: Float32Array[] }[] = theatre.land.map((r) => ({
  owner: r.owner, rug: r.rug,
  rings: r.rings.map((ring) => {
    const a = new Float32Array(ring.length);
    for (let i = 0; i < ring.length; i += 2) { const p = project(ring[i], ring[i + 1]); a[i] = p.x; a[i + 1] = p.y; }
    return a;
  }),
}));

export function ringPath(rings: Float32Array[]): Path2D {
  const p = new Path2D();
  for (const r of rings) {
    p.moveTo(r[0], r[1]);
    for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]);
    p.closePath();
  }
  return p;
}

/** The raster, drawn once by the browser: each region filled in a colour that encodes owner and ruggedness (ImageData is not premultiplied, so channels read directly). */
export function buildGround(): Ground {
  const cv = document.createElement('canvas');
  cv.width = GW; cv.height = GH;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(1 / CELL, 1 / CELL);
  for (const r of LAND) {
    const code = OWNER_CODE[r.owner] ?? 3;
    ctx.fillStyle = `rgb(${code * 60},${Math.min(255, Math.round(r.rug * 160))},255)`;
    ctx.fill(ringPath(r.rings));
  }
  const px = ctx.getImageData(0, 0, GW, GH).data, n = GW * GH;
  const g: Ground = { land: new Uint8Array(n), owner: new Uint8Array(n), rug: new Float32Array(n), mass: new Int32Array(n), ocean: 0 };
  for (let i = 0; i < n; i++) {
    if (px[i * 4 + 3] < 128) continue;
    g.land[i] = 1;
    g.owner[i] = Math.max(1, Math.min(3, Math.round(px[i * 4] / 60)));
    g.rug[i] = px[i * 4 + 1] / 160;
  }
  let id = 0;
  const stack: number[] = [], size: number[] = [];
  for (let s = 0; s < n; s++) {
    if (g.mass[s]) continue;
    const kind = g.land[s];
    let count = 1;
    g.mass[s] = ++id; stack.push(s);
    while (stack.length) {
      const c = stack.pop()!, cx = c % GW, cy = (c - cx) / GW;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, y = cy + dy, k = y * GW + x;
        if (x < 0 || y < 0 || x >= GW || y >= GH || g.land[k] !== kind || g.mass[k]) continue;
        g.mass[k] = id; stack.push(k); count++;
      }
    }
    size[id] = kind ? 0 : count;
  }
  g.ocean = size.indexOf(Math.max(...size.filter((x) => x !== undefined)));
  return g;
}

export const cellOf = (p: Pt) => {
  const x = Math.max(0, Math.min(GW - 1, Math.floor(p.x / CELL))), y = Math.max(0, Math.min(GH - 1, Math.floor(p.y / CELL)));
  return y * GW + x;
};
export const centreOf = (c: number): Pt => ({ x: ((c % GW) + 0.5) * CELL, y: (Math.floor(c / GW) + 0.5) * CELL });

export type Medium = 'land' | 'sea';
const passable = (g: Ground, c: number, m: Medium) => (m === 'land' ? g.land[c] === 1 : g.mass[c] === g.ocean);

/** The nearest cell of the medium to p (on landmass `mass` and owner code `owner` when given), by a widening ring search. */
export function nearestCell(g: Ground, p: Pt, m: Medium, mass = 0, owner = 0): number {
  const c0 = cellOf(p), cx = c0 % GW, cy = Math.floor(c0 / GW);
  const ok = (c: number) => passable(g, c, m) && (!mass || g.mass[c] === mass) && (!owner || g.owner[c] === owner);
  if (ok(c0)) return c0;
  for (let r = 1; r < 120; r++) {
    let best = -1, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
      const c = y * GW + x;
      if (ok(c) && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = c; }
    }
    if (best >= 0) return best;
  }
  return c0;
}

/** True when the straight segment a to b stays on the medium, sampled every half cell. */
export function clear(g: Ground, a: Pt, b: Pt, m: Medium): boolean {
  const n = Math.ceil(dist(a, b) / (CELL / 2));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (!passable(g, cellOf({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }), m)) return false;
  }
  return true;
}

/** guess: rough ground slows a march threefold at ruggedness 1 (mountain roads, no cross-country). */
export const roughCost = (rug: number) => 1 + 2 * Math.min(1.5, rug);

/**
 * A route from a to b over one medium: A* on the raster (land weighted by ruggedness), then pulled
 * tight into the fewest straight legs that stay on the medium. Returns waypoints after a, ending at b
 * snapped onto the medium, or null when no route exists.
 */
export function route(g: Ground, a: Pt, b: Pt, m: Medium): Pt[] | null {
  const s = nearestCell(g, a, m), mass = m === 'land' ? g.mass[s] : 0, t = nearestCell(g, b, m, mass);
  if (s === t) return [centreOf(t)];
  const n = GW * GH, cost = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1);
  const heap = new Heap();
  const tx = t % GW, ty = Math.floor(t / GW);
  const h = (c: number) => Math.hypot((c % GW) - tx, Math.floor(c / GW) - ty);
  cost[s] = 0; heap.push(s, h(s));
  while (heap.size) {
    const c = heap.pop();
    if (c === t) break;
    const cx = c % GW, cy = (c - cx) / GW;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
      const k = y * GW + x;
      if (!passable(g, k, m)) continue;
      const step = (dx && dy ? Math.SQRT2 : 1) * (m === 'land' ? roughCost(g.rug[k]) : 1);
      const nc = cost[c] + step;
      if (nc < cost[k]) { cost[k] = nc; from[k] = c; heap.push(k, nc + h(k)); }
    }
  }
  if (from[t] < 0) return null;
  const cells: number[] = [];
  for (let c = t; c !== s; c = from[c]) cells.push(c);
  cells.reverse();
  const pts = cells.map(centreOf);
  const end = m === 'land' && passable(g, cellOf(b), m) && g.mass[cellOf(b)] === mass ? b : pts[pts.length - 1];
  pts[pts.length - 1] = end;
  const out: Pt[] = [];
  let at = a;
  let i = 0;
  while (i < pts.length) {
    let j = pts.length - 1;
    while (j > i && !(clear(g, at, pts[j], m) && (m === 'sea' || flatEnough(g, at, pts[j])))) j--;
    out.push(pts[j]);
    at = pts[j];
    i = j + 1;
  }
  return out;
}

/** A pulled leg on land must not cut across ground much rougher than the A* path it replaces. */
function flatEnough(g: Ground, a: Pt, b: Pt): boolean {
  const n = Math.ceil(dist(a, b) / CELL);
  for (let i = 1; i < n; i++) {
    const t = i / n, c = cellOf({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    if (g.rug[c] > Math.max(g.rug[cellOf(a)], g.rug[cellOf(b)]) + 0.25) return false;
  }
  return true;
}

class Heap {
  private k: number[] = [];
  private p: number[] = [];
  get size() { return this.k.length; }
  push(key: number, pri: number) {
    const k = this.k, p = this.p;
    let i = k.length;
    k.push(key); p.push(pri);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (p[up] <= pri) break;
      k[i] = k[up]; p[i] = p[up]; i = up;
    }
    k[i] = key; p[i] = pri;
  }
  pop(): number {
    const k = this.k, p = this.p, top = k[0], lk = k.pop()!, lp = p.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= k.length) break;
        if (c + 1 < k.length && p[c + 1] < p[c]) c++;
        if (p[c] >= lp) break;
        k[i] = k[c]; p[i] = p[c]; i = c;
      }
      k[i] = lk; p[i] = lp;
    }
    return top;
  }
}
