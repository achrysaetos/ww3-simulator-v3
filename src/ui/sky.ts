// Who holds the air, on the map. At war, every sea zone whose sky was fought or flown over today and
// that the player's nation or its enemies flew in carries a light wash in the ink of the side holding
// it, as the player's nation saw it. A contested sky carries none. Peace draws nothing.

import type { Sim } from '../engine/sim';
import { skySeen } from '../engine/knowledge';
import { STANCE } from '../engine/world';
import type { Shapes } from './shapes';
import { OWNER_INK } from './paint';

/** A sea zone's sky as the player's nation sees it: held by its side or an enemy, at what share of the sky. */
export interface SkyHeld {
  readonly region: number;
  /** The nation whose ink it carries: the player's for its own side, the enemy leading it otherwise. */
  readonly owner: number;
  readonly ours: boolean;
  /** The holding side's share of the sky. */
  readonly share: number;
}

/** The sea zones whose sky a side holds today, as the player's nation sees them; none at peace. */
export function skyHeld(sim: Sim): SkyHeld[] {
  const w = sim.world, g = w.geo, s = w.state, p = sim.player, O = g.owners.length, rep = sim.report(), hold = sim.params.skyHold;
  if (p < 0 || !s.stance.subarray(p * O, p * O + O).includes(STANCE.war)) return [];
  const out: SkyHeld[] = [];
  for (let r = 0; r < g.regions.length; r++) {
    const lead = rep.skyLead[r];
    if (lead < 0 || g.regions[r].kind !== 'sea') continue;
    const mine = lead === p || s.stance[p * O + lead] === STANCE.ally, foe = s.stance[p * O + lead] === STANCE.war;
    if (!mine && !foe) continue;
    const { ours, theirs } = skySeen(w, sim.tally, rep, sim.intents, p, r);
    const share = ours / Math.max(ours + theirs, 1e-9);
    if (share >= hold) out.push({ region: r, owner: p, ours: true, share });
    else if (share <= 1 - hold) out.push({ region: r, owner: mine ? enemyLead(sim, r) : lead, ours: false, share: 1 - share });
  }
  return out;
}

/** The enemy with the most aircraft over r today. */
function enemyLead(sim: Sim, r: number): number {
  const g = sim.world.geo, s = sim.world.state, p = sim.player, O = g.owners.length, air = sim.report().skyAir;
  let best = -1, most = -1;
  for (let b = 0; b < O; b++) if (s.stance[p * O + b] === STANCE.war && air[r * O + b] > most) { most = air[r * O + b]; best = b; }
  return best;
}

/** guess: how strongly a held sky's wash shows, from just held to held outright. */
const WASH = [0.07, 0.16] as const;

/** The wash over each held sea zone. Drawn over the sea and under coasts, routes and forces. */
export function drawSky(ctx: CanvasRenderingContext2D, sim: Sim, shapes: Shapes, held: readonly SkyHeld[], face = 'wash', px = 1) {
  const g = sim.world.geo, hold = sim.params.skyHold;
  ctx.save();
  if (face === 'none') { ctx.restore(); return; }
  if (face === 'line') {
    for (const h of held) {
      ctx.save();
      ctx.clip(shapes.paths[h.region]);
      ctx.strokeStyle = OWNER_INK[g.owners[h.owner].iso] ?? '#555';
      ctx.globalAlpha = 0.7;
      ctx.setLineDash([2 * px, 3 * px]);
      ctx.lineWidth = 3 * px;
      ctx.stroke(shapes.paths[h.region]);
      ctx.restore();
    }
    ctx.restore();
    return;
  }
  // Feathered, so a held sky reads as air over the water rather than the zone's square.
  ctx.filter = `blur(${Math.max(2, 8 * px * ctx.getTransform().a / devicePixelRatio)}px)`;
  for (const h of held) {
    ctx.fillStyle = OWNER_INK[g.owners[h.owner].iso] ?? '#555';
    ctx.globalAlpha = WASH[0] + (WASH[1] - WASH[0]) * Math.min(1, (h.share - hold) / (1 - hold));
    ctx.fill(shapes.paths[h.region]);
  }
  ctx.restore();
}
