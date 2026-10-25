// Formations: what the player can see of every nation's forces, merged by screen distance, cut to
// the ones that matter at this zoom and pushed apart. Each is a chip with a tank, ship or jet.

import { FADE_DAYS, LOOK, believed, lastLook, type Look } from '../engine/knowledge';
import { FORCE, STANCE, forceCell, type Geography, type World } from '../engine/world';
import { OWNER_INK } from './paint';
import { drawGlyph, type Glyph } from './icons';
import type { Convoy } from './motion';
import type { Commands } from './commands';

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
  /** How the player knows it: the worst look over its regions, and the oldest look's age in days (0 for its own). */
  how: Look;
  age: number;
  /** World position (force-weighted centre), then its screen position and radius in pixels. */
  x: number;
  y: number;
  sx: number;
  sy: number;
  radius: number;
  /** Set for a group on the move: drawn where it is along its path, never merged. */
  moving?: Convoy;
  /** The command whose forces it gathers (all of them zoomed out, its garrisons behind the lines in between), else -1. */
  command: number;
}

/** Forces of one owner and arm closer than this on screen share a badge. */
const MERGE_PX = 90;
/** Personnel below which a formation is not drawn at the strait zoom; zoomed out the bar rises. */
const MIN_SHOWN: Record<BadgeArm, number> = { army: 6000, fleet: 3000, air: 2500 };
const LABEL_PX = 6;
const SPREAD_ROUNDS = 8;
/** Below this scale a nation's forces at home are drawn one mark per command and arm, at its headquarters. */
export const THEATRE_K = 45;
/** Below this scale a nation keeps its garrisons behind the lines in one mark per command and arm. */
const RESERVE_K = 100;
/** Where a command's fleet and air wing sit beside its army, in units of the army's radius. */
const ARM_SLOT: Record<BadgeArm, readonly [number, number]> = { army: [0, 0], fleet: [1.25, 0.55], air: [-1.25, 0.55] };

interface Seed { group: Group; sx: number; sy: number }

/** Per arm, per region: the world point its forces gather at (air wings at an air base, fleets at a naval base or port). */
export type Anchors = Partial<Record<BadgeArm, readonly ((readonly [number, number]) | undefined)[]>>;
/** How far, in world units, a district's forces will be drawn away from its centre to reach a base. */
const ANCHOR_REACH = 0.9;

/** Each land region's anchor: the first of `bases` (best first) inside it, else the nearest one in reach. */
export function anchorsFor(g: Geography, centre: readonly [number, number][], bases: readonly { region: number; x: number; y: number }[]): ((readonly [number, number]) | undefined)[] {
  return centre.map(([x, y], r) => {
    if (g.regions[r].kind !== 'land') return undefined;
    const own = bases.find((b) => b.region === r);
    if (own) return [own.x, own.y] as const;
    let best: (readonly [number, number]) | undefined, bd = ANCHOR_REACH;
    for (const b of bases) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bd) { bd = d; best = [b.x, b.y]; }
    }
    return best;
  });
}

/**
 * The formations the player knows of: its own and its allies' as they are, and everyone else's where
 * and as its nation last saw them, which may be days old and somewhere they have since left.
 */
export function groupForces(w: World, player: number, seen: Uint8Array, centre: readonly [number, number][], v: View, cmds: Commands, anchors: Anchors = {}, moving: readonly Convoy[] = []): Group[] {
  const g = w.geo, s = w.state, O = g.owners.length, R = g.regions.length;
  const theatre = v.k < THEATRE_K;
  const reserve = v.k < RESERVE_K;
  // Behind the lines: inland ground whose neighbours all have the same holder, so no front touches it.
  const rear = new Uint8Array(R);
  if (reserve) {
    for (let r = 0; r < R; r++) {
      if (!cmds.inland[r]) continue;
      let calm = 1;
      for (let k = g.adjStart[r]; k < g.adjStart[r + 1] && calm; k++) {
        const l = g.links[g.adjLink[k]];
        if (s.holder[l.a === r ? l.b : l.a] !== s.holder[r]) calm = 0;
      }
      rear[r] = calm;
    }
  }
  const exact = (o: number) => player < 0 || o === player || s.stance[player * O + o] === STANCE.ally;
  // Forces on the move are drawn where they travel, so they leave the badge of the region they are counted in.
  const away = new Map<string, number>();
  for (const c of moving) {
    for (const arm of ARMS) {
      const key = `${c.here},${c.owner},${arm}`;
      away.set(key, (away.get(key) ?? 0) + c.carry[ARM_FORCE[arm]]);
    }
  }
  // Biggest forces seed badges first; a smaller one joins the nearest seed of its owner and arm in
  // reach, so badges never split along an arbitrary grid line.
  const parts: { r: number; o: number; arm: BadgeArm; total: number; sx: number; sy: number; how: Look; age: number; command: number }[] = [];
  for (const r of g.regions) {
    const [x, y] = centre[r.id];
    const sx = x * v.k + v.tx, sy = y * v.k + v.ty;
    const offscreen = sx < -MERGE_PX || sy < -MERGE_PX || sx > innerWidth + MERGE_PX || sy > innerHeight + MERGE_PX;
    if (offscreen && !theatre) continue;
    const look = lastLook(w, player, r.id), live = seen[r.id] >= LOOK.watched;
    for (let o = 0; o < O; o++) {
      const known = exact(o);
      if (!known && look.how === LOOK.none) continue;
      const base = forceCell(g, r.id, o, 0);
      for (const arm of ARMS) {
        // Most regions hold none of most owners' forces: those are passed over before a key is built.
        const here = known ? s.amount[base + ARM_FORCE[arm]] : believed(w, player, r.id, o, ARM_FORCE[arm]);
        if (here < 1) continue;
        // A convoy is drawn apart where the player watches it; elsewhere the sighting already left it out or never saw it go.
        const gone = known || live ? (away.get(`${r.id},${o},${arm}`) ?? 0) : 0;
        const total = here - gone;
        if (total < 1) continue;
        // Zoomed out, forces at home join their command; in between, so do garrisons behind the lines.
        const command = theatre || (rear[r.id] && s.holder[r.id] === o) ? cmds.of[o * R + r.id] : -1;
        if (offscreen && command < 0) continue;
        const [ax, ay] = anchors[arm]?.[r.id] ?? [x, y];
        parts.push({ r: r.id, o, arm, total, sx: ax * v.k + v.tx, sy: ay * v.k + v.ty, how: known ? LOOK.own : look.how, age: known ? 0 : s.day - look.day, command });
      }
    }
  }
  parts.sort((a, b) => b.total - a.total || a.r - b.r);
  const seeds = new Map<string, Seed[]>();
  for (const p of parts) {
    // Forces gathered by command share its one mark; the rest join the nearest seed in reach.
    const key = p.command >= 0 ? `c${p.command},${p.arm}` : `${p.o},${p.arm}`;
    const list = seeds.get(key) ?? [];
    let near: Seed | undefined = p.command >= 0 ? list[0] : undefined, best = MERGE_PX;
    if (p.command < 0) {
      for (const sd of list) {
        const d = Math.hypot(sd.sx - p.sx, sd.sy - p.sy);
        if (d < best) { best = d; near = sd; }
      }
    }
    if (!near) {
      near = { group: { owner: p.o, arm: p.arm, regions: [], total: 0, how: LOOK.own, age: 0, x: 0, y: 0, sx: 0, sy: 0, radius: 0, command: p.command }, sx: p.sx, sy: p.sy };
      list.push(near);
      seeds.set(key, list);
    }
    const gr = near.group;
    gr.regions.push(p.r);
    gr.how = Math.min(gr.how, p.how) as Look;
    gr.age = Math.max(gr.age, p.age);
    gr.sx += p.sx * p.total;
    gr.sy += p.sy * p.total;
    gr.total += p.total;
  }
  const groups = [...seeds.values()].flat().map((sd) => sd.group);
  // Below the strait view, columns of one owner and arm marching close together share one mark, drawn at the biggest of them.
  const columns: Group[] = [];
  const byTotal = [...moving].sort((a, b) => b.carry[ARM_FORCE[b.arm]] - a.carry[ARM_FORCE[a.arm]]);
  for (const c of byTotal) {
    const total = c.carry[ARM_FORCE[c.arm]];
    if (!seen[c.here] || total < 1) continue;
    const sx = c.x * v.k + v.tx, sy = c.y * v.k + v.ty;
    const lead = reserve ? columns.find((gr) => gr.owner === c.owner && gr.arm === c.arm && Math.hypot(gr.moving!.x * v.k + v.tx - sx, gr.moving!.y * v.k + v.ty - sy) < MERGE_PX) : undefined;
    if (lead) {
      lead.total += total;
      lead.regions.push(c.here);
      lead.how = Math.min(lead.how, seen[c.here]) as Look;
      continue;
    }
    columns.push({ owner: c.owner, arm: c.arm, regions: [c.here], total, how: seen[c.here] as Look, age: 0, x: 0, y: 0, sx, sy, radius: 0, moving: c, command: -1 });
  }
  for (const gr of columns) {
    gr.sx *= gr.total;
    gr.sy *= gr.total;
  }
  groups.push(...columns);
  // Only formations that matter at this zoom are drawn; small garrisons stay in their district's panel.
  // A column the player ordered always shows while it travels.
  const zoomFactor = v.k < 60 ? 3 : 1;
  const formations = groups.filter((gr) => gr.total >= MIN_SHOWN[gr.arm] * zoomFactor * (gr.moving ? 0.25 : 1) || (gr.moving?.will && gr.owner === player));
  for (const gr of formations) {
    gr.sx /= gr.total;
    gr.sy /= gr.total;
    gr.radius = Math.min(19, Math.max(8, 8 + 3.4 * Math.log10(gr.total / 2000))) * (gr.moving ? 0.85 : 1);
  }
  // A command's army sits on its headquarters, sized by its strength, with its fleet and air wing tucked beside it.
  const armyOf = new Map(formations.filter((gr) => gr.command >= 0 && gr.arm === 'army').map((gr) => [gr.command, gr]));
  for (const gr of formations) {
    if (gr.command < 0 || !theatre) continue;
    if (gr.arm === 'army') gr.radius = commandRadius(gr.total);
    else gr.radius = Math.min(9, gr.radius);
    const [hx, hy] = cmds.hq[gr.command], ar = armyOf.get(gr.command)?.radius ?? 0, [dx, dy] = ARM_SLOT[gr.arm];
    gr.sx = hx * v.k + v.tx + dx * (ar + gr.radius) * 0.8;
    gr.sy = hy * v.k + v.ty + dy * (ar + gr.radius) * 0.8;
  }
  spread(formations);
  for (const gr of formations) {
    gr.x = (gr.sx - v.tx) / v.k;
    gr.y = (gr.sy - v.ty) / v.k;
  }
  return formations;
}

/** A command's army mark: 12 px for a corps of 20,000, growing with the log of its strength to 26 px. */
function commandRadius(total: number): number {
  return Math.min(26, Math.max(10, 12 + 7 * Math.log10(total / 20000)));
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

/** How strongly a formation is drawn: whole for what the player counts exactly, faint for what it saw from afar, fading with the sighting's age. */
export function inkOf(gr: Group): number {
  if (gr.how === LOOK.own) return 1;
  const far = gr.how <= LOOK.orbit ? 0.8 : 1;
  return far * (1 - 0.6 * Math.min(1, gr.age / FADE_DAYS));
}

const ARM_GLYPH: Record<BadgeArm, Glyph> = { army: 'tank', fleet: 'ship', air: 'jet' };

/** Formations as round chips in the nation's ink with a white silhouette of what they are. */
export function drawBadges(ctx: CanvasRenderingContext2D, w: World, groups: readonly Group[], px: number, selected?: Group | null) {
  const g = w.geo;
  for (const gr of groups) {
    const r = gr.radius * px;
    ctx.globalAlpha = inkOf(gr);
    if (gr.moving) drawWake(ctx, gr, OWNER_INK[g.owners[gr.owner].iso] ?? '#6b7280', px);
    ctx.save();
    ctx.shadowColor = 'rgba(20,30,45,0.28)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 1.5;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(gr.x, gr.y, r + 2 * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = OWNER_INK[g.owners[gr.owner].iso] ?? '#6b7280';
    ctx.beginPath();
    ctx.arc(gr.x, gr.y, r, 0, Math.PI * 2);
    ctx.fill();
    if (selected && selected.owner === gr.owner && selected.arm === gr.arm && selected.regions[0] === gr.regions[0]) {
      ctx.strokeStyle = '#1d6fe0';
      ctx.lineWidth = 2.5 * px;
      ctx.beginPath();
      ctx.arc(gr.x, gr.y, r + 4.5 * px, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    drawGlyph(ctx, gr.moving?.afloat ? 'ship' : ARM_GLYPH[gr.arm], gr.x, gr.y, r * 0.62);
  }
  ctx.globalAlpha = 1;
}

/**
 * Behind a moving group, the road it just covered in its nation's ink; at sea, a white wake as well,
 * so a landing reads as boats crossing.
 */
function drawWake(ctx: CanvasRenderingContext2D, gr: Group, ink: string, px: number) {
  const c = gr.moving!, pts = c.trail.slice(0, -1);
  pts.push([gr.x, gr.y]);
  if (pts.length < 2) return;
  const alpha = ctx.globalAlpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const line = (w: number, colour: string) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = w * px;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  };
  ctx.globalAlpha = alpha * 0.45;
  if (c.afloat || gr.arm === 'fleet') line(gr.radius * 0.9, 'rgba(255,255,255,0.9)');
  line(2.4, ink);
  ctx.globalAlpha = alpha;
}
