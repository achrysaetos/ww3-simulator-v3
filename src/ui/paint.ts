// Painting the map: colours, region fills, the marks of war, moving orders and labels. Every
// function draws in world coordinates on a context the caller has already transformed.

import type { Sim } from '../engine/sim';
import type { DayReport } from '../engine/report';
import type { Group } from './badges';
import { SIGHT } from '../engine/knowledge';
import { KIND, cell, moodOf, type Geography, type World } from '../engine/world';

export const OWNER_COLOURS: Record<string, string> = {
  CHN: '#dba08e', TWN: '#8fb4dc', JPN: '#e3bfcc', KOR: '#9fcab3', PRK: '#bfaedd', RUS: '#cfc6ad', USA: '#5f7fa6',
};
export const NEUTRAL = '#dcd6c8';
export const SEA = '#dde6ec';

/** A hex colour scaled toward black, so badges stand out on ground of the same nation. */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.round(v * k).toString(16).padStart(2, '0');
  return `#${c(n >> 16)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

function condition(w: World, rep: DayReport, r: number): number {
  const o = w.state.holder[r];
  if (o < 0) return 1;
  const g = w.geo;
  const people = w.state.amount[cell(r, KIND.people)];
  const foodDays = people > 0 ? w.state.amount[cell(r, KIND.food)] / people / g.foodTargetDays[o] : 1;
  const cap = w.state.amount[cell(r, KIND.capacity)];
  const out = cap > 0 ? rep.output[r] / cap : 1;
  return Math.min(1, foodDays, rep.energyMet[r], moodOf(w, r) / 0.6, out || 1);
  }

/** Land in its holder's colour; the player's own land tinted by condition. */
export function regionFill(w: World, rep: DayReport, player: number, r: number): string {
  const g = w.geo;
  const reg = g.regions[r];
  if (reg.kind === 'sea') return SEA;
  const o = w.state.holder[r];
  const base = o >= 0 ? OWNER_COLOURS[g.owners[o].iso] ?? NEUTRAL : NEUTRAL;
  if (o >= 0 && o === player) {
    const c = condition(w, rep, r);
    if (c < 0.6) return '#d9775f';
    if (c < 0.85) return '#e3b25f';
  }
  return base;
}

/**
 * Denied sea lanes as red lines along their sea zones, where the nation watches them, and rings
 * where battles are fought anywhere it sees at all: fighting is news, an enemy's orders are not.
 */
export function drawWar(ctx: CanvasRenderingContext2D, sim: Sim, rep: DayReport, seen: Uint8Array, centre: readonly [number, number][], px: number) {
  const g = sim.world.geo, s = sim.world.state;
  ctx.lineWidth = 2 * px;
  for (const lane of g.lanes) {
    const open = rep.laneOpen[lane.id];
    if (open > 0.95 || lane.via.length === 0) continue;
    if (sim.player >= 0 && s.holder[lane.to] !== sim.player && seen[lane.to] < SIGHT.watched) continue;
    ctx.strokeStyle = `rgba(180,68,47,${0.15 + 0.5 * (1 - open)})`;
    ctx.beginPath();
    lane.via.forEach((z, i) => {
      const [x, y] = centre[z];
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.lineTo(...centre[lane.to]);
    ctx.stroke();
  }
  for (const b of rep.battles) {
    if (!seen[b.region]) continue;
    const [x, y] = centre[b.region];
    ctx.strokeStyle = 'rgba(180,68,47,0.9)';
    ctx.lineWidth = 2.5 * px;
    ctx.beginPath();
    ctx.arc(x, y, 9 * px, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/**
 * Moving groups as arrows along their remaining path: solid for your orders, dashed for habits.
 * Strikes on one target merge into one arc from where their planes come from on average. Foreign
 * orders show only where the nation watches the ground; satellites count forces, not intentions.
 */
export function drawIntents(ctx: CanvasRenderingContext2D, sim: Sim, seen: Uint8Array, centre: readonly [number, number][], px: number) {
  const p = sim.player;
  const raids = new Map<string, { to: number; x: number; y: number; planes: number }>();
  for (const it of sim.intents) {
    if (it.status !== 'striking' || !(it.owner === p || p < 0 || Math.max(seen[it.path[0]], seen[it.path[1]]) >= SIGHT.watched)) continue;
    const key = `${it.owner},${it.path[1]}`;
    const raid = raids.get(key) ?? { to: it.path[1], x: 0, y: 0, planes: 0 };
    const [x, y] = centre[it.path[0]], w = Math.max(1, it.carry[2]);
    raid.x += x * w;
    raid.y += y * w;
    raid.planes += w;
    raids.set(key, raid);
  }
  for (const raid of raids.values()) {
    const ax = raid.x / raid.planes, ay = raid.y / raid.planes, [bx, by] = centre[raid.to];
    const mx = (ax + bx) / 2 - (by - ay) * 0.2, my = (ay + by) / 2 + (bx - ax) * 0.2;
    ctx.strokeStyle = 'rgba(180,68,47,0.75)';
    ctx.lineWidth = (1 + 0.4 * Math.log10(raid.planes)) * px;
    ctx.setLineDash([2 * px, 3 * px]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(mx, my, bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1.4 * px;
    ctx.beginPath();
    ctx.arc(bx, by, 5 * px, 0, Math.PI * 2);
    ctx.moveTo(bx - 8 * px, by); ctx.lineTo(bx + 8 * px, by);
    ctx.moveTo(bx, by - 8 * px); ctx.lineTo(bx, by + 8 * px);
    ctx.stroke();
  }
  for (const it of sim.intents) {
    if (it.status !== 'moving') continue;
    const own = it.owner === p || p < 0;
    if (!own && seen[it.path[it.at]] < SIGHT.watched) continue;
    const pts = it.path.slice(it.at).map((r) => centre[r]);
    if (pts.length < 2) continue;
    ctx.strokeStyle = own ? (it.origin === 'will' ? 'rgba(31,42,51,0.85)' : 'rgba(31,42,51,0.45)') : 'rgba(180,68,47,0.8)';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = (it.origin === 'will' ? 2.2 : 1.4) * px;
    ctx.setLineDash(it.origin === 'will' ? [] : [5 * px, 4 * px]);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.setLineDash([]);
    const [ax, ay] = pts[pts.length - 2], [bx, by] = pts[pts.length - 1];
    const ang = Math.atan2(by - ay, bx - ax), head = 7 * px;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - head * Math.cos(ang - 0.45), by - head * Math.sin(ang - 0.45));
    ctx.lineTo(bx - head * Math.cos(ang + 0.45), by - head * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
  }
}

/** Place names, biggest places first, each skipped where it would cover a badge or another name. */
export function drawLabels(ctx: CanvasRenderingContext2D, g: Geography, centre: readonly [number, number][], k: number, px: number, badges: readonly Group[]) {
  if (k < 40) return;
  ctx.font = `italic ${11.5 * px}px "IBM Plex Serif", Georgia, serif`;
  ctx.fillStyle = 'rgba(31,42,51,0.75)';
  ctx.textAlign = 'center';
  const minPeople = k > 120 ? 0 : k > 70 ? 2e6 : 6e6;
  type Box = { x0: number; y0: number; x1: number; y1: number };
  const taken: Box[] = badges.map((b) => ({ x0: b.x - b.radius * px, y0: b.y - b.radius * 1.25 * px, x1: b.x + b.radius * px, y1: b.y + (b.radius + 13) * px }));
  const hits = (a: Box) => taken.some((b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1);
  const places = g.regions.filter((r) => r.kind === 'land' && r.people0 >= minPeople).sort((a, b) => b.people0 - a.people0);
  for (const r of places) {
    const [x, y] = centre[r.id];
    const half = ctx.measureText(r.name).width / 2, base = y - 12 * px;
    const box = { x0: x - half, y0: base - 10 * px, x1: x + half, y1: base + 3 * px };
    if (hits(box)) continue;
    taken.push(box);
    ctx.fillText(r.name, x, base);
  }
}
