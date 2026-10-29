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

const day = (d: number) => shortDate(d);
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** The arrival as the plan gave it when the order was made: the first wave's day, and the last's when later. */
export function arrivalWords(g: Geography, its: readonly Intent[]): string {
  const first = Math.min(...its.map((it) => it.eta.first)), last = Math.max(...its.map((it) => it.eta.last));
  const to = its[0].path[its[0].path.length - 1], beach = its.find((it) => it.beach >= 0)?.beach ?? -1;
  const head = beach === to ? `Ashore ${day(first)}` : its[0].verb === 'take' && beach < 0 ? `There ${day(first)}` : `Arrives ${day(first)}`;
  const foot = [beach >= 0 && beach !== to ? `lands at ${g.regions[beach].name}` : '', last > first ? `last wave ${day(last)}` : ''].filter(Boolean).join(', ');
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
    const pts = it.path.slice(rear).map((r) => centre[r]);
    if (pts.length < 2) continue;
    const now = travelling.get(it.id);
    if (now && rear === it.at) pts[0] = now;
    const b = it.beach >= 0 ? it.path.indexOf(it.beach) : -1;
    const beach = b > rear ? shore(centre[it.path[b - 1]], centre[it.beach]) : null;
    const to = it.path[it.path.length - 1];
    routes.push({ intent: it.id, to, pts, posture: it.origin === 'posture', beach });
    if (it.origin === 'posture') continue;
    sentTo.set(to, [...(sentTo.get(to) ?? []), it]);
    if (it.stall) {
      const text = capital(stallText(g, it.stall));
      if (!written.some((x) => x.kind === 'knot' && x.text === text)) written.push({ kind: 'knot', region: it.stall.region, text });
    }
  }
  for (const [to, its] of sentTo) written.push({ kind: 'arrival', region: to, text: arrivalWords(g, its) });
  return { routes, written };
}

/** The point seven tenths of the way from the sea zone's centre to the beach district's: about where the coast lies. */
const shore = ([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]) => ({ x: ax + (bx - ax) * 0.7, y: ay + (by - ay) * 0.7, ang: Math.atan2(by - ay, bx - ax) });

/** A pencil line through the points: a firm stroke and a fainter one a hair off it, as a soft lead leaves. */
export function pencilStroke(ctx: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], px: number, ink = 1) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [w, alpha, wobble] of [[1.5, 0.8, 0], [0.7, 0.32, 0.8]] as const) {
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

/** The roads, their arrowheads, the beach ticks and the knots where troops wait; returns the segments drawn. */
export function drawRoutes(ctx: CanvasRenderingContext2D, pencil: Pencil, centre: readonly (readonly [number, number])[], px: number): number {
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
  for (const w of pencil.written) if (w.kind === 'knot') knot(ctx, centre[w.region], px);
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

/** A loop in the line where troops wait, as a hand turns the pencil round once. */
function knot(ctx: CanvasRenderingContext2D, [x, y]: readonly [number, number], px: number) {
  ctx.strokeStyle = `rgba(${GRAPHITE},0.85)`;
  ctx.lineWidth = 1.3 * px;
  ctx.beginPath();
  ctx.ellipse(x, y - 4.5 * px, 4 * px, 4.5 * px, 0, 0, Math.PI * 2);
  ctx.stroke();
}
