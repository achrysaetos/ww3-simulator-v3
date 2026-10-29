// What the map draws between the engine's days. The engine steps whole days; the map carries each
// moving group along its path through the day, flies sorties out and back, and flashes what was
// struck. Two clocks drive it: the day's phase (the share of the current day the clock has run)
// for anything tied to engine progress, and the motion clock, seconds that run faster with the game
// clock and stop while it is paused (`motionRate`).

import type { Sim } from '../engine/sim';
import type { DayReport } from '../engine/report';
import { LOOK } from '../engine/knowledge';
import { FORCE, type ForceKind, type Geography } from '../engine/world';
import { aircraftCarried, forcesAt } from '../engine/formations';
import type { BadgeArm } from './badges';

/** Seconds of motion per real second at a clock speed: none while paused, gently more as days run faster. */
export const motionRate = (daysPerSecond: number) => (daysPerSecond > 0 ? 1.5 + 1.35 * Math.log10(daysPerSecond) : 0);

/** How much the living layer shows at map scale k: nothing extra at the East Asia view, about 0.4 at the strait, all of it close in. */
export const detail = (k: number) => Math.min(1, Math.max(0, Math.log(k / 60) / Math.log(400 / 60)));

type Pt = readonly [number, number];

/** One moving group as drawn this frame. */
export interface Convoy {
  readonly id: number;
  readonly owner: number;
  readonly arm: BadgeArm;
  /** Troops crossing water: drawn as boats. */
  readonly afloat: boolean;
  readonly will: boolean;
  /** The region its forces are counted in, and how many of each kind it carries there. */
  readonly here: number;
  readonly next: number;
  readonly carry: readonly [number, number, number];
  /** Where along its path it is drawn: the index of the region it left, plus the share of the hop done. */
  readonly pos: number;
  readonly x: number;
  readonly y: number;
  /** The stretch of path just behind it, oldest first, ending at its position. */
  readonly trail: readonly Pt[];
  /** The formations it carries. */
  readonly forms: readonly number[];
}

/** How much trail a convoy draws behind it: at most this share of a hop, and at most this many screen pixels. */
const TRAIL = 0.6;
const TRAIL_PX = 40;

/**
 * Moving groups between days. Each day the engine sets where a group is; the map eases it there from
 * where it was drawn, over the day, so it travels instead of jumping and stops when the clock does.
 */
export class Trips {
  private memo = new Map<number, { start: number; target: number; drawn: number; day: number }>();

  constructor(private readonly g: Geography, private readonly point: (r: number, arm: BadgeArm) => Pt) {}

  update(sim: Sim, seen: Uint8Array, phase: number, px: number): Convoy[] {
    const g = this.g, s = sim.world.state, p = sim.player, day = s.day;
    const out: Convoy[] = [], live = new Set<number>();
    for (const it of sim.intents) {
      if (it.status !== 'moving' || it.at >= it.path.length - 1) continue;
      const here = it.path[it.at], next = it.path[it.at + 1];
      if (it.owner !== p && p >= 0 && seen[here] < LOOK.watched) continue;
      const has = (f: ForceKind) => Math.min(f === FORCE.planes ? aircraftCarried(g, s, it) : it.carry[f], forcesAt(sim.tally, g.owners.length, here, it.owner, f));
      const carry = [has(FORCE.troops), has(FORCE.ships), has(FORCE.planes)] as const;
      if (carry[0] + carry[1] + carry[2] < 1) continue;
      live.add(it.id);
      const link = linkKm(g, here, next);
      const target = it.at + Math.min(1, it.progressKm / link);
      let m = this.memo.get(it.id);
      if (!m) this.memo.set(it.id, (m = { start: target, target, drawn: target, day }));
      if (m.day !== day) { m.start = m.drawn; m.target = target; m.day = day; }
      m.drawn = m.start + (m.target - m.start) * phase;
      const arm: BadgeArm = carry[0] > 0 ? 'army' : carry[1] > 0 ? 'fleet' : 'air';
      const afloat = carry[0] > 0 && (g.regions[here].kind === 'sea' || g.regions[next].kind === 'sea');
      const at = (u: number): Pt => {
        const i = Math.max(0, Math.min(it.path.length - 2, Math.floor(u))), f = Math.min(1, Math.max(0, u - i));
        const [ax, ay] = this.point(it.path[i], arm), [bx, by] = this.point(it.path[i + 1], arm);
        return [ax + (bx - ax) * f, ay + (by - ay) * f];
      };
      const trail: Pt[] = [];
      const i = Math.min(it.path.length - 2, Math.floor(m.drawn)), [ax, ay] = this.point(it.path[i], arm), [bx, by] = this.point(it.path[i + 1], arm);
      const back = Math.max(0, m.drawn - Math.min(TRAIL, (TRAIL_PX * px) / (Math.hypot(bx - ax, by - ay) || 1)));
      for (let u = back; u < m.drawn; u = Math.floor(u) + 1) trail.push(at(u));
      const [x, y] = at(m.drawn);
      trail.push([x, y]);
      out.push({ id: it.id, owner: it.owner, arm, afloat, will: it.origin === 'will', here, next, carry, pos: m.drawn, x, y, trail, forms: it.forms });
    }
    for (const id of this.memo.keys()) if (!live.has(id)) this.memo.delete(id);
    return out;
  }
}

function linkKm(g: Geography, a: number, b: number): number {
  for (let k = g.adjStart[a]; k < g.adjStart[a + 1]; k++) {
    const l = g.links[g.adjLink[k]];
    if ((l.a === a && l.b === b) || (l.a === b && l.b === a)) return Math.max(1, l.km);
  }
  return 100;
}

/** Seconds of motion a strike's flash lasts; a target struck again sooner keeps its flash. */
const FLASH_S = 1.6;

/** Where strikes landed, flashing for a moment; the damage they leave is drawn on the place's mark. */
export class Flashes {
  private live = new Map<string, { x: number; y: number; at: number; hit: boolean }>();

  /** Today's strikes, where the player sees the target. */
  record(rep: DayReport, seen: Uint8Array, player: number, at: (to: number, site: number) => Pt, t: number) {
    for (const st of rep.strikes) {
      if (player >= 0 && st.owner !== player && !seen[st.to]) continue;
      const key = `${st.to},${st.site}`, prev = this.live.get(key);
      if (prev && t - prev.at < FLASH_S) continue;
      const [x, y] = at(st.to, st.site);
      this.live.set(key, { x, y, at: t, hit: st.hit });
    }
  }

  /** A bright burst that swells and fades: orange where it hit, a grey puff where nothing was left to hit. */
  draw(ctx: CanvasRenderingContext2D, t: number, px: number): number {
    let n = 0;
    for (const [key, f] of this.live) {
      const age = (t - f.at) / FLASH_S;
      if (age >= 1 || age < 0) { this.live.delete(key); continue; }
      n++;
      const fade = (1 - age) ** 2;
      ctx.fillStyle = f.hit ? `rgba(255,170,60,${0.75 * fade})` : `rgba(150,150,150,${0.5 * fade})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, (4 + 10 * Math.sqrt(age)) * px, 0, Math.PI * 2);
      ctx.fill();
      if (!f.hit) continue;
      ctx.fillStyle = `rgba(255,250,235,${fade})`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 3.5 * (1 - age) * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(196,82,59,${0.8 * fade})`;
      ctx.lineWidth = 1.5 * px;
      ctx.beginPath();
      ctx.arc(f.x, f.y, (6 + 18 * age) * px, 0, Math.PI * 2);
      ctx.stroke();
    }
    return n;
  }
}
