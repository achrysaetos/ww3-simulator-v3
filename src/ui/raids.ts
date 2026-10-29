// Air raids on the map. A live strike reads as a quiet mark on its target, shared by every raid on
// that spot and, at wide views, by raids close by, with jets flying out and back. The player's own
// raids always draw a hairline arc from their bases in the nation's ink; anyone else's show their arcs
// only for what the player has selected. A day a raid the player flies or suffers loses aircraft,
// ink bursts sit on the last third of its arc and its mark carries the loss. A wing covering a sky
// draws a small racetrack orbit over it in its nation's ink, with one jet circling it, instead of a mark.
// A rocket force's salvo flies the same arc with missiles that do not come back.

import type { Sim } from '../engine/sim';
import { LOOK, strikesAt } from '../engine/knowledge';
import { aircraftCarried, isSalvo } from '../engine/formations';
import { project } from './shapes';
import { drawGlyph } from './icons';
import { OWNER_INK } from './paint';
import { detail } from './motion';

type Pt = readonly [number, number];

/** Every live strike on one target, a region or one site in it, whoever flies it; or one nation's cover over a region. */
export interface Raid {
  readonly target: number;
  /** Covering the sky there rather than striking it: flown by one nation, drawn as an orbit. */
  readonly cover: boolean;
  /** Rocket forces' salvos, missiles that fly out and do not come back. */
  readonly salvo: boolean;
  readonly at: Pt;
  planes: number;
  /** Strike orders flying at it. */
  wings: number;
  /** Planes by the nation flying them. */
  readonly byOwner: Map<number, number>;
  /** Planes by the region they fly from. */
  readonly from: Map<number, number>;
  /** Aircraft it lost yesterday, to fighters and launchers. */
  lost: number;
  /** Flown by the player's nation (or anyone's, watching the world): its arc always shows. */
  mine: boolean;
  /** The player is party to it, flying it or under it: its losses show. */
  told: boolean;
}

/** Raids on screen together: one mark, counting every strike order in it. */
export interface RaidMark {
  readonly x: number;
  readonly y: number;
  readonly wings: number;
  readonly planes: number;
  readonly targets: readonly number[];
  /** Whether it bundles a raid the player selected. */
  readonly lit: boolean;
  /** Aircraft its raids the player is party to lost yesterday. */
  readonly lost: number;
}

/** Live strikes by target. Foreign ones show only where the nation watches the ground at either end. */
export function gatherRaids(sim: Sim, seen: Uint8Array, centre: readonly Pt[]): Raid[] {
  const p = sim.player, g = sim.world.geo, s = sim.world.state, raids = new Map<string, Raid>();
  const lost = new Map(sim.report().strikes.map((x) => [x.order, x.byFighters + x.byLaunchers]));
  for (const it of sim.intents) {
    if (it.status !== 'flying' || !(it.owner === p || p < 0 || Math.max(seen[it.path[0]], seen[it.path[1]]) >= LOOK.watched)) continue;
    const salvo = isSalvo(s, it);
    const cover = !salvo && it.site < 0 && !strikesAt(sim.world, sim.tally, it.owner, it.path[1]);
    const key = cover ? `${it.path[1]},cover,${it.owner}` : `${it.path[1]},${it.site}${salvo ? ',salvo' : ''}`;
    let raid = raids.get(key);
    if (!raid) {
      const site = it.site >= 0 ? g.sites[it.site] : null;
      raid = { target: it.path[1], cover, salvo, at: site ? project(site.lon, site.lat) : centre[it.path[1]], planes: 0, wings: 0, byOwner: new Map(), from: new Map(), lost: 0, mine: false, told: false };
      raids.set(key, raid);
    }
    const w = Math.max(1, aircraftCarried(g, sim.world.state, it));
    raid.planes += w;
    raid.wings++;
    raid.byOwner.set(it.owner, (raid.byOwner.get(it.owner) ?? 0) + w);
    raid.from.set(it.path[0], (raid.from.get(it.path[0]) ?? 0) + w);
    raid.lost += lost.get(it.id) ?? 0;
    raid.mine ||= it.owner === p || p < 0;
    raid.told ||= it.owner === p || p < 0 || s.holder[it.path[1]] === p;
  }
  return [...raids.values()];
}

/** Screen pixels within which raids share one mark: wide at the East Asia view, tight closer in. */
const BUNDLE_PX = (k: number) => (k < 60 ? 48 : 14);
/** Degrees of bearing from the target within which a selected raid's bases share one arc. */
const BASES_DEG = 15;
/** Screen pixels a raid's mark sits up and right of its target, clear of a formation's badge or a place's mark. */
const MARK_PX = 12;
const RED = 'rgba(196,82,59,0.85)';

/** The bend of a raid's arc: a fifth of its length to one side, so arcs into one target fan out. */
const bend = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2 - (b[1] - a[1]) * 0.2, (a[1] + b[1]) / 2 + (b[0] - a[0]) * 0.2];

/**
 * Jets on every raid; arcs from their bases (bases close together on screen share one) for the
 * player's own raids and covers, in its ink, and red and dashed for raids `picked` says it selected;
 * bursts on the arcs of raids that lost aircraft yesterday; an orbit over every cover. Drawn under the
 * formations. Returns how many arcs and orbits it drew.
 */
export function drawRaids(ctx: CanvasRenderingContext2D, sim: Sim, raids: readonly Raid[], centre: readonly Pt[], k: number, t: number, picked: (r: Raid) => boolean): { arcs: number; orbits: number } {
  const px = 1 / k, close = detail(k), g = sim.world.geo;
  let arcs = 0, orbits = 0;
  raids.forEach((raid, n) => {
    const lit = picked(raid), ink = OWNER_INK[g.owners[leadOf(raid)].iso] ?? '#555';
    const b = raid.cover ? orbitAt(raid, px) : raid.at, red = lit && !raid.cover;
    if (lit || raid.mine) {
      ctx.strokeStyle = red ? RED : ink;
      ctx.globalAlpha = red ? 1 : raid.cover ? 0.3 : 0.55;
      if (red) ctx.setLineDash([2 * px, 3 * px]);
      ctx.lineDashOffset = red ? -t * 30 * px : 0;
      // Bases seen from the target in about the same direction share one arc, from their middle.
      const bearing = ([r]: [number, number]): Pt => { const [x, y] = centre[r], d = Math.hypot(x - b[0], y - b[1]) || 1; return [(x - b[0]) / d, (y - b[1]) / d]; };
      for (const base of cluster([...raid.from], bearing, ([, planes]) => planes, 2 * Math.sin((BASES_DEG * Math.PI) / 360))) {
        const a = weightedMiddle(base.members, centre), m = bend(a, b);
        ctx.lineWidth = (red ? 1 + 0.4 * Math.log10(base.weight) : 0.6 + 0.25 * Math.log10(base.weight)) * px;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.quadraticCurveTo(m[0], m[1], b[0], b[1]);
        ctx.stroke();
        arcs++;
        if (raid.told && raid.lost >= 0.5) drawBursts(ctx, a, m, b, raid.lost * (base.weight / raid.planes), px);
      }
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      ctx.globalAlpha = 1;
    }
    if (raid.cover) {
      drawOrbit(ctx, b, ink, (n * 0.37) % 1, t, px);
      orbits++;
      return;
    }
    if (close <= 0) return;
    const a = weightedMiddle([...raid.from], centre);
    drawSorties(ctx, a, bend(a, b), b, raid.planes, ink, (n * 0.37) % 1, t, px, close, raid.salvo);
  });
  return { arcs, orbits };
}

/** Screen pixels of an orbit's half length and turn radius. */
const ORBIT_PX = [13, 5] as const;
/** Seconds of motion a jet takes round an orbit. */
const ORBIT_S = 3.2;

/** Where a cover's orbit sits: over its target, nudged up by the owner so two sides' orbits over one sea do not overlap. */
export function orbitAt(raid: Raid, px: number): Pt {
  const lead = [...raid.byOwner.keys()][0] ?? 0;
  return [raid.at[0], raid.at[1] - (lead % 2 ? 1 : -1) * 4 * px];
}

/** A racetrack orbit, a hairline in the owner's ink, with one jet flying round it on the motion clock. */
function drawOrbit(ctx: CanvasRenderingContext2D, c: Pt, ink: string, offset: number, t: number, px: number) {
  const L = ORBIT_PX[0] * px, R = ORBIT_PX[1] * px, [x, y] = c;
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 1.2 * px;
  ctx.beginPath();
  ctx.moveTo(x - L, y - R);
  ctx.lineTo(x + L, y - R);
  ctx.arc(x + L, y, R, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x - L, y + R);
  ctx.arc(x - L, y, R, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.stroke();
  // The jet's place along the track: the two straights, then the two turns.
  const straight = 2 * L, turn = Math.PI * R, total = 2 * straight + 2 * turn;
  let d = ((t / ORBIT_S + offset) % 1) * total, jx: number, jy: number, heading: number;
  if (d < straight) { jx = x - L + d; jy = y - R; heading = 0; }
  else if ((d -= straight) < turn) { const a = -Math.PI / 2 + d / R; jx = x + L + R * Math.cos(a); jy = y + R * Math.sin(a); heading = a + Math.PI / 2; }
  else if ((d -= turn) < straight) { jx = x + L - d; jy = y + R; heading = Math.PI; }
  else { d -= straight; const a = Math.PI / 2 + d / R; jx = x - L + R * Math.cos(a); jy = y + R * Math.sin(a); heading = a + Math.PI / 2; }
  ctx.fillStyle = ink;
  ctx.globalAlpha = 1;
  ctx.translate(jx, jy);
  ctx.rotate(heading + Math.PI / 2);
  drawGlyph(ctx, 'jet', 0, 0, 6.5 * px);
  ctx.restore();
}

/** The nation flying most of a raid's planes. */
function leadOf(raid: Raid): number {
  let lead = -1, most = 0;
  for (const [o, planes] of raid.byOwner) if (planes > most) { most = planes; lead = o; }
  return lead;
}

/**
 * Where a raid lost aircraft: one to three small ink bursts, by the log of the loss, on the last
 * third of its arc, where the defence met it.
 */
function drawBursts(ctx: CanvasRenderingContext2D, a: Pt, m: Pt, b: Pt, lost: number, px: number) {
  const n = Math.min(3, 1 + Math.floor(Math.log10(Math.max(1, lost))));
  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = '#b23a26';
  ctx.lineWidth = 0.9 * px;
  for (let j = 0; j < n; j++) {
    const u = 0.7 + 0.1 * j, r = 3.2 * px;
    const x = (1 - u) ** 2 * a[0] + 2 * u * (1 - u) * m[0] + u * u * b[0], y = (1 - u) ** 2 * a[1] + 2 * u * (1 - u) * m[1] + u * u * b[1];
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const th = (k * Math.PI) / 4 + j;
      ctx.moveTo(x - Math.cos(th) * r, y - Math.sin(th) * r);
      ctx.lineTo(x + Math.cos(th) * r, y + Math.sin(th) * r);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Raids close together on screen share one mark, on the heaviest; `picked` says which raids the player selected. */
export function markRaids(raids: readonly Raid[], k: number, picked: (r: Raid) => boolean): RaidMark[] {
  return cluster(raids.filter((r) => !r.cover), (r) => r.at, (r) => r.planes, BUNDLE_PX(k) / k).map((c) => ({
    x: c.x, y: c.y, planes: c.weight, wings: c.members.reduce((n, r) => n + r.wings, 0), targets: c.members.map((r) => r.target), lit: c.members.some(picked),
    lost: c.members.reduce((n, r) => n + (r.told ? r.lost : 0), 0),
  }));
}

/** The screen box a mark and its count cover, given its target's screen point, for names to keep clear of. */
export const markBox = (sx: number, sy: number) => ({ x0: sx + MARK_PX - 9, y0: sy - MARK_PX - 9, x1: sx + MARK_PX + 44, y1: sy - MARK_PX + 9 });

/**
 * Raid marks: a small red jet diving at what is struck, set off to its upper right so it clears the
 * formation or place under it, with the count of strike orders beside it when there are several and
 * yesterday's aircraft lost, "-14", where the player flies or suffers the raid. Drawn over the
 * formations, in screen pixels; a selected raid's mark is larger.
 */
export function drawRaidMarks(ctx: CanvasRenderingContext2D, marks: readonly RaidMark[]) {
  // Text a fraction of a world unit tall renders with broken metrics, so the marks are set in screen pixels.
  const tr = ctx.getTransform(), dpr = devicePixelRatio;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = '600 10px "Inter", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const m of marks) {
    const x = (tr.a * m.x + tr.e) / dpr + MARK_PX, y = (tr.d * m.y + tr.f) / dpr - MARK_PX, size = m.lit ? 7.5 : 5.5;
    ctx.save();
    ctx.translate(x, y);
    // Nose toward the target, down and to the left.
    ctx.rotate((5 * Math.PI) / 4);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    drawGlyph(ctx, 'jet', 0, 0, size * 1.45);
    ctx.fillStyle = '#b23a26';
    drawGlyph(ctx, 'jet', 0, 0, size);
    ctx.restore();
    const lost = Math.round(m.lost), text = [m.wings >= 2 ? String(m.wings) : '', lost >= 1 ? `\u2212${lost}` : ''].filter(Boolean).join('  ');
    if (!text) continue;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.fillStyle = '#b23a26';
    ctx.strokeText(text, x + size + 2, y);
    ctx.fillText(text, x + size + 2, y);
  }
  ctx.restore();
}

/** The planes-weighted middle of some bases. */
function weightedMiddle(bases: readonly [number, number][], centre: readonly Pt[]): Pt {
  let x = 0, y = 0, w = 0;
  for (const [r, planes] of bases) { x += centre[r][0] * planes; y += centre[r][1] * planes; w += planes; }
  return [x / w, y / w];
}

/** Items within `reach` world units of a heavier one join it; each group sits on its heaviest item. */
function cluster<T>(items: readonly T[], at: (item: T) => Pt, weight: (item: T) => number, reach: number): { x: number; y: number; weight: number; members: T[] }[] {
  const out: { x: number; y: number; weight: number; members: T[] }[] = [];
  for (const item of [...items].sort((a, b) => weight(b) - weight(a))) {
    const [x, y] = at(item);
    let into = out.find((c) => Math.hypot(c.x - x, c.y - y) <= reach);
    if (!into) out.push((into = { x, y, weight: 0, members: [] }));
    into.weight += weight(item);
    into.members.push(item);
  }
  return out;
}

/** Seconds of motion a sortie takes out to its target and home again. */
const SORTIE_S = 2.4;

/**
 * Jets flying a raid's arc out to the target and back, one to three by the raid's size, spaced along
 * it; a salvo's missiles fly it out only, as short ink strokes. They fly on the motion clock, so they hang in the air while the game is paused.
 */
function drawSorties(ctx: CanvasRenderingContext2D, a: Pt, m: Pt, b: Pt, planes: number, ink: string, offset: number, t: number, px: number, close: number, salvo: boolean) {
  const jets = salvo ? 3 : Math.min(3, 1 + Math.floor(Math.log10(Math.max(1, planes))));
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.5 + 0.5 * close;
  for (let j = 0; j < jets; j++) {
    const f = (t / SORTIE_S + offset + j * 0.12) % 1, home = !salvo && f >= 0.5, u = salvo ? f : home ? 2 - 2 * f : 2 * f;
    const x = (1 - u) ** 2 * a[0] + 2 * u * (1 - u) * m[0] + u * u * b[0], y = (1 - u) ** 2 * a[1] + 2 * u * (1 - u) * m[1] + u * u * b[1];
    let dx = 2 * (1 - u) * (m[0] - a[0]) + 2 * u * (b[0] - m[0]), dy = 2 * (1 - u) * (m[1] - a[1]) + 2 * u * (b[1] - m[1]);
    if (home) { dx = -dx; dy = -dy; }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx) + Math.PI / 2);
    if (salvo) ctx.fillRect(-0.8 * px, -2.5 * px, 1.6 * px, 5 * px);
    else drawGlyph(ctx, 'jet', 0, 0, (4 + 2 * close) * px);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
