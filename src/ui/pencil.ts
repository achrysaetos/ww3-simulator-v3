// The commander's pencil: the player's own orders on the move, drawn along the rest of their road
// with the arrival stamped at the end, a knot with the words where the troops wait, and a few ticks
// across the line where they come ashore. Orders a posture gave draw in lighter pencil and say nothing.
// Habits and other nations' orders are never drawn: what the player sees of those comes through intel.

import type { Sim } from '../engine/sim';
import { stallText, type Intent } from '../engine/orders';
import type { Geography } from '../engine/world';
import { shortDate } from './marks';

/** One live order's road as drawn, in world coordinates, from its rearmost wave to where it was sent. */
export interface Route {
  readonly intent: number;
  readonly to: number;
  readonly pts: readonly (readonly [number, number])[];
  readonly posture: boolean;
  /** Where on the road the troops come ashore and the road's heading there, or null when it never crosses water or the beach is behind them. */
  readonly beach: { readonly x: number; readonly y: number; readonly ang: number } | null;
}

/** Words the pencil writes: the arrival stamped at a road's end, or the stall at its knot. */
export interface Written {
  readonly kind: 'arrival' | 'knot';
  readonly region: number;
  readonly text: string;
}

export interface Pencil {
  readonly routes: readonly Route[];
  readonly written: readonly Written[];
}

const GRAPHITE = '89,97,106';
/** The scale (window.game's k) from which the pencil's words show: the theatre view, as stamps do (designs/look.md section 3). */
export const PENCIL_WORDS_K = 45;
/** How strongly a posture's road is drawn against one the player gave. */
const POSTURE_INK = 0.45;

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** The arrival as the plan gave it when the order was made: the first wave's day, the last's when later, and how late the last now is. */
function arrivalWords(g: Geography, its: readonly Intent[], today: number): string {
  const first = Math.min(...its.map((it) => it.eta.first)), last = Math.max(...its.map((it) => it.eta.last));
  const to = its[0].path[its[0].path.length - 1], beach = its.find((it) => it.beach >= 0)?.beach ?? -1;
  const head = `${beach === to ? 'Ashore' : 'Arrives'} ${shortDate(first)}`;
  const late = today - last;
  const foot = [beach >= 0 && beach !== to ? `lands at ${g.regions[beach].name}` : '', last > first ? `last wave ${shortDate(last)}` : '', late > 0 ? `${late} ${late === 1 ? 'day' : 'days'} late` : ''].filter(Boolean).join(', ');
  return foot ? `${head}\n${foot}` : head;
}

/**
 * The player's live orders as the pencil draws them: each road from its rearmost wave (or, for a group
 * on its way, from where it is now), the arrivals stamped once per place sent to, and the stalls.
 */
export function pencilOf(sim: Sim, centre: readonly (readonly [number, number])[], travelling: ReadonlyMap<number, readonly [number, number]>): Pencil {
  const g = sim.world.geo, f = sim.world.state.forms;
  const routes: Route[] = [], written: Written[] = [], sentTo = new Map<number, Intent[]>();
  for (const it of sim.intents) {
    if (it.status !== 'moving' || it.owner !== sim.player || it.origin === 'habit') continue;
    const rear = Math.min(it.at, ...it.forms.map((i) => f.hop[i]));
    // A single sea zone between two shores is crossed straight: its centre may lie far out to sea.
    const sea = (i: number) => g.regions[it.path[i]]?.kind === 'sea';
    const kept = it.path.map((_, i) => i).filter((i) => i >= rear && (i === rear || !sea(i) || sea(i - 1) || sea(i + 1)));
    const pts = kept.map((i) => centre[it.path[i]]);
    if (pts.length < 2) continue;
    const now = travelling.get(it.id);
    if (now && rear === it.at) pts[0] = now;
    const b = it.beach >= 0 ? kept.indexOf(it.path.indexOf(it.beach)) : -1;
    const beach = b > 0 ? shore(pts[b - 1], pts[b]) : null;
    const to = it.path[it.path.length - 1];
    routes.push({ intent: it.id, to, pts, posture: it.origin === 'posture', beach });
    if (it.origin === 'posture') continue;
    sentTo.set(to, [...(sentTo.get(to) ?? []), it]);
    if (it.stall) {
      const text = capital(stallText(g, it.stall));
      if (!written.some((x) => x.kind === 'knot' && x.text === text)) written.push({ kind: 'knot', region: it.stall.region, text });
    }
  }
  for (const [to, its] of sentTo) written.push({ kind: 'arrival', region: to, text: arrivalWords(g, its, sim.world.state.day) });
  return { routes, written };
}

/** The point four fifths of the way from the road's last point at sea, or its port, to the beach district's centre: about where the coast lies. */
const shore = ([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]) => ({ x: ax + (bx - ax) * 0.8, y: ay + (by - ay) * 0.8, ang: Math.atan2(by - ay, bx - ax) });

/** A pencil line through the points: a firm stroke and a fainter one a hair off it, as a soft lead leaves. */
export function pencilStroke(ctx: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], px: number, ink = 1) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [w, alpha, wobble] of [[1.8, 0.82, 0], [0.8, 0.35, 0.9]] as const) {
    ctx.strokeStyle = `rgba(${GRAPHITE},${(alpha * ink).toFixed(2)})`;
    ctx.lineWidth = w * px;
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const j = (((i * 7919) % 11) / 11 - 0.5) * wobble * px;
      if (i === 0) ctx.moveTo(x + j, y - j);
      else ctx.lineTo(x + j, y - j);
    });
    ctx.stroke();
  }
}

/** The roads, their arrowheads and the beach ticks, under the tokens; returns the segments drawn. The words and knots are set over them by marks.ts. */
export function drawRoutes(ctx: CanvasRenderingContext2D, pencil: Pencil, px: number): number {
  let segments = 0;
  for (const r of pencil.routes) {
    const ink = r.posture ? POSTURE_INK : 1, pts = r.pts;
    pencilStroke(ctx, pts, px, ink);
    segments += pts.length - 1;
    const [ax, ay] = pts[pts.length - 2], [bx, by] = pts[pts.length - 1];
    const ang = Math.atan2(by - ay, bx - ax), head = 7 * px;
    ctx.fillStyle = `rgba(${GRAPHITE},${(0.85 * ink).toFixed(2)})`;
    ctx.beginPath();
    ctx.moveTo(bx + px, by);
    ctx.lineTo(bx - head * Math.cos(ang - 0.42), by - head * Math.sin(ang - 0.42));
    ctx.lineTo(bx - head * 0.7 * Math.cos(ang), by - head * 0.7 * Math.sin(ang));
    ctx.lineTo(bx - head * Math.cos(ang + 0.42), by - head * Math.sin(ang + 0.42));
    ctx.closePath();
    ctx.fill();
    if (r.beach) beachTicks(ctx, r.beach, px, ink);
  }
  return segments;
}

/** Three short ticks across the road where it meets the beach. */
function beachTicks(ctx: CanvasRenderingContext2D, { x, y, ang }: NonNullable<Route['beach']>, px: number, ink: number) {
  const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy * 4 * px, ny = ux * 4 * px;
  ctx.strokeStyle = `rgba(${GRAPHITE},${(0.85 * ink).toFixed(2)})`;
  ctx.lineWidth = 1.1 * px;
  ctx.beginPath();
  for (const d of [-3, 0, 3]) {
    const cx = x + ux * d * px, cy = y + uy * d * px;
    ctx.moveTo(cx - nx, cy - ny);
    ctx.lineTo(cx + nx, cy + ny);
  }
  ctx.stroke();
}
