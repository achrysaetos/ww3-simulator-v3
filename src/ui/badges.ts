// Force badges: what the player can see of every nation's forces, merged by screen distance and
// pushed apart so a national view stays readable. Armies are discs, fleets diamonds and air wings
// triangles, and each is dragged on its own.

import { SIGHT, estimate } from '../engine/knowledge';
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
  /** How well the player sees it: the worst sight over its regions. */
  sight: number;
  /** World position (force-weighted centre), then its screen position and radius in pixels. */
  x: number;
  y: number;
  sx: number;
  sy: number;
  radius: number;
  /** An air wing drawn small against its own army's disc, unlabelled until the map is zoomed in. */
  tucked: boolean;
}

/** Forces of one owner and arm closer than this on screen share a badge. */
const MERGE_PX = 46;
/** Scale from which tucked air wings get their own label again. */
const LABEL_ALL_K = 40;
/** Room kept below a badge for its count. */
const LABEL_PX = 12;
const SPREAD_ROUNDS = 8;

interface Seed { group: Group; sx: number; sy: number }

export function groupForces(w: World, player: number, seen: Uint8Array, centre: readonly [number, number][], v: View): Group[] {
  const g = w.geo, s = w.state, O = g.owners.length;
  // Biggest forces seed badges first; a smaller one joins the nearest seed of its owner and arm in
  // reach, so badges never split along an arbitrary grid line.
  const parts: { r: number; o: number; arm: BadgeArm; total: number; sx: number; sy: number; seen: number }[] = [];
  for (const r of g.regions) {
    if (!seen[r.id]) continue;
    const [x, y] = centre[r.id];
    const sx = x * v.k + v.tx, sy = y * v.k + v.ty;
    if (sx < -MERGE_PX || sy < -MERGE_PX || sx > innerWidth + MERGE_PX || sy > innerHeight + MERGE_PX) continue;
    for (let o = 0; o < O; o++) {
      const base = forceCell(g, r.id, o, 0);
      for (const arm of ARMS) {
        const total = s.amount[base + ARM_FORCE[arm]];
        if (total >= 1) parts.push({ r: r.id, o, arm, total, sx, sy, seen: seen[r.id] });
      }
    }
  }
  parts.sort((a, b) => b.total - a.total || a.r - b.r);
  const seeds = new Map<string, Seed[]>();
  for (const p of parts) {
    const key = `${p.o},${p.arm}`;
    const list = seeds.get(key) ?? [];
    let near: Seed | undefined, best = MERGE_PX;
    for (const sd of list) {
      const d = Math.hypot(sd.sx - p.sx, sd.sy - p.sy);
      if (d < best) { best = d; near = sd; }
    }
    if (!near) {
      near = { group: { owner: p.o, arm: p.arm, regions: [], total: 0, sight: SIGHT.own, x: 0, y: 0, sx: 0, sy: 0, radius: 0, tucked: false }, sx: p.sx, sy: p.sy };
      list.push(near);
      seeds.set(key, list);
    }
    const gr = near.group;
    gr.regions.push(p.r);
    gr.sight = Math.min(gr.sight, p.seen);
    gr.sx += p.sx * p.total;
    gr.sy += p.sy * p.total;
    gr.total += p.total;
  }
  const groups = [...seeds.values()].flat().map((sd) => sd.group);
  for (const gr of groups) {
    gr.sx /= gr.total;
    gr.sy /= gr.total;
    gr.radius = 5 + Math.log10(Math.max(10, shown(gr, player))) * 1.8;
  }
  // Zoomed out, an air wing tucks small against its own army's disc instead of taking room.
  const tuck = v.k < LABEL_ALL_K;
  const armyOf = new Map<Group, Group>();
  if (tuck) {
    for (const gr of groups) {
      if (gr.arm !== 'air') continue;
      const army = nearest(groups, gr, 'army');
      if (army) armyOf.set(gr, army);
    }
  }
  spread(groups.filter((gr) => !armyOf.has(gr)));
  for (const gr of groups) {
    const army = armyOf.get(gr);
    if (army) {
      gr.tucked = true;
      gr.radius = Math.max(4, army.radius * 0.6);
      gr.sx = army.sx + army.radius * 0.95;
      gr.sy = army.sy - army.radius * 0.95;
    }
    gr.x = (gr.sx - v.tx) / v.k;
    gr.y = (gr.sy - v.ty) / v.k;
  }
  return groups;
}

/** The same owner's badge of another arm within merging reach. */
function nearest(groups: readonly Group[], of: Group, arm: BadgeArm): Group | undefined {
  let best: Group | undefined, bd = MERGE_PX;
  for (const gr of groups) {
    if (gr.owner !== of.owner || gr.arm !== arm) continue;
    const d = Math.hypot(gr.sx - of.sx, gr.sy - of.sy);
    if (d < bd) { bd = d; best = gr; }
  }
  return best;
}

/** Push overlapping badges apart, counts included, each by half the overlap, for a few rounds. */
function spread(groups: Group[]) {
  for (let round = 0; round < SPREAD_ROUNDS; round++) {
    let moved = false;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i], b = groups[j];
        let dx = b.sx - a.sx, dy = b.sy - a.sy;
        const need = a.radius + b.radius + LABEL_PX;
        const d = Math.hypot(dx, dy);
        if (d >= need) continue;
        if (d < 1e-6) { dx = 1; dy = 0; } else { dx /= d; dy /= d; }
        const push = (need - Math.max(d, 1e-6)) / 2;
        a.sx -= dx * push; a.sy -= dy * push;
        b.sx += dx * push; b.sy += dy * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Own forces exactly; foreign ones as a watcher would estimate them. */
const shown = (gr: Group, player: number) => (gr.owner === player || player < 0 ? gr.total : estimate(gr.total, gr.sight));

export function drawBadges(ctx: CanvasRenderingContext2D, w: World, player: number, groups: readonly Group[], px: number) {
  const g = w.geo;
  ctx.font = `${11 * px}px "IBM Plex Sans", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const gr of groups) {
    const own = gr.owner === player, r = gr.radius, n = shown(gr, player);
    // Forces seen only from orbit are drawn faint: a rough count, not a watch on the ground.
    ctx.globalAlpha = own || gr.sight !== SIGHT.orbit ? 1 : 0.55;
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
    if (gr.tucked) continue;
    ctx.fillStyle = '#1f2a33';
    ctx.fillText(n >= 1e6 ? `${(n / 1e6).toFixed(1)}m` : `${Math.max(1, Math.round(n / 1000))}k`, gr.x, gr.y + (r + 7) * px);
  }
  ctx.globalAlpha = 1;
}
