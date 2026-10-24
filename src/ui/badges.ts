// Force badges: what the player can see of every nation's forces, grouped per screen cell so a
// national view stays readable. Armies are discs, fleets diamonds and air wings triangles, and each
// is dragged on its own.

import { estimate } from '../engine/knowledge';
import { FORCE, forceCell, type World } from '../engine/world';
import { NEUTRAL, OWNER_COLOURS, shade } from './paint';

export type BadgeArm = 'army' | 'fleet' | 'air';
export const ARMS: readonly BadgeArm[] = ['army', 'fleet', 'air'];
export const ARM_FORCE: Record<BadgeArm, 0 | 1 | 2> = { army: FORCE.troops, fleet: FORCE.ships, air: FORCE.planes };

export interface View { k: number; tx: number; ty: number }

export interface Group {
  owner: number;
  /** Troops march, ships sail and planes fly. They are drawn and dragged apart. */
  arm: BadgeArm;
  regions: number[];
  total: number;
  /** World position (force-weighted centre), then its screen position and radius in pixels. */
  x: number;
  y: number;
  sx: number;
  sy: number;
  radius: number;
}

const CELL_PX = 46;

export function groupForces(w: World, player: number, seen: Uint8Array, centre: readonly [number, number][], v: View): Group[] {
  const g = w.geo, s = w.state, O = g.owners.length;
  const byKey = new Map<string, Group>();
  for (const r of g.regions) {
    if (!seen[r.id]) continue;
    const [x, y] = centre[r.id];
    const sx = x * v.k + v.tx, sy = y * v.k + v.ty;
    if (sx < -CELL_PX || sy < -CELL_PX || sx > innerWidth + CELL_PX || sy > innerHeight + CELL_PX) continue;
    for (let o = 0; o < O; o++) {
      const base = forceCell(g, r.id, o, 0);
      for (const arm of ARMS) {
        const total = s.amount[base + ARM_FORCE[arm]];
        if (total < 1) continue;
        const key = `${Math.floor(sx / CELL_PX)},${Math.floor(sy / CELL_PX)},${o},${arm}`;
        const gr = byKey.get(key) ?? { owner: o, arm, regions: [], total: 0, x: 0, y: 0, sx: 0, sy: 0, radius: 0 };
        gr.regions.push(r.id);
        gr.x += x * total;
        gr.y += y * total;
        gr.total += total;
        byKey.set(key, gr);
      }
    }
  }
  const groups = [...byKey.values()];
  // Badges of different owners and arms in one cell sit side by side.
  const slots = new Map<string, number>();
  for (const gr of groups) {
    gr.x /= gr.total;
    gr.y /= gr.total;
    gr.radius = 5 + Math.log10(Math.max(10, shown(gr, player))) * 1.8;
    const cellKey = `${Math.floor((gr.x * v.k + v.tx) / CELL_PX)},${Math.floor((gr.y * v.k + v.ty) / CELL_PX)}`;
    const slot = slots.get(cellKey) ?? 0;
    slots.set(cellKey, slot + 1);
    gr.x += (slot * gr.radius * 2.2) / v.k;
    gr.sx = gr.x * v.k + v.tx;
    gr.sy = gr.y * v.k + v.ty;
  }
  return groups;
}

/** Own forces exactly; foreign ones as a watcher would estimate them. */
const shown = (gr: Group, player: number) => (gr.owner === player || player < 0 ? gr.total : estimate(gr.total));

export function drawBadges(ctx: CanvasRenderingContext2D, w: World, player: number, groups: readonly Group[], px: number) {
  const g = w.geo;
  ctx.font = `${11 * px}px "IBM Plex Sans", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const gr of groups) {
    const own = gr.owner === player, r = gr.radius, n = shown(gr, player);
    ctx.fillStyle = shade(OWNER_COLOURS[g.owners[gr.owner].iso] ?? NEUTRAL, 0.72);
    ctx.strokeStyle = own ? '#1f2a33' : 'rgba(31,42,51,0.6)';
    ctx.lineWidth = (own ? 1.6 : 1) * px;
    ctx.beginPath();
    const d = r * 1.25 * px;
    if (gr.arm === 'army') ctx.arc(gr.x, gr.y, r * px, 0, Math.PI * 2);
    else if (gr.arm === 'fleet') {
      ctx.moveTo(gr.x, gr.y - d); ctx.lineTo(gr.x + d, gr.y); ctx.lineTo(gr.x, gr.y + d); ctx.lineTo(gr.x - d, gr.y); ctx.closePath();
    } else {
      ctx.moveTo(gr.x, gr.y - d); ctx.lineTo(gr.x + d * 0.95, gr.y + d * 0.7); ctx.lineTo(gr.x - d * 0.95, gr.y + d * 0.7); ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1f2a33';
    ctx.fillText(n >= 1e6 ? `${(n / 1e6).toFixed(1)}m` : `${Math.max(1, Math.round(n / 1000))}k`, gr.x, gr.y + (r + 7) * px);
  }
}
