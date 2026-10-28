// The war on the ground: the front where hostile-held land meets, districts fought over, and land
// changing hands. A front is a border between two holders at war; it fades in where the war
// reaches and out where it moves on, so a front pushed forward over the days is seen to move.

import type { Sim } from '../engine/sim';
import type { DayReport } from '../engine/report';
import { LOOK } from '../engine/knowledge';
import { STANCE } from '../engine/world';
import { TALLY, forcesAt } from '../engine/formations';
import type { Shapes } from './shapes';
import { OWNER_INK } from './paint';
import { detail } from './motion';

/** Real seconds a front segment takes to appear or go, and a capture's wash to fade. */
const FADE_S = 1.2;
const WASH_S = 2.5;

export class Fronts {
  /** Per border link: how strongly its front shows (0 to 1), and whether it is a front today. */
  private links = new Map<number, { v: number; on: boolean; hot: boolean }>();
  /** Districts fought over today, with the ink of whoever is attacking them. */
  private contested: { region: number; ink: string }[] = [];
  private washes: { region: number; ink: string; age: number }[] = [];
  private readonly borderOf = new Map<number, Path2D>();
  private readonly hatch = new Map<string, CanvasPattern>();
  /** The day and the player the fronts were last read for. */
  private read = '';
  private first = true;

  constructor(private readonly shapes: Shapes) {
    for (const b of shapes.borders) this.borderOf.set(b.link, b.path);
  }

  /** Captured districts wash in the taker's ink for a moment. */
  record(sim: Sim, rep: DayReport, seen: Uint8Array) {
    const g = sim.world.geo, p = sim.player;
    for (const c of rep.captures) {
      if (p < 0 || c.from === p || c.to === p || seen[c.region]) this.washes.push({ region: c.region, ink: OWNER_INK[g.owners[c.to].iso] ?? '#555', age: 0 });
    }
  }

  /** Re-reads the fronts once per day; eases each segment toward showing or not over real time. */
  update(sim: Sim, rep: DayReport, seen: Uint8Array, dt: number) {
    const w = sim.world, g = w.geo, s = w.state, O = g.owners.length, p = sim.player;
    if (`${s.day},${p}` !== this.read) {
      this.read = `${s.day},${p}`;
      // Per region fought over today, a side in the battle other than the holder.
      const fought = new Map(rep.battles.map((b) => [b.region, b.sides.find((x) => x !== s.holder[b.region]) ?? -1]));
      for (const v of this.links.values()) v.on = false;
      for (const b of this.shapes.borders) {
        const l = g.links[b.link], ha = s.holder[l.a], hb = s.holder[l.b];
        if (l.kind !== 'land' || ha < 0 || hb < 0 || ha === hb || s.stance[ha * O + hb] !== STANCE.war) continue;
        if (p >= 0 && ha !== p && hb !== p && Math.max(seen[l.a], seen[l.b]) < LOOK.watched) continue;
        const v = this.links.get(b.link) ?? { v: this.first ? 1 : 0, on: true, hot: false };
        v.on = true;
        v.hot = fought.has(l.a) || fought.has(l.b);
        this.links.set(b.link, v);
      }
      this.first = false;
      // Contested: land fought over today, or where troops at war with its holder stand. It is drawn in
      // the ink of the hostile side with the most troops there, else of a side in the battle. Sea zones
      // are not hatched: their outlines are drawn lines on open water, and the fleets show the fight.
      this.contested = [];
      for (const r of g.regions) {
        if (!seen[r.id] || r.kind !== 'land') continue;
        const h = s.holder[r.id];
        let attacker = -1, most = 0;
        for (let b = 0; b < O; b++) {
          const troops = forcesAt(sim.tally, O, r.id, b, TALLY.troops);
          if (b !== h && h >= 0 && s.stance[h * O + b] === STANCE.war && troops > most) { most = troops; attacker = b; }
        }
        if (attacker < 0) attacker = fought.get(r.id) ?? -1;
        if (attacker >= 0) this.contested.push({ region: r.id, ink: OWNER_INK[g.owners[attacker].iso] ?? '#555' });
      }
    }
    for (const [id, v] of this.links) {
      v.v = Math.min(1, Math.max(0, v.v + (v.on ? dt : -dt) / FADE_S));
      if (!v.on && v.v === 0) this.links.delete(id);
    }
    for (const wsh of this.washes) wsh.age += dt / WASH_S;
    this.washes = this.washes.filter((wsh) => wsh.age < 1);
  }

  /** How many front segments were drawn, and which regions were drawn contested. */
  draw(ctx: CanvasRenderingContext2D, k: number, t: number): { fronts: number; contested: number[] } {
    const px = 1 / k, near = detail(k);
    for (const wsh of this.washes) {
      ctx.globalAlpha = 0.4 * (1 - wsh.age) ** 2;
      ctx.fillStyle = wsh.ink;
      ctx.fill(this.shapes.paths[wsh.region]);
    }
    ctx.globalAlpha = 0.16 + 0.2 * near;
    for (const c of this.contested) {
      ctx.fillStyle = this.pattern(ctx, c.ink, px);
      ctx.fill(this.shapes.paths[c.region]);
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    let fronts = 0;
    for (const [id, v] of this.links) {
      const path = this.borderOf.get(id);
      if (!path || v.v <= 0) continue;
      fronts++;
      // The front breathes, faster where it is being fought over; it stands still while the clock is paused.
      const breath = 0.5 + 0.5 * Math.sin(t * (v.hot ? 3 : 1.2) + id);
      ctx.strokeStyle = `rgba(196,82,59,${v.v * (v.hot ? 0.16 + 0.12 * breath : 0.1)})`;
      ctx.lineWidth = (v.hot ? 7 + 3 * breath : 6) * (0.6 + 0.4 * near) * px;
      ctx.stroke(path);
      ctx.strokeStyle = `rgba(150,48,32,${v.v * (0.7 + 0.2 * breath)})`;
      ctx.lineWidth = (1.4 + 0.8 * near) * px;
      ctx.stroke(path);
    }
    return { fronts, contested: this.contested.map((c) => c.region) };
  }

  /** Thin diagonal strokes in the attacker's ink: ground fought over, without a box around it. */
  private pattern(ctx: CanvasRenderingContext2D, ink: string, px: number): CanvasPattern {
    let pat = this.hatch.get(ink);
    if (!pat) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 8;
      const c = tile.getContext('2d')!;
      c.strokeStyle = ink;
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(-2, 10); c.lineTo(10, -2);
      c.moveTo(-2, 2); c.lineTo(2, -2);
      c.moveTo(6, 10); c.lineTo(10, 6);
      c.stroke();
      pat = ctx.createPattern(tile, 'repeat')!;
      this.hatch.set(ink, pat);
    }
    pat.setTransform(new DOMMatrix().scale(px));
    return pat;
  }
}
