// The Atlas look on one canvas: paper land, inked coast, relief, quiet victory marks, the front as an
// inked line, framed tokens with kit silhouettes, and China's picture of its enemies.

import theatre from './theatre.json';
import reliefUrl from './relief.jpg?inline';
import { LAND, project, ringPath, type Pt } from './geo';
import { kitPath } from '../../../src/ui/kit';
import { COVER_R, LANE_R, alive, fmt, menOf, type State, type Unit } from './sim';

export const INK = { paper: '#f5f6f4', land: '#f3f2ee', sea: '#dfe7ec', ink: '#1d2933', ink2: '#485866', ink3: '#7d8b96', ink4: '#a9b4bc', hair: '#cbd3d9' };
export const SIDE_INK: Record<string, string> = { CHN: '#9c4a42', TWN: '#3f5f86', USA: '#4b4592' };
export const SANS = '"Barlow Semi Condensed", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif';
export const SERIF = '"Newsreader", "Iowan Old Style", Palatino, Georgia, serif';
const FIRE = '#c4523b';

export interface View { k: number; tx: number; ty: number; w: number; h: number }
export const toScreen = (v: View, p: Pt): [number, number] => [p.x * v.k + v.tx, p.y * v.k + v.ty];
export const toWorld = (v: View, x: number, y: number): Pt => ({ x: (x - v.tx) / v.k, y: (y - v.ty) / v.k });

const relief = new Image();
relief.src = reliefUrl;
const landPath = (() => { const p = new Path2D(); for (const r of LAND) p.addPath(ringPath(r.rings)); return p; })();
/** Cities of 1.5 million or capitals, biggest first, leaving out any within 25 km of a bigger one so names never collide. */
const cities = theatre.sites.filter((x) => x.kind === 'city' && ((x.pop ?? 0) >= 1_500_000 || x.seat === 'capital'))
  .sort((a, b) => (b.seat === 'capital' ? 1e9 : b.pop ?? 0) - (a.seat === 'capital' ? 1e9 : a.pop ?? 0))
  .map((x) => ({ name: x.name, p: project(x.lon, x.lat), big: (x.pop ?? 0) >= 2_500_000 || x.seat === 'capital' }))
  .filter((c, i, all) => !all.slice(0, i).some((b) => Math.hypot(b.p.x - c.p.x, b.p.y - c.p.y) < 25));

let base: HTMLCanvasElement | null = null, baseKey = '';
/** km of land-coloured stroke that closes the slivers between separately simplified district outlines (measured by eye: the widest is about 2 km). */
const SEAM_KM = 2.6;

/** The paper, land, relief, coast and city names: redrawn only when the view moves. */
function baseLayer(v: View, dpr: number): HTMLCanvasElement {
  const key = `${v.k.toFixed(4)},${v.tx.toFixed(1)},${v.ty.toFixed(1)},${v.w},${v.h},${relief.complete}`;
  if (base && key === baseKey) return base;
  base ??= document.createElement('canvas');
  base.width = v.w * dpr; base.height = v.h * dpr;
  const ctx = base.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = INK.sea;
  ctx.fillRect(0, 0, v.w, v.h);
  ctx.setTransform(v.k * dpr, 0, 0, v.k * dpr, v.tx * dpr, v.ty * dpr);
  const px = 1 / v.k;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK.ink2;
  ctx.lineWidth = SEAM_KM + 2.4 * px;
  ctx.stroke(landPath);
  ctx.fillStyle = ctx.strokeStyle = INK.land;
  ctx.lineWidth = SEAM_KM;
  ctx.fill(landPath);
  ctx.stroke(landPath);
  if (relief.complete && relief.naturalWidth) {
    const [lon0, lat0, lon1, lat1] = theatre.relief, a = project(lon0, lat0), b = project(lon1, lat1);
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(relief, a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textBaseline = 'middle';
  for (const c of cities) {
    const [x, y] = toScreen(v, c.p);
    if (x < -50 || y < -20 || x > v.w + 50 || y > v.h + 20) continue;
    ctx.fillStyle = INK.ink2;
    ctx.beginPath(); ctx.arc(x, y, c.big ? 2.4 : 1.7, 0, Math.PI * 2); ctx.fill();
    if (!c.big && v.k < 0.9) continue;
    ctx.font = `${c.big ? 'italic 500 13px' : 'italic 12px'} ${SERIF}`;
    ctx.fillStyle = c.big ? INK.ink2 : INK.ink3;
    ctx.fillText(c.name, x + 5, y - 6);
  }
  baseKey = key;
  return base;
}

export interface Look { selected: Set<number>; box: [number, number, number, number] | null; hover: number; alpha: number; laneHint: boolean }

const TOKEN_W = 38, TOKEN_H = 22;

/** Where a formation is drawn this frame: between its last two steps, so motion is smooth at any clock speed. */
export const drawnAt = (u: Unit, alpha: number): Pt => ({ x: u.px + (u.x - u.px) * alpha, y: u.py + (u.y - u.py) * alpha });

/** The token's size in screen px for a formation: air wings at home sit small (guess at what reads calm). */
const tokenScale = (u: Unit, v: View) => (u.arm === 'air' && u.posture === 'cover' && !u.legs.length && Math.hypot(u.x - u.home.x, u.y - u.home.y) < 5 ? 0.62 : 0.86) * Math.min(1.1, Math.max(0.7, 0.55 + v.k * 0.35));

export function draw(ctx: CanvasRenderingContext2D, s: State, v: View, look: Look) {
  const dpr = devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(baseLayer(v, dpr), 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const S = (p: Pt) => toScreen(v, p);

  if (look.laneHint || s.lanes.some((l) => l.closed)) for (const l of s.lanes) {
    const [x, y] = S(l);
    if (!l.closed && !look.laneHint) continue;
    ctx.strokeStyle = l.closed ? SIDE_INK.CHN : INK.ink4;
    ctx.globalAlpha = 0.5;
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, LANE_R * v.k, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.font = `500 11px ${SANS}`;
    ctx.fillStyle = l.closed ? SIDE_INK.CHN : INK.ink3;
    ctx.textAlign = 'center';
    ctx.fillText(`${l.name}${l.closed ? ' closed' : ''} · ${Math.round(l.share * 100)}% of LNG`, x, y - LANE_R * v.k - 7);
    ctx.textAlign = 'left';
  }

  for (const k of s.keys) {
    const [x, y] = S(k), r = 2.6 + Math.sqrt(k.weight) * 1.5, held = k.holder === 'CHN';
    ctx.save();
    ctx.translate(x, y); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = held ? SIDE_INK.CHN : 'rgba(245,246,244,0.9)';
    ctx.strokeStyle = held ? SIDE_INK.CHN : INK.ink2;
    ctx.lineWidth = 1;
    ctx.fillRect(-r, -r, 2 * r, 2 * r); ctx.strokeRect(-r, -r, 2 * r, 2 * r);
    ctx.restore();
    if (k.weight >= 2.5 || v.k > 1.4) {
      ctx.font = `600 10px ${SANS}`;
      ctx.fillStyle = held ? SIDE_INK.CHN : INK.ink2;
      ctx.textBaseline = 'middle';
      ctx.fillText(k.weight >= 1 ? `${Math.round(k.weight)}` : k.weight.toFixed(1), x + r + 3, y + 0.5);
    }
  }

  if (s.front.length) {
    ctx.lineCap = 'round';
    for (const [w, c] of [[5, 'rgba(245,246,244,0.85)'], [2, INK.ink]] as const) {
      ctx.lineWidth = w; ctx.strokeStyle = c;
      ctx.beginPath();
      for (let i = 0; i < s.front.length; i += 4) {
        const [x1, y1] = S({ x: s.front[i], y: s.front[i + 1] }), [x2, y2] = S({ x: s.front[i + 2], y: s.front[i + 3] });
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      }
      ctx.stroke();
    }
  }

  const circles: { p: Pt; sel: boolean }[] = [];
  for (const u of s.units) {
    if (u.side !== 'CHN' || !alive(u)) continue;
    const sel = look.selected.has(u.id);
    if (u.legs.length) {
      ctx.strokeStyle = sel ? INK.ink : INK.ink3;
      ctx.globalAlpha = sel ? 0.9 : 0.5;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      const at = drawnAt(u, look.alpha);
      ctx.moveTo(...S(at));
      for (const leg of u.legs) {
        if (leg.kind === 'go') for (const p of leg.path) ctx.lineTo(...S(p));
        else if (leg.kind === 'landing') ctx.lineTo(...S(leg.beach));
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (u.arm === 'air' && (sel || u.orders.length || Math.hypot(u.x - u.home.x, u.y - u.home.y) > 5)) {
      const p = u.legs[0]?.kind === 'go' ? u.legs[0].path[u.legs[0].path.length - 1] : u;
      const c = circles.find((c) => Math.hypot(c.p.x - p.x, c.p.y - p.y) < 25);
      if (c) c.sel ||= sel; else circles.push({ p, sel });
    }
  }
  for (const c of circles) {
    const [x, y] = S(c.p);
    ctx.strokeStyle = SIDE_INK.CHN;
    ctx.globalAlpha = c.sel ? 0.55 : 0.28;
    ctx.setLineDash([2, 4]);
    ctx.beginPath(); ctx.arc(x, y, COVER_R * v.k, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  const ordered = [...s.units].sort((a, b) => (a.arm === 'air' ? 0 : 1) - (b.arm === 'air' ? 0 : 1));
  for (const u of ordered) {
    if (u.phase === 'offmap') continue;
    if (u.side === 'CHN') { if (!u.dead) token(ctx, u, S(drawnAt(u, look.alpha)), v, 'own', look.selected.has(u.id) || look.hover === u.id); continue; }
    if (u.dead) continue;
    if (u.visible) token(ctx, u, S(drawnAt(u, look.alpha)), v, 'seen', look.hover === u.id);
    else if (u.seen) token(ctx, u, S(u.seen), v, 'ghost', look.hover === u.id, s.t - u.seen.t);
  }

  if (look.box) {
    const [x0, y0, x1, y1] = look.box;
    ctx.strokeStyle = INK.ink; ctx.lineWidth = 0.8; ctx.setLineDash([3, 3]);
    ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    ctx.setLineDash([]);
  }
}

/** A framed token: own forces solid with an ink bar, enemies seen now dotted, enemies last seen faint with the age of the sighting. */
function token(ctx: CanvasRenderingContext2D, u: Unit, [cx, cy]: [number, number], v: View, how: 'own' | 'seen' | 'ghost', hi: boolean, age = 0) {
  const s = tokenScale(u, v), w = TOKEN_W * s, h = TOKEN_H * s, x = cx - w / 2, y = cy - h / 2, ink = SIDE_INK[u.side];
  ctx.globalAlpha = how === 'ghost' ? 0.45 : 1;
  if (hi) { ctx.strokeStyle = INK.ink; ctx.lineWidth = 0.8; ctx.strokeRect(x - 4, y - 4, w + 8, h + 8); }
  ctx.fillStyle = how === 'own' ? 'rgba(250,250,247,0.96)' : 'rgba(245,246,244,0.7)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = how === 'own' ? INK.ink : ink;
  ctx.lineWidth = how === 'own' ? 1.1 : 1;
  if (how !== 'own') ctx.setLineDash(how === 'ghost' ? [2, 3] : [1.6, 2.2]);
  ctx.strokeRect(x, y, w, h);
  ctx.setLineDash([]);
  if (how === 'own') { ctx.fillStyle = ink; ctx.fillRect(x, y, 2.2 * s, h); }
  const ks = (w - 12 * s) / 24;
  ctx.save();
  ctx.translate(cx - 12 * ks + (how === 'own' ? s : 0), cy - 6 * ks);
  ctx.scale(ks, ks);
  ctx.fillStyle = ink;
  ctx.fill(kitPath(u.phase === 'afloat' || u.phase === 'embark' ? 'amphib' : u.kit));
  ctx.restore();
  if (u.engaged && how !== 'ghost') {
    ctx.strokeStyle = FIRE; ctx.lineWidth = 1.4;
    const bx = x + w + 2, by = y - 2, r = 3.2 * s;
    ctx.beginPath(); ctx.moveTo(bx - r, by - r); ctx.lineTo(bx + r, by + r); ctx.moveTo(bx + r, by - r); ctx.lineTo(bx - r, by + r); ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `500 ${Math.round(9.5 * Math.max(0.85, s))}px ${SANS}`;
  if (how === 'own' && v.k > 0.55) {
    ctx.fillStyle = INK.ink2;
    const note = u.waitingLift ? 'waiting for sealift' : u.phase === 'embark' ? 'loading' : u.phase === 'landing' ? 'coming ashore' : fmt(menOf(u));
    ctx.fillText(note, cx, y + h + 2);
  } else if (how === 'ghost' && (hi || (u.seen && u.seen.t > 0))) {
    ctx.fillStyle = INK.ink3;
    ctx.fillText(age < 1 ? 'just lost' : age < 48 ? `${Math.floor(age)}h ago` : `${Math.floor(age / 24)}d ago`, cx, y + h + 2);
  }
  ctx.textAlign = 'left';
  ctx.globalAlpha = 1;
}

/** The formation drawn under a screen point, own first: China's own forces, then enemies where China sees or last saw them. */
export function unitAt(s: State, v: View, sx: number, sy: number, alpha: number, own: boolean): number {
  let best = -1, bd = Infinity;
  for (const u of s.units) {
    if (u.dead || u.phase === 'offmap') continue;
    if (own !== (u.side === 'CHN')) continue;
    const p = u.side === 'CHN' || u.visible ? drawnAt(u, alpha) : u.seen;
    if (!p) continue;
    const [x, y] = toScreen(v, p), sc = tokenScale(u, v);
    const dx = Math.abs(x - sx), dy = Math.abs(y - sy);
    if (dx > TOKEN_W * sc / 2 + 3 || dy > TOKEN_H * sc / 2 + 3) continue;
    const d = dx + dy + (u.arm === 'air' ? 6 : 0);
    if (d < bd) { bd = d; best = u.id; }
  }
  return best;
}
