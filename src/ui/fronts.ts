// The war on the ground: where each side has got to. A front runs along the border between two
// holders at war until one side pushes into the other's district; then it is drawn inside that
// district, as far across it as the push has gone (State.push against depthKm), with the ground
// taken behind it hatched in the attacker's ink. The line eases forward or back as the push changes,
// so a front pushed over the days is seen to move, and a captured district washes in its taker's ink.

import type { Sim } from '../engine/sim';
import type { DayReport } from '../engine/report';
import { LOOK } from '../engine/knowledge';
import { STANCE, depthKm } from '../engine/world';
import { TALLY, forcesAt } from '../engine/formations';
import type { Shapes } from './shapes';
import { OWNER_INK } from './paint';
import { detail } from './motion';

/** Real seconds a front segment takes to appear or go, a pushed line to reach its new place, and a capture's wash to fade. */
const FADE_S = 1.2;
const EASE_S = 0.8;
const WASH_S = 2.5;
/** How strongly a border still shows once the front has moved off it into the district beyond. */
const LEFT_BEHIND = 0.3;

/** Strips a district is cut into along a push, for drawing its front. */
const SLICES = 40;

/** One side's push into one district, with where it comes from and the district's shape that way. */
interface Push {
  readonly region: number;
  readonly owner: number;
  readonly ink: string;
  /** The border it pushes from, or -1 when it came from the sea. */
  readonly link: number;
  /** The way it goes, and the district cut into strips that way: [offset across, near edge, far edge] each, in map units. */
  readonly dx: number;
  readonly dy: number;
  readonly slices: Float32Array;
  /** Share of the district crossed: as the engine has it today, and as drawn now. */
  share: number;
  shown: number;
  on: boolean;
}

export class Fronts {
  /** Per border link: how strongly its front shows (0 to 1), and whether it is a front today. */
  private links = new Map<number, { v: number; on: boolean; hot: boolean; left: boolean }>();
  private pushes = new Map<number, Push>();
  private washes: { region: number; ink: string; age: number }[] = [];
  private readonly borderOf = new Map<number, Path2D>();
  private readonly hatch = new Map<string, CanvasPattern>();
  /** The day and the player the fronts were last read for. */
  private read = '';
  private first = true;

  constructor(private readonly shapes: Shapes) {
    for (const b of shapes.borders) this.borderOf.set(b.link, b.path);
  }

  /** Captured districts wash in the taker's ink for a moment. */
  record(sim: Sim, rep: DayReport, seen: Uint8Array) {
    const g = sim.world.geo, p = sim.player;
    for (const c of rep.captures) {
      if (p < 0 || c.from === p || c.to === p || seen[c.region]) this.washes.push({ region: c.region, ink: OWNER_INK[g.owners[c.to].iso] ?? '#555', age: 0 });
    }
  }

  /** Re-reads the fronts once per day; eases each segment and each pushed line toward where it now is over real time. */
  update(sim: Sim, rep: DayReport, seen: Uint8Array, dt: number) {
    const w = sim.world, g = w.geo, s = w.state, O = g.owners.length, p = sim.player;
    if (`${s.day},${p}` !== this.read) {
      this.read = `${s.day},${p}`;
      const fought = new Set(rep.battles.map((b) => b.region));
      for (const v of this.pushes.values()) v.on = false;
      const left = new Set<number>();
      for (const r of g.regions) {
        const h = s.holder[r.id];
        if (r.kind !== 'land' || h < 0) continue;
        for (let b = 0; b < O; b++) {
          const km = s.push[r.id * O + b];
          if (km <= 0 || (p >= 0 && h !== p && b !== p && seen[r.id] < LOOK.watched)) continue;
          const key = r.id * O + b;
          const v = this.pushes.get(key) ?? this.pushFrom(sim, r.id, b);
          v.share = Math.min(1, km / depthKm(g, r.id));
          v.on = true;
          this.pushes.set(key, v);
          if (v.link >= 0) left.add(v.link);
        }
      }
      for (const v of this.links.values()) v.on = false;
      for (const b of this.shapes.borders) {
        const l = g.links[b.link], ha = s.holder[l.a], hb = s.holder[l.b];
        if (l.kind !== 'land' || ha < 0 || hb < 0 || ha === hb || s.stance[ha * O + hb] !== STANCE.war) continue;
        if (p >= 0 && ha !== p && hb !== p && Math.max(seen[l.a], seen[l.b]) < LOOK.watched) continue;
        const v = this.links.get(b.link) ?? { v: this.first ? 1 : 0, on: true, hot: false, left: false };
        v.on = true;
        v.hot = fought.has(l.a) || fought.has(l.b);
        v.left = left.has(b.link);
        this.links.set(b.link, v);
      }
      this.first = false;
    }
    for (const [id, v] of this.links) {
      const target = v.on ? (v.left ? LEFT_BEHIND : 1) : 0;
      v.v = target > v.v ? Math.min(target, v.v + dt / FADE_S) : Math.max(target, v.v - dt / FADE_S);
      if (!v.on && v.v === 0) this.links.delete(id);
    }
    for (const [key, v] of this.pushes) {
      const target = v.on ? v.share : 0;
      v.shown += (target - v.shown) * Math.min(1, dt / EASE_S);
      if (!v.on && v.shown < 0.01) this.pushes.delete(key);
    }
    for (const wsh of this.washes) wsh.age += dt / WASH_S;
    this.washes = this.washes.filter((wsh) => wsh.age < 1);
  }

  /**
   * Where a side's push into a district starts: the longest border with ground its side holds, or,
   * with none, the coast it landed on, facing the sea zone where its ships are (else the longest coast).
   */
  private pushFrom(sim: Sim, r: number, b: number): Push {
    const g = sim.world.geo, s = sim.world.state, O = g.owners.length, c = this.shapes.centre;
    let link = -1, from = -1, best = -1;
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], n = l.a === r ? l.b : l.a, h = s.holder[n];
      if (l.kind !== 'land' || !this.borderOf.has(g.adjLink[k]) || h < 0 || (h !== b && s.stance[h * O + b] !== STANCE.ally)) continue;
      if (l.borderKm > best) { best = l.borderKm; link = g.adjLink[k]; from = n; }
    }
    if (from < 0) {
      for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
        const l = g.links[g.adjLink[k]], n = l.a === r ? l.b : l.a;
        if (g.regions[n].kind !== 'sea') continue;
        const score = (forcesAt(sim.tally, O, n, b, TALLY.sailors) > 0 ? 1e9 : 0) + l.borderKm;
        if (score > best) { best = score; from = n; }
      }
    }
    let dx = from >= 0 ? c[r][0] - c[from][0] : 0, dy = from >= 0 ? c[r][1] - c[from][1] : -1;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    return { region: r, owner: b, ink: OWNER_INK[g.owners[b].iso] ?? '#555', link, dx, dy, slices: slice(this.shapes.outline[r], dx, dy), share: 0, shown: 0, on: true };
  }

  /** The front line inside a district: in each slice, `shown` of the way from where the slice starts to where it ends. */
  private line(v: Push, back = 0): [number, number][] {
    const px = -v.dy, py = v.dx, out: [number, number][] = [];
    for (let i = 0; i < v.slices.length; i += 3) {
      const across = v.slices[i], near = v.slices[i + 1], along = back ? near - back : near + v.shown * (v.slices[i + 2] - near);
      out.push([px * across + v.dx * along, py * across + v.dy * along]);
    }
    return out;
  }

  /** How many front segments were drawn, which regions were drawn with ground pushed into, and each push's share drawn. */
  draw(ctx: CanvasRenderingContext2D, k: number, t: number): { fronts: number; contested: number[]; pushes: { region: number; owner: number; share: number }[] } {
    const px = 1 / k, near = detail(k);
    for (const wsh of this.washes) {
      ctx.globalAlpha = 0.4 * (1 - wsh.age) ** 2;
      ctx.fillStyle = wsh.ink;
      ctx.fill(this.shapes.paths[wsh.region]);
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    let fronts = 0;
    for (const [id, v] of this.links) {
      const border = this.borderOf.get(id);
      if (!border || v.v <= 0) continue;
      fronts++;
      this.strokeFront(ctx, border, v.v, v.hot && !v.left, near, px, t, id);
    }
    const pushes: { region: number; owner: number; share: number }[] = [];
    for (const v of this.pushes.values()) {
      if (v.shown <= 0.002) continue;
      const pts = this.line(v), behind = this.line(v, 1);
      if (!pts.length) continue;
      const line = new Path2D(), band = new Path2D();
      pts.forEach(([x, y], i) => (i ? line.lineTo(x, y) : line.moveTo(x, y)));
      pts.forEach(([x, y], i) => (i ? band.lineTo(x, y) : band.moveTo(x, y)));
      for (let i = behind.length - 1; i >= 0; i--) band.lineTo(behind[i][0], behind[i][1]);
      band.closePath();
      ctx.save();
      ctx.clip(this.shapes.paths[v.region]);
      ctx.globalAlpha = 0.3 + 0.2 * near;
      ctx.fillStyle = this.pattern(ctx, v.ink, px);
      ctx.fill(band);
      ctx.globalAlpha = 1;
      this.strokeFront(ctx, line, v.on ? 1 : v.shown / Math.max(v.share, 0.01), true, near, px, t, v.region);
      ctx.restore();
      fronts++;
      pushes.push({ region: v.region, owner: v.owner, share: v.shown });
    }
    return { fronts, contested: pushes.map((x) => x.region), pushes };
  }

  /** A front in red ink over a soft glow; it breathes, faster where it is fought over, and stands still while the clock is paused. */
  private strokeFront(ctx: CanvasRenderingContext2D, path: Path2D, v: number, hot: boolean, near: number, px: number, t: number, seed: number) {
    const breath = 0.5 + 0.5 * Math.sin(t * (hot ? 3 : 1.2) + seed);
    ctx.strokeStyle = `rgba(196,82,59,${v * (hot ? 0.16 + 0.12 * breath : 0.1)})`;
    ctx.lineWidth = (hot ? 7 + 3 * breath : 6) * (0.6 + 0.4 * near) * px;
    ctx.stroke(path);
    ctx.strokeStyle = `rgba(150,48,32,${v * (0.7 + 0.2 * breath)})`;
    ctx.lineWidth = (1.4 + 0.8 * near) * px;
    ctx.stroke(path);
  }

  /** Thin diagonal strokes in the attacker's ink: ground taken, without a box around it. */
  private pattern(ctx: CanvasRenderingContext2D, ink: string, px: number): CanvasPattern {
    let pat = this.hatch.get(ink);
    if (!pat) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 8;
      const c = tile.getContext('2d')!;
      c.strokeStyle = ink;
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(-2, 10); c.lineTo(10, -2);
      c.moveTo(-2, 2); c.lineTo(2, -2);
      c.moveTo(6, 10); c.lineTo(10, 6);
      c.stroke();
      pat = ctx.createPattern(tile, 'repeat')!;
      this.hatch.set(ink, pat);
    }
    pat.setTransform(new DOMMatrix().scale(px));
    return pat;
  }
}

/**
 * A district cut into SLICES strips running the way (dx, dy) goes, across its whole width: for each,
 * its offset across and where the outline first and last crosses it. Strips the outline misses are left out.
 */
function slice(outline: Float32Array, dx: number, dy: number): Float32Array {
  const px = -dy, py = dx, n = outline.length / 2;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    const a = outline[2 * i] * px + outline[2 * i + 1] * py;
    lo = Math.min(lo, a); hi = Math.max(hi, a);
  }
  const out: number[] = [];
  for (let k = 0; k <= SLICES; k++) {
    const at = lo + ((hi - lo) * (k + (k === 0 ? 0.01 : k === SLICES ? -0.01 : 0))) / SLICES;
    let near = Infinity, far = -Infinity;
    for (let i = 0; i < n - 1; i++) {
      const x0 = outline[2 * i], y0 = outline[2 * i + 1], x1 = outline[2 * i + 2], y1 = outline[2 * i + 3];
      const a0 = x0 * px + y0 * py - at, a1 = x1 * px + y1 * py - at;
      if ((a0 < 0) === (a1 < 0)) continue;
      const u = a0 / (a0 - a1), d = (x0 + (x1 - x0) * u) * dx + (y0 + (y1 - y0) * u) * dy;
      near = Math.min(near, d); far = Math.max(far, d);
    }
    if (near < far) out.push(at, near, far);
  }
  return Float32Array.from(out);
}
