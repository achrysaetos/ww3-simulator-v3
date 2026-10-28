// Goods on the move, as quiet particles: cargo along the sea lanes and supplies along the roads to
// the fronts. Their density follows how much moves, so a lane a blockade or a wrecked port closes
// thins and empties, and a front cut off from home goes quiet.
//
// The engine reports imports per nation and how open each lane is, not cargo per lane, so a lane's
// flow is its nation's imports against their first day, times the share of the lane left open, close
// to how the engine shares a nation's imports among its lanes. Supply on land is drawn from the forces' needs at the front
// (troops there, times the share of their food and fuel they got) back along their own network; a front
// getting under half its needs draws a thin line in the colour of trouble.

import type { Sim } from '../engine/sim';
import type { DayReport } from '../engine/report';
import { LOOK } from '../engine/knowledge';
import { STANCE, type Geography } from '../engine/world';
import { TALLY, forcesAt } from '../engine/formations';
import { OWNER_INK, type Shipping } from './paint';
import { detail } from './motion';

type Box = { x0: number; y0: number; x1: number; y1: number };

/** One road leg of a supply line, from the rear toward the front. */
interface Leg { ax: number; ay: number; bx: number; by: number; len: number; share: number; ink: string }

/**
 * One stretch of sea track, shared by every lane that sails it. Its cargo is the sum of theirs, so a
 * busy trunk is denser than a branch rather than drawn once per lane on top of itself.
 */
interface Stretch {
  ax: number; ay: number; bx: number; by: number; len: number;
  /** Each lane on it: its id, the distance along the lane where the stretch begins, whether it sails a to b, and its ships per world unit. */
  lanes: { id: number; from: number; forward: boolean; traffic: number }[];
  /** Today: cargo density (lane traffic times its share of normal cargo) and the way most of it goes. */
  flow: number;
  forward: boolean;
}

/** Screen pixels between cargo particles on a stretch of typical traffic; busier stretches pack closer. */
const CARGO_GAP_PX = 30;
/** Ships per world unit counted as typical traffic, and the most a busy trunk is packed to. */
const TYPICAL_TRAFFIC = 0.15;
const MAX_PACK = 3.5;
/** Screen pixels between supply particles on a leg carrying a full army's needs. */
const SUPPLY_GAP_PX = 22;
/** World units a particle moves per second of motion. */
const CARGO_SPEED = 0.16;
const SUPPLY_SPEED = 0.05;
/** Troops at the front whose needs fill a supply leg. */
const FULL_ARMY = 30_000;
/** How many legs back from the front a supply line is drawn, and how much it thins each leg. */
const SUPPLY_DEPTH = 3;
const SUPPLY_FALLOFF = 0.6;
/** A front getting less than this share of its food and fuel draws its line in CUT_INK. */
const CUT = 0.5;
const CUT_INK = '#9c3a30';
/** The share of a full line a cut one is drawn at: thin, but there. */
const CUT_SHOWN = 0.25;

export class Flows {
  /** Per lane: the share of its normal cargo it carries today, 0 to about 1. */
  readonly cargo: Float64Array;
  /** Per lane: the distance along it where a hostile fleet stops traffic, or Infinity. */
  readonly block: Float64Array;
  private legs: Leg[] = [];
  private readonly stretches: Stretch[] = [];
  /** Per owner: food and energy imports on the first day it imported, the measure of normal. */
  private readonly normal: Float64Array;
  /** The day and the player the flows were last read for. */
  private read = '';
  /** Particles drawn in the last frame, per lane and on land. */
  drawnCargo: Uint16Array;
  drawnSupply = 0;

  constructor(private readonly g: Geography, private readonly sh: Shipping) {
    this.cargo = new Float64Array(g.lanes.length).fill(1);
    this.block = new Float64Array(g.lanes.length).fill(Infinity);
    this.normal = new Float64Array(g.owners.length * 2);
    this.drawnCargo = new Uint16Array(g.lanes.length);
    const byKey = new Map<string, Stretch>();
    sh.lanes.forEach((L, id) => {
      if (!L) return;
      let from = 0;
      for (let i = 0; i < L.seg.length; i++) {
        const [ax, ay] = L.pts[i], [bx, by] = L.pts[i + 1];
        const forward = ax < bx || (ax === bx && ay < by), key = forward ? `${ax},${ay},${bx},${by}` : `${bx},${by},${ax},${ay}`;
        let st = byKey.get(key);
        if (!st) {
          st = forward ? { ax, ay, bx, by, len: L.seg[i], lanes: [], flow: 0, forward: true } : { ax: bx, ay: by, bx: ax, by: ay, len: L.seg[i], lanes: [], flow: 0, forward: true };
          byKey.set(key, st);
          this.stretches.push(st);
        }
        st.lanes.push({ id, from, forward, traffic: L.ships / L.total });
        from += L.seg[i];
      }
    });
  }

  /** Re-read once per day. */
  update(sim: Sim, rep: DayReport, seen: Uint8Array, centre: readonly [number, number][]) {
    const s = sim.world.state, p = sim.player;
    if (`${s.day},${p}` === this.read) return;
    this.read = `${s.day},${p}`;
    const g = this.g, O = g.owners.length;
    const ratio = new Float64Array(O).fill(1);
    for (let o = 0; o < O; o++) {
      let sum = 0, n = 0;
      for (let k = 0; k < 2; k++) {
        const now = rep.imports[o * 2 + k];
        if (this.normal[o * 2 + k] <= 0 && now > 0) this.normal[o * 2 + k] = now;
        if (this.normal[o * 2 + k] > 0) { sum += now / this.normal[o * 2 + k]; n++; }
      }
      if (n) ratio[o] = sum / n;
    }
    for (const lane of g.lanes) {
      const o = s.holder[lane.to], open = rep.laneOpen[lane.id];
      this.cargo[lane.id] = Math.min(1.3, open * (lane.purpose === 'import' && o >= 0 ? ratio[o] : 1));
      this.block[lane.id] = Infinity;
      const L = this.sh.lanes[lane.id];
      if (!L || o < 0 || open > 0.95) continue;
      if (p >= 0 && o !== p && seen[lane.to] < LOOK.watched) continue;
      // Traffic stops at the first zone, coming from the far end, where a navy at war with the port's holder stands.
      for (let i = 0; i < lane.via.length; i++) {
        const z = lane.via[i];
        let hostile = false;
        for (let b = 0; b < O && !hostile; b++) hostile = s.stance[o * O + b] === STANCE.war && forcesAt(sim.tally, O, z, b, TALLY.sailors) >= 1;
        if (hostile) { this.block[lane.id] = L.zones[i]; break; }
      }
    }
    for (const st of this.stretches) {
      let flow = 0, way = 0;
      for (const l of st.lanes) {
        if (l.from >= this.block[l.id]) continue;
        const f = l.traffic * this.cargo[l.id];
        flow += f;
        way += l.forward ? f : -f;
      }
      st.flow = flow;
      st.forward = way >= 0;
    }
    this.legs = supplyLegs(sim, rep, seen, centre);
  }

  /** Particles for this frame; `t` is the motion clock, so they stand still while paused. */
  draw(ctx: CanvasRenderingContext2D, t: number, k: number, box: Box) {
    const near = detail(k), px = 1 / k;
    this.drawnCargo.fill(0);
    this.drawnSupply = 0;
    // Wide views keep particles apart on screen, so the overview stays calm.
    const spread = Math.max(1, Math.sqrt(k / 200));
    const r = (1.1 + 0.5 * near) * px;
    ctx.fillStyle = `rgba(40,92,150,${0.3 + 0.35 * near})`;
    ctx.beginPath();
    for (const st of this.stretches) {
      if (st.flow < 0.005 || Math.max(st.ax, st.bx) < box.x0 || Math.min(st.ax, st.bx) > box.x1 || Math.max(st.ay, st.by) < box.y0 || Math.min(st.ay, st.by) > box.y1) continue;
      const gap = (CARGO_GAP_PX * spread * px) / Math.min(MAX_PACK, Math.sqrt(st.flow / TYPICAL_TRAFFIC));
      for (let d = (t * CARGO_SPEED) % gap; d < st.len; d += gap) {
        const u = (st.forward ? d : st.len - d) / st.len, x = st.ax + (st.bx - st.ax) * u, y = st.ay + (st.by - st.ay) * u;
        if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
        ctx.rect(x - r, y - r, 2 * r, 2 * r);
        // Counted against each lane that carries cargo on this stretch, so a cut lane counts none.
        for (const l of st.lanes) if (l.from < this.block[l.id] && this.cargo[l.id] > 0.02) this.drawnCargo[l.id]++;
      }
    }
    ctx.fill();
    if (near <= 0) return;
    ctx.globalAlpha = 0.35 + 0.45 * near;
    let ink = '';
    for (const leg of this.legs) {
      if (leg.ink !== ink) { if (ink) ctx.fill(); ink = leg.ink; ctx.fillStyle = ink; ctx.beginPath(); }
      const gap = (SUPPLY_GAP_PX * spread * px) / leg.share;
      for (let d = (t * SUPPLY_SPEED) % gap; d < leg.len; d += gap) {
        const u = d / leg.len, x = leg.ax + (leg.bx - leg.ax) * u, y = leg.ay + (leg.by - leg.ay) * u;
        if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
        ctx.rect(x - r, y - r, 2 * r, 2 * r);
        this.drawnSupply++;
      }
    }
    if (ink) ctx.fill();
    ctx.globalAlpha = 1;
  }
}

/**
 * Supply lines of every nation the player may follow (its own and its allies', or all when watching):
 * from each force at a front, back along its own land in the same supply network, a few legs deep,
 * each leg carrying the needs of the forces it feeds.
 */
function supplyLegs(sim: Sim, rep: DayReport, seen: Uint8Array, centre: readonly [number, number][]): Leg[] {
  const w = sim.world, g = w.geo, s = w.state, O = g.owners.length, p = sim.player;
  const legs = new Map<string, { a: number; b: number; need: number; o: number; cut: boolean }>();
  const add = (a: number, b: number, need: number, o: number, cut: boolean) => {
    const key = `${a},${b}`, leg = legs.get(key);
    if (leg) { leg.need += need; leg.cut ||= cut; } else legs.set(key, { a, b, need, o, cut });
  };
  const neighbours = (r: number) => {
    const out: number[] = [];
    for (let i = g.adjStart[r]; i < g.adjStart[r + 1]; i++) {
      const l = g.links[g.adjLink[i]];
      if (l.kind === 'land') out.push(l.a === r ? l.b : l.a);
    }
    return out;
  };
  for (let o = 0; o < O; o++) {
    if (p >= 0 && o !== p && s.stance[p * O + o] !== STANCE.ally) continue;
    const war = (h: number) => h >= 0 && h !== o && s.stance[o * O + h] === STANCE.war;
    for (const r of g.regions) {
      if (r.kind !== 'land' || !seen[r.id]) continue;
      const troops = forcesAt(sim.tally, O, r.id, o, TALLY.troops);
      if (troops < 1) continue;
      const near = neighbours(r.id);
      const atFront = war(s.holder[r.id]) || near.some((x) => war(s.holder[x]));
      if (!atFront) continue;
      const got = rep.supplied[r.id * O + o], cut = got < CUT;
      // A starved front still draws a thin line, in the colour of trouble, so the cut shows.
      let need = (troops * (cut ? CUT_SHOWN : got)) / FULL_ARMY;
      // A force on enemy ground is fed from the friendly district behind it.
      let head = r.id;
      if (s.holder[r.id] !== o) {
        const from = near.find((x) => s.holder[x] === o && rep.network[x] >= 0);
        if (from === undefined) continue;
        add(from, r.id, need, o, cut);
        head = from;
      }
      const net = rep.network[head];
      if (net < 0) continue;
      const seenAt = new Set([head]);
      let ring = [head];
      for (let depth = 0; depth < SUPPLY_DEPTH && ring.length; depth++) {
        const next: number[] = [];
        need *= SUPPLY_FALLOFF;
        for (const b of ring) {
          for (const a of neighbours(b)) {
            if (seenAt.has(a) || s.holder[a] !== o || rep.network[a] !== net) continue;
            seenAt.add(a);
            add(a, b, need / ring.length, o, cut);
            next.push(a);
          }
        }
        ring = next;
      }
    }
  }
  const out: Leg[] = [];
  for (const { a, b, need, o, cut } of legs.values()) {
    const [ax, ay] = centre[a], [bx, by] = centre[b];
    out.push({ ax, ay, bx, by, len: Math.hypot(bx - ax, by - ay), share: Math.min(1, need), ink: cut ? CUT_INK : OWNER_INK[g.owners[o].iso] ?? '#555' });
  }
  return out.filter((l) => l.share > 0.02).sort((x, y) => (x.ink < y.ink ? -1 : 1));
}
