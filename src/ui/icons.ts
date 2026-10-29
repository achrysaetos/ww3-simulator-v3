// Small vector glyphs for the map, drawn into a box of half-width s around (x, y). Each glyph is a
// filled or stroked silhouette in the context's current colours.

import type { PlaceKind } from './places';
import type { BuildKind } from '../engine/world';

export type Glyph = 'tank' | 'ship' | 'jet' | 'anchor' | 'bolt' | 'drop' | 'plane' | 'star' | 'factory';

type Ctx = CanvasRenderingContext2D;

function poly(ctx: Ctx, x: number, y: number, s: number, pts: readonly number[]) {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 2) {
    const px = x + pts[i] * s, py = y + pts[i + 1] * s;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

export function drawGlyph(ctx: Ctx, g: Glyph, x: number, y: number, s: number) {
  switch (g) {
    case 'tank': {
      ctx.beginPath();
      ctx.roundRect(x - 0.95 * s, y + 0.22 * s, 1.9 * s, 0.5 * s, 0.25 * s);
      ctx.fill();
      poly(ctx, x, y, s, [-0.8, 0.12, 0.85, 0.12, 0.7, -0.08, -0.7, -0.08]);
      poly(ctx, x, y, s, [-0.45, -0.1, -0.35, -0.45, 0.25, -0.45, 0.4, -0.1]);
      ctx.fillRect(x + 0.3 * s, y - 0.36 * s, 0.75 * s, 0.13 * s);
      return;
    }
    case 'ship': {
      poly(ctx, x, y, s, [-0.95, 0.1, 1.05, 0.1, 0.75, 0.55, -0.85, 0.55]);
      poly(ctx, x, y, s, [-0.55, 0.1, -0.5, -0.2, -0.1, -0.2, -0.05, -0.45, 0.15, -0.45, 0.2, -0.2, 0.4, -0.2, 0.45, 0.1]);
      ctx.fillRect(x + 0.02 * s, y - 0.85 * s, 0.07 * s, 0.45 * s);
      return;
    }
    case 'jet':
    case 'plane': {
      poly(ctx, x, y, s, [0, -1, 0.14, -0.55, 0.14, -0.15, 0.95, 0.35, 0.95, 0.5, 0.14, 0.3, 0.12, 0.7, 0.42, 0.95, 0.42, 1.0, 0, 0.9, -0.42, 1.0, -0.42, 0.95, -0.12, 0.7, -0.14, 0.3, -0.95, 0.5, -0.95, 0.35, -0.14, -0.15, -0.14, -0.55]);
      return;
    }
    case 'anchor': {
      const lw = ctx.lineWidth;
      ctx.lineWidth = 0.2 * s;
      ctx.beginPath();
      ctx.arc(x, y - 0.6 * s, 0.22 * s, 0, Math.PI * 2);
      ctx.moveTo(x, y - 0.38 * s); ctx.lineTo(x, y + 0.8 * s);
      ctx.moveTo(x - 0.4 * s, y - 0.12 * s); ctx.lineTo(x + 0.4 * s, y - 0.12 * s);
      ctx.moveTo(x - 0.75 * s, y + 0.25 * s);
      ctx.quadraticCurveTo(x - 0.6 * s, y + 0.85 * s, x, y + 0.8 * s);
      ctx.quadraticCurveTo(x + 0.6 * s, y + 0.85 * s, x + 0.75 * s, y + 0.25 * s);
      ctx.stroke();
      ctx.lineWidth = lw;
      return;
    }
    case 'bolt':
      poly(ctx, x, y, s, [0.15, -1, -0.6, 0.15, -0.05, 0.15, -0.25, 1, 0.6, -0.2, 0.05, -0.2, 0.3, -1]);
      return;
    case 'drop': {
      ctx.beginPath();
      ctx.moveTo(x, y - 0.95 * s);
      ctx.bezierCurveTo(x + 0.35 * s, y - 0.4 * s, x + 0.7 * s, y - 0.05 * s, x + 0.7 * s, y + 0.3 * s);
      ctx.arc(x, y + 0.3 * s, 0.7 * s, 0, Math.PI);
      ctx.bezierCurveTo(x - 0.7 * s, y - 0.05 * s, x - 0.35 * s, y - 0.4 * s, x, y - 0.95 * s);
      ctx.fill();
      return;
    }
    case 'factory':
      poly(ctx, x, y, s, [-0.9, 0.8, -0.9, -0.2, -0.45, 0.15, -0.45, -0.2, 0, 0.15, 0, -0.2, 0.45, 0.15, 0.45, -0.9, 0.85, -0.9, 0.85, 0.8]);
      return;
    case 'star': {
      const pts: number[] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.42 : 1;
        pts.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      poly(ctx, x, y, s, pts);
      return;
    }
  }
}

/** The glyph and chip colour of each kind of place. */
export const PLACE_STYLE: Record<Exclude<PlaceKind, 'city'>, { glyph: Glyph; colour: string; label: string }> = {
  port: { glyph: 'anchor', colour: '#3f6680', label: 'Port' },
  power: { glyph: 'bolt', colour: '#9a7a2a', label: 'Power plant' },
  refinery: { glyph: 'drop', colour: '#7a6450', label: 'Refinery' },
  terminal: { glyph: 'drop', colour: '#4a7a80', label: 'LNG terminal' },
  airbase: { glyph: 'plane', colour: '#59616a', label: 'Air base' },
  airport: { glyph: 'plane', colour: '#8a949c', label: 'Airport' },
  navalbase: { glyph: 'star', colour: '#3c5878', label: 'Naval base' },
  fab: { glyph: 'factory', colour: '#5b6478', label: 'Chip fabs' },
};

/** The chip for each kind of building: a site's is its place's, and the works that are not sites get their own. */
export const BUILD_STYLE: Record<BuildKind, { glyph: Glyph; colour: string }> = {
  power: PLACE_STYLE.power,
  refinery: PLACE_STYLE.refinery,
  terminal: PLACE_STYLE.terminal,
  port: PLACE_STYLE.port,
  airbase: PLACE_STYLE.airbase,
  factory: { glyph: 'factory', colour: '#6a5f86' },
  arms: { glyph: 'tank', colour: '#7d5a44' },
};
