// The cordon: a quarantine's one mark (designs/look.md section 3, designs/ladder.md section 4). A
// dashed pencil curve in the quarantining nation's ink round the target's land, past the zones of its
// waters the quarantiner's ships stand in, and one line of words beside it with the share of the
// tankers they turned back. Drawn for a quarantine the player's nation runs or suffers, or every one
// when watching. Inspections are announced, so the line is public; it stands where the ships stand.

import type { Sim } from '../engine/sim';
import { FOOTING } from '../engine/world';
import { TALLY, forcesAt } from '../engine/formations';
import { watersOf } from '../engine/laws/shared';
import { turnedBack } from '../engine/laws/sea';
import { INK, OWNER_INK, SERIF } from './paint';
import type { Shapes } from './shapes';

export interface Cordon {
  readonly owner: number;
  readonly toward: number;
  /** The target's sea zones the quarantiner's ships stand in, in order round the target's coast. */
  readonly zones: readonly number[];
  /** Where the line passes each zone, in world coordinates. */
  readonly points: readonly (readonly [number, number])[];
  /** Whether the zones ring the coast all round, so the line closes on itself. */
  readonly closed: boolean;
  readonly words: string;
}

/** A gap wider than this between two zones round the coast leaves the line open there. A guess at what reads as a ring. */
const RING_GAP = (2 * Math.PI) / 3;
/** How far beyond the land's mean spread from its centre the line keeps at least. A guess at what clears the coast. */
const CLEAR = 2;

export function cordons(sim: Sim, shapes: Shapes): Cordon[] {
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length, p = sim.player, out: Cordon[] = [];
  for (let x = 0; x < O; x++) for (let b = 0; b < O; b++) {
    if (s.footing[x * O + b] !== FOOTING.quarantine || (p >= 0 && p !== x && p !== b)) continue;
    const zones = watersOf(g)[b].filter((z) => forcesAt(sim.tally, O, z, x, TALLY.sailors) >= 1);
    if (!zones.length) continue;
    // The line rings the target's land: zones are taken in turn round the centre of its home regions.
    const land = g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === b);
    const cx = land.reduce((a, r) => a + shapes.centre[r.id][0], 0) / land.length, cy = land.reduce((a, r) => a + shapes.centre[r.id][1], 0) / land.length;
    const angle = (z: number) => Math.atan2(shapes.centre[z][1] - cy, shapes.centre[z][0] - cx);
    const round = [...zones].sort((u, v) => angle(u) - angle(v));
    // Start after the widest gap, so an open line runs from one end of the cordon to the other.
    let widest = 0, start = 0;
    round.forEach((z, i) => {
      const next = round[(i + 1) % round.length], gap = (angle(next) - angle(z) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
      if (gap > widest) { widest = gap; start = (i + 1) % round.length; }
    });
    const ordered = [...round.slice(start), ...round.slice(0, start)];
    // Each zone's point stands off the coast, at least a little beyond the land's own spread, so the line rings the land and never crosses it.
    const spread = (CLEAR * land.reduce((a, r) => a + Math.hypot(shapes.centre[r.id][0] - cx, shapes.centre[r.id][1] - cy), 0)) / land.length;
    const points = ordered.map((z): [number, number] => {
      const dx = shapes.centre[z][0] - cx, dy = shapes.centre[z][1] - cy, d = Math.hypot(dx, dy) || 1, r = Math.max(d, spread);
      return [cx + (dx / d) * r, cy + (dy / d) * r];
    });
    const turned = Math.round(turnedBack(g, s, sim.report(), b) * 100);
    out.push({ owner: x, toward: b, zones: ordered, points, closed: ordered.length > 2 && widest <= RING_GAP, words: `${g.owners[x].name}'s quarantine · ${turned}% of tankers turned back` });
  }
  return out;
}

/** Each cordon as a dashed pencil curve past its zones, with its words east of its easternmost zone. Returns how many were drawn. */
export function drawCordons(ctx: CanvasRenderingContext2D, all: readonly Cordon[], iso: readonly string[], px: number): number {
  for (const c of all) {
    const ink = OWNER_INK[iso[c.owner]] ?? INK.ink2, pts = c.points;
    ctx.save();
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 2.2 * px;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([7 * px, 5 * px]);
    ctx.beginPath();
    // A pencil curve through the midpoints between zones, bending at each zone's point.
    const mid = (i: number) => [(pts[i][0] + pts[(i + 1) % pts.length][0]) / 2, (pts[i][1] + pts[(i + 1) % pts.length][1]) / 2] as const;
    if (c.closed) {
      ctx.moveTo(...mid(pts.length - 1));
      for (let i = 0; i < pts.length; i++) ctx.quadraticCurveTo(pts[i][0], pts[i][1], ...mid(i));
    } else {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i][0], pts[i][1], ...mid(i));
      if (pts.length > 1) ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    }
    if (pts.length === 1) ctx.arc(pts[0][0], pts[0][1], 10 * px, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    // The words sit east of the cordon's easternmost zone, over open water.
    const [tx, ty] = pts.reduce((a, q) => (q[0] > a[0] ? q : a)), at = tx + 14 * px;
    ctx.font = `italic 500 ${12 * px}px ${SERIF}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3 * px;
    ctx.strokeStyle = 'rgba(245,246,244,0.9)';
    ctx.strokeText(c.words, at, ty);
    ctx.fillStyle = ink;
    ctx.fillText(c.words, at, ty);
    ctx.restore();
  }
  return all.length;
}
