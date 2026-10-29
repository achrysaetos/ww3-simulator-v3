// The lens: one round inset in the map's bottom-left corner that draws the battle the margin's card
// shows, close in, so a landing is watched rather than read. It stands while the battle goes on and
// goes when it ends, or while the map itself already shows that district as close as the lens would.

import type { Battle } from '../engine/battles';
import type { View } from './badges';
import type { Shapes } from './shapes';
import { INK, SERIF } from './paint';

/** guess: the lens's radius and its inset from the map's corner, in CSS px. */
const LENS_R = 104;
const INSET_PX = 22;
/** guess: the share of the lens's width the battle's district spans. */
const FILL = 0.7;
/** guess: the closest the lens draws, so an islet's district still shows its coast and the sea it was crossed from. */
const MAX_K = 2600;
/** guess: the map shows the district about as close as the lens once it is drawn at this share of the lens's scale. */
const SHOWN = 0.75;

/** guess: the lens's sea a shade deeper than the map's, so a small island's paper reads against it without the relief's depths. */
const LENS_SEA = '#d4dee5';

export interface Lens extends View {
  readonly battle: Battle;
  /** Its centre and radius on screen, in CSS px. */
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

/** Where the lens stands and what it frames for `battle`, or null with no battle or with the map already showing it this close. */
export function lensFor(battle: Battle | null, shapes: Shapes, main: View, right: number, bottom: number): Lens | null {
  if (!battle) return null;
  const [x0, y0, x1, y1] = shapes.bounds[battle.region];
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const k = Math.min(MAX_K, (2 * LENS_R * FILL) / Math.max(x1 - x0, y1 - y0));
  const sx = mx * main.k + main.tx, sy = my * main.k + main.ty;
  if (main.k >= k * SHOWN && sx > 0 && sx < right && sy > 0 && sy < bottom) return null;
  const cx = INSET_PX + LENS_R, cy = bottom - INSET_PX - LENS_R;
  return { battle, cx, cy, r: LENS_R, k, tx: cx - mx * k, ty: cy - my * k };
}

/** The view that frames the lens's district in the open map at the lens's own scale: where clicking the lens flies. */
export function lensTarget(lens: Lens, right: number, bottom: number): View {
  const mx = (lens.cx - lens.tx) / lens.k, my = (lens.cy - lens.ty) / lens.k;
  return { k: lens.k, tx: right / 2 - mx * lens.k, ty: bottom / 2 - my * lens.k };
}

export const inLens = (lens: Lens | null, x: number, y: number) => !!lens && Math.hypot(x - lens.cx, y - lens.cy) <= lens.r;

/**
 * The lens on screen: `paint` draws the map's layers clipped to the circle with the lens's view set
 * (ctx scaled to world units), then a paper rim and the district's name are drawn over it.
 */
export function drawLens(ctx: CanvasRenderingContext2D, lens: Lens, name: string, paint: (ctx: CanvasRenderingContext2D) => void) {
  const dpr = devicePixelRatio;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.shadowColor = 'rgba(20,30,40,0.22)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = LENS_SEA;
  ctx.beginPath();
  ctx.arc(lens.cx, lens.cy, lens.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.clip();
  ctx.setTransform(lens.k * dpr, 0, 0, lens.k * dpr, lens.tx * dpr, lens.ty * dpr);
  paint(ctx);
  ctx.restore();
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.strokeStyle = INK.paper;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(lens.cx, lens.cy, lens.r + 2.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = INK.ink;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(lens.cx, lens.cy, lens.r + 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = `500 13px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(name).width + 14, y = lens.cy + lens.r + 5;
  ctx.fillStyle = INK.paper;
  ctx.fillRect(lens.cx - w / 2, y - 9, w, 18);
  ctx.strokeRect(lens.cx - w / 2, y - 9, w, 18);
  ctx.fillStyle = INK.ink;
  ctx.fillText(name, lens.cx, y + 0.5);
  ctx.restore();
}
