// Who holds the air, on the map. At war, every sea zone whose sky was fought or flown over today and
// that the player's nation or its enemies flew in carries a light wash in the ink of the side holding
// it, as the player's nation saw it, feathered over the water and cut off by the coast. A contested
// sky carries none. Peace draws nothing.

import type { Sim } from '../engine/sim';
import { skySeen } from '../engine/knowledge';
import { sameSide } from '../engine/laws/shared';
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
    const mine = sameSide(s, O, p, lead), foe = s.stance[p * O + lead] === STANCE.war;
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

/**
 * measured: the wash's own ink where a nation's map ink is too close to the sea to read on it. Taiwan's
 * blue and South Korea's teal washed over the sea at full strength sit 17 and 14 CIELAB units from the
 * plain sea; these deeper inks sit 20, as far as China's red (19) and the US indigo (22) do.
 */
const SKY_INK: Record<string, string> = { TWN: '#22558f', KOR: '#13684c' };

/** The ink a nation's held sky washes in. */
export const skyInk = (iso: string) => SKY_INK[iso] ?? OWNER_INK[iso] ?? '#555';

/** guess: how strongly a held sky's wash shows at its heart, from just held to held outright. */
export const WASH = [0.16, 0.32] as const;
/** guess: how far the wash's edge feathers out, in map units (about 50 km), so a sea zone's grid square never shows. */
const FEATHER = 0.45;

/** The wash is painted at this fraction of the screen's resolution: it is all soft edges, and blurring a small canvas is cheap. */
const SHRINK = 0.25;

/**
 * The wash over each held sea zone, drawn into the base layer after the sea and before the land, so
 * the land covers it and it shows on the water only. The zones are painted solid into a small canvas,
 * where they tile without overlapping, then blurred once by a fixed distance on the map and laid over
 * the sea: the zones' straight edges melt, and the wash ends where the coast does.
 */
export function drawSky(ctx: CanvasRenderingContext2D, scratch: readonly [HTMLCanvasElement, HTMLCanvasElement], sim: Sim, shapes: Shapes, held: readonly SkyHeld[]) {
  if (!held.length) return;
  const g = sim.world.geo, hold = sim.params.skyHold, t = ctx.getTransform();
  const [solid, soft] = scratch, w = Math.ceil(ctx.canvas.width * SHRINK), h = Math.ceil(ctx.canvas.height * SHRINK);
  for (const c of scratch) { c.width = w; c.height = h; }
  const sc = solid.getContext('2d')!;
  sc.setTransform(t.a * SHRINK, 0, 0, t.d * SHRINK, t.e * SHRINK, t.f * SHRINK);
  for (const z of held) {
    const iso = g.owners[z.owner].iso;
    sc.fillStyle = skyInk(iso);
    sc.globalAlpha = WASH[0] + (WASH[1] - WASH[0]) * Math.min(1, (z.share - hold) / (1 - hold));
    sc.fill(shapes.paths[z.region]);
  }
  const bc = soft.getContext('2d')!;
  bc.filter = `blur(${(FEATHER * t.a * SHRINK).toFixed(1)}px)`;
  bc.drawImage(solid, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(soft, 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}
