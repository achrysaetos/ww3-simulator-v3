// Painting the map: colours, region fills, places, rail, shipping, the marks of war, moving orders
// and labels. Every function draws in world coordinates on a context the caller has already transformed.

import type { Sim } from '../engine/sim';
import type { DayReport } from '../engine/report';
import type { Group } from './badges';
import { SIGHT } from '../engine/knowledge';
import { KIND, cell, moodOf, type Geography, type World, peopleIn } from '../engine/world';
import { project } from './shapes';
import { drawGlyph, PLACE_STYLE } from './icons';
import { RAIL, SHIP_LANES, type Place, type ShipLane } from './mockup-places';

/** Soft territory fills: each nation reads as a tint on calm paper. */
export const OWNER_COLOURS: Record<string, string> = {
  CHN: '#f4e6dd', TWN: '#e1ede6', JPN: '#f3e7ef', KOR: '#e6edf6', PRK: '#ece6f3', RUS: '#efebe1', USA: '#e4eaf2',
};
/** Each nation's ink, for its formations and its name. */
export const OWNER_INK: Record<string, string> = {
  CHN: '#c4523b', TWN: '#2f8a5f', JPN: '#b14a7d', KOR: '#3f6fb3', PRK: '#7a5cb0', RUS: '#8a7848', USA: '#34507a',
};
export const NEUTRAL = '#efede8';
export const SEA = '#cfe1f0';
export const COAST = '#b3cde4';

function condition(w: World, rep: DayReport, r: number): number {
  const o = w.state.holder[r];
  if (o < 0) return 1;
  const g = w.geo;
  const people = peopleIn(w.state, r);
  const foodDays = people > 0 ? w.state.amount[cell(r, KIND.food)] / people / g.foodTargetDays[o] : 1;
  const cap = w.state.amount[cell(r, KIND.capacity)];
  const out = cap > 0 ? rep.output[r] / cap : 1;
  return Math.min(1, foodDays, rep.energyMet[r], moodOf(w, r) / 0.6, out || 1);
}

/** Land in its holder's tint; the player's own land warmed where it is in trouble. */
export function regionFill(w: World, rep: DayReport, player: number, r: number): string {
  const g = w.geo;
  const reg = g.regions[r];
  if (reg.kind === 'sea') return SEA;
  const o = w.state.holder[r];
  const base = o >= 0 ? OWNER_COLOURS[g.owners[o].iso] ?? NEUTRAL : NEUTRAL;
  if (o >= 0 && o === player) {
    const c = condition(w, rep, r);
    if (c < 0.6) return '#f0c8bc';
    if (c < 0.85) return '#f3e0b8';
  }
  return base;
}

/**
 * Denied sea lanes as red lines along their sea zones, where the nation watches them, and pulsing
 * rings where battles are fought anywhere it sees at all: fighting is news, an enemy's orders are not.
 */
export function drawWar(ctx: CanvasRenderingContext2D, sim: Sim, rep: DayReport, seen: Uint8Array, centre: readonly [number, number][], px: number, t: number) {
  const g = sim.world.geo, s = sim.world.state;
  ctx.lineWidth = 2 * px;
  for (const lane of g.lanes) {
    const open = rep.laneOpen[lane.id];
    if (open > 0.95 || lane.via.length === 0) continue;
    if (sim.player >= 0 && s.holder[lane.to] !== sim.player && seen[lane.to] < SIGHT.watched) continue;
    ctx.strokeStyle = `rgba(196,82,59,${0.15 + 0.5 * (1 - open)})`;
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
    const pulse = (t * 0.8) % 1;
    ctx.strokeStyle = `rgba(196,82,59,${0.9 * (1 - pulse)})`;
    ctx.lineWidth = 2 * px;
    ctx.beginPath();
    ctx.arc(x, y, (8 + 14 * pulse) * px, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(196,82,59,0.9)';
    ctx.beginPath();
    ctx.arc(x, y, 3 * px, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Moving groups as marching dashes along their remaining path: strong for your orders, faint for
 * habits. Strikes on one target merge into one arc from where their planes come from on average.
 * Foreign orders show only where the nation watches the ground.
 */
export function drawIntents(ctx: CanvasRenderingContext2D, sim: Sim, seen: Uint8Array, centre: readonly [number, number][], px: number, t: number) {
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
    ctx.strokeStyle = 'rgba(196,82,59,0.8)';
    ctx.lineWidth = (1 + 0.4 * Math.log10(raid.planes)) * px;
    ctx.setLineDash([2 * px, 3 * px]);
    ctx.lineDashOffset = -t * 30 * px;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(mx, my, bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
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
    ctx.strokeStyle = own ? (it.origin === 'will' ? 'rgba(29,111,224,0.9)' : 'rgba(29,111,224,0.45)') : 'rgba(196,82,59,0.85)';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = (it.origin === 'will' ? 2.6 : 1.6) * px;
    ctx.setLineDash([7 * px, 5 * px]);
    ctx.lineDashOffset = -t * 24 * px;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    const [ax, ay] = pts[pts.length - 2], [bx, by] = pts[pts.length - 1];
    const ang = Math.atan2(by - ay, bx - ax), head = 8 * px;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx - head * Math.cos(ang - 0.45), by - head * Math.sin(ang - 0.45));
    ctx.lineTo(bx - head * Math.cos(ang + 0.45), by - head * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
  }
}

type Box = { x0: number; y0: number; x1: number; y1: number };

/** City dots are sized by people; zoomed out only the big ones show. */
export const cityShown = (p: Place, k: number) => p.kind === 'city' && (p.pop ?? 0) >= (k < 60 ? 5e6 : k < 150 ? 1e6 : 0);
export const infraShown = (p: Place, k: number) => p.kind !== 'city' && k >= 90;
export const cityRadius = (p: Place) => 2.2 + 1.5 * Math.sqrt((p.pop ?? 0) / 2e6);
export const INFRA_R = 7;

export function drawRail(ctx: CanvasRenderingContext2D, k: number, px: number) {
  if (k < 60) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [w, colour, dash] of [[2.6, 'rgba(118,124,134,0.5)', null], [1.1, 'rgba(255,255,255,0.95)', [5, 5]]] as const) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = w * px;
    ctx.setLineDash(dash ? dash.map((d) => d * px) : []);
    for (const line of RAIL) {
      ctx.beginPath();
      line.forEach(([lon, lat], i) => { const [x, y] = project(lon, lat); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
}

function laneGeometry(l: ShipLane) {
  const pts = l.path.map(([lon, lat]) => project(lon, lat));
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    seg.push(d);
    total += d;
  }
  return { lane: l, pts, seg, total };
}
const LANES = SHIP_LANES.map(laneGeometry);

/** World units a merchant ship covers per second of real time. */
const SHIP_SPEED = 0.07;

/**
 * Merchant ships sailing the strait's lanes. `open` is the share of each nation's sea trade that
 * blockades leave, so a blockade empties the lanes into its ports. Lanes near `near` are lit.
 */
export function drawShipping(ctx: CanvasRenderingContext2D, t: number, px: number, open: Record<'TWN' | 'CHN', number>, near?: [number, number]) {
  for (const L of LANES) {
    const lit = !!near && L.pts.some(([x, y]) => Math.hypot(x - near[0], y - near[1]) < 0.35);
    ctx.strokeStyle = lit ? 'rgba(47,116,192,0.75)' : 'rgba(80,120,160,0.22)';
    ctx.lineWidth = (lit ? 2.2 : 1) * px;
    ctx.setLineDash([3 * px, 4 * px]);
    ctx.beginPath();
    L.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.setLineDash([]);
    const ships = Math.round(L.lane.ships * open[L.lane.serves]);
    for (let j = 0; j < ships; j++) {
      const back = j % 2 === 1;
      let f = (j / L.lane.ships + ((j * 0.618) % 1) * 0.06 + (t * SHIP_SPEED) / L.total) % 1;
      if (back) f = 1 - f;
      let d = f * L.total, i = 0;
      while (i < L.seg.length - 1 && d > L.seg[i]) { d -= L.seg[i]; i++; }
      const [ax, ay] = L.pts[i], [bx, by] = L.pts[i + 1];
      const u = Math.min(1, d / L.seg[i]);
      const x = ax + (bx - ax) * u, y = ay + (by - ay) * u;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(by - ay, bx - ax) + (back ? Math.PI : 0));
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.4 * px;
      ctx.beginPath();
      ctx.moveTo(-4 * px, 0);
      ctx.lineTo(-14 * px, 0);
      ctx.stroke();
      ctx.fillStyle = lit ? '#2f74c0' : '#55657a';
      ctx.beginPath();
      ctx.moveTo(5 * px, 0); ctx.lineTo(2.5 * px, -1.8 * px); ctx.lineTo(-4 * px, -1.8 * px); ctx.lineTo(-4 * px, 1.8 * px); ctx.lineTo(2.5 * px, 1.8 * px);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}

/** Cities as white dots ringed in ink, infrastructure as small coloured chips with a glyph. */
export function drawPlaces(ctx: CanvasRenderingContext2D, places: readonly Place[], k: number, px: number, selected?: Place | null) {
  for (const p of places) {
    if (p.kind === 'city' || !infraShown(p, k)) continue;
    const [x, y] = project(p.lon, p.lat), st = PLACE_STYLE[p.kind];
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, (INFRA_R + 1.5) * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = st.colour;
    ctx.beginPath();
    ctx.arc(x, y, INFRA_R * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    drawGlyph(ctx, st.glyph, x, y, INFRA_R * 0.6 * px);
  }
  for (const p of places) {
    if (!cityShown(p, k)) continue;
    const [x, y] = project(p.lon, p.lat), r = cityRadius(p) * px;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#3a4250';
    ctx.lineWidth = 1.3 * px;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if ((p.pop ?? 0) >= 5e6) {
      ctx.fillStyle = '#3a4250';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (selected) {
    const [x, y] = project(selected.lon, selected.lat);
    const r = (selected.kind === 'city' ? cityRadius(selected) : INFRA_R) + 5;
    ctx.strokeStyle = '#1d6fe0';
    ctx.lineWidth = 2.5 * px;
    ctx.beginPath();
    ctx.arc(x, y, r * px, 0, Math.PI * 2);
    ctx.stroke();
  }
}

const SEAS: readonly [string, number, number, number][] = [
  ['Taiwan Strait', 119.55, 24.0, -0.95], ['East China Sea', 123.2, 28.6, 0], ['South China Sea', 117.3, 21.6, 0], ['Philippine Sea', 123.4, 22.6, 0],
];
const NATIONS: readonly [string, string, number, number][] = [['CHINA', 'CHN', 117.3, 27.4], ['TAIWAN', 'TWN', 121.08, 23.62]];
const SANS = '"Inter", system-ui, sans-serif';

function halo(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number) {
  ctx.lineWidth = 3 * px;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

/**
 * Names, quiet to loud: seas and nations underneath, then cities by size, then infrastructure when
 * zoomed in, then district names wherever no city already names the place. A name that would cover
 * a formation or a louder name is skipped.
 */
export function drawLabels(ctx: CanvasRenderingContext2D, g: Geography, centre: readonly [number, number][], k: number, badges: readonly Group[], places: readonly Place[]) {
  // Text is set in screen pixels: fonts a fraction of a world unit tall render with broken metrics.
  const m = ctx.getTransform(), dpr = devicePixelRatio;
  const toScreen = (x: number, y: number): [number, number] => [(m.a * x + m.e) / dpr, (m.d * y + m.f) / dpr];
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  if (k >= 60) {
    ctx.font = `italic 500 13px ${SANS}`;
    ctx.fillStyle = 'rgba(70,115,160,0.75)';
    for (const [name, lon, lat, rot] of SEAS) {
      const [x, y] = toScreen(...project(lon, lat));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillText(name, 0, 0);
      ctx.restore();
    }
    ctx.font = `600 15px ${SANS}`;
    for (const [name, iso, lon, lat] of NATIONS) {
      const [x, y] = toScreen(...project(lon, lat));
      ctx.fillStyle = `${OWNER_INK[iso] ?? '#555555'}70`;
      ctx.fillText(name.split('').join(' '), x, y);
    }
  }
  const taken: Box[] = badges.map((b) => ({ x0: b.sx - (b.radius + 2), y0: b.sy - (b.radius + 2), x1: b.sx + (b.radius + 2), y1: b.sy + (b.radius + 2) }));
  for (const p of places) {
    if (!cityShown(p, k) && !infraShown(p, k)) continue;
    const [x, y] = toScreen(...project(p.lon, p.lat)), r = p.kind === 'city' ? cityRadius(p) : INFRA_R;
    taken.push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
  }
  const hits = (a: Box) => taken.some((b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1);
  // A name tries above its mark, then below, right and left, and is dropped if all four are taken.
  const label = (text: string, x: number, y: number, dy: number, font: string, colour: string) => {
    ctx.font = font;
    const w = ctx.measureText(text).width, gap = Math.abs(dy);
    const spots: [number, number][] = [[x, y + dy], [x, y + gap + 9], [x + gap + w / 2 + 2, y + 4], [x - gap - w / 2 - 2, y + 4]];
    for (const [cx, base] of spots) {
      const box = { x0: cx - w / 2, y0: base - 10, x1: cx + w / 2, y1: base + 3 };
      if (hits(box)) continue;
      taken.push(box);
      ctx.fillStyle = colour;
      halo(ctx, text, cx, base, 1);
      return;
    }
  };
  const cities = places.filter((p) => cityShown(p, k)).sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0));
  for (const p of cities) {
    const [x, y] = toScreen(...project(p.lon, p.lat));
    const big = (p.pop ?? 0) >= 3e6;
    label(p.name, x, y, -(cityRadius(p) + 4), `${big ? 600 : 500} ${big ? 12.5 : 11}px ${SANS}`, big ? '#1f242c' : '#39404b');
  }
  if (k >= 220) {
    for (const p of places) {
      if (p.kind === 'city' || !infraShown(p, k)) continue;
      const [x, y] = toScreen(...project(p.lon, p.lat));
      label(p.name, x, y, INFRA_R + 12, `500 10px ${SANS}`, PLACE_STYLE[p.kind].colour);
    }
  }
  if (k < 40) { ctx.restore(); return; }
  const minPeople = k > 200 ? 0 : k > 120 ? 2e6 : 6e6;
  const named = new Set(places.map((p) => p.name));
  const cityXY = places.filter((p) => p.kind === 'city').map((p) => toScreen(...project(p.lon, p.lat)));
  const regions = g.regions.filter((r) => r.kind === 'land' && r.people0 >= minPeople).sort((a, b) => b.people0 - a.people0);
  for (const r of regions) {
    const [x, y] = toScreen(...centre[r.id]);
    if (named.has(r.name) || cityXY.some(([cx, cy]) => Math.hypot(cx - x, cy - y) < 0.3 * k)) continue;
    label(r.name, x, y, 4, `400 10.5px ${SANS}`, 'rgba(95,102,114,0.85)');
  }
  ctx.restore();
}
