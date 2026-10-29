// Painting the map: colours, region fills, places, rail, shipping, the marks of war and labels.
// Every function draws in world coordinates on a context the caller has already transformed.

import type { Sim } from '../engine/sim';
import type { DayReport } from '../engine/report';
import { TOKEN_H, TOKEN_W, inkOf, type Group } from './badges';
import { LOOK } from '../engine/knowledge';
import type { Geography, World } from '../engine/world';
import { project } from './shapes';
import { drawGlyph, PLACE_STYLE } from './icons';
import { INFRA_R, SITE_WHOLE, type Place } from './places';
import type { RailLine } from './sites';

/** The printed-atlas palette: paper, land and sea, and four greys of ink. */
export const INK = {
  paper: '#f5f6f4', land: '#f3f2ee', sea: '#dfe7ec', ink: '#1d2933', ink2: '#485866', ink3: '#7d8b96', ink4: '#a9b4bc', hair: '#cbd3d9',
} as const;
/** Each nation's ink, for its formations, its name and the faint wash over its ground. */
export const OWNER_INK: Record<string, string> = {
  CHN: '#9c4a42', TWN: '#3f5f86', JPN: '#86566f', KOR: '#4f7a72', PRK: '#6a5a86', RUS: '#7a6c4a', USA: '#5d7491',
};
/** Land in its holder's ink, washed over the paper at this strength. */
const WASH = 0.045;
export const OWNER_COLOURS: Record<string, string> = Object.fromEntries(Object.entries(OWNER_INK).map(([iso, ink]) => [iso, mix(INK.land, ink, WASH)]));
export const NEUTRAL = INK.land;
export const SEA = INK.sea;
export const COAST = INK.ink2;
export const SANS = '"Barlow Semi Condensed", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif';
export const SERIF = '"Newsreader", "Iowan Old Style", Palatino, Georgia, serif';

/** Two hex colours mixed, t of the way from a to b. */
function mix(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Land in its holder's tint, and nothing else: hardship is drawn as marks where it is true, never as a wash. */
export function regionFill(w: World, r: number): string {
  const g = w.geo;
  if (g.regions[r].kind === 'sea') return SEA;
  const o = w.state.holder[r];
  return o >= 0 ? OWNER_COLOURS[g.owners[o].iso] ?? NEUTRAL : NEUTRAL;
}

/** Screen pixels of red drawn at a port's end of a lane that damage, not a fleet, closes. */
const STUB_PX = 22;

/**
 * Denied sea lanes, where the nation watches them. A lane a hostile fleet stops draws nothing here:
 * the fleet, the ships waiting before it and the cargo that stops there already say it. A lane closed
 * by damage draws a short red stub into its port, darker the more closed. Returns the stubs drawn.
 */
export function drawWar(ctx: CanvasRenderingContext2D, sim: Sim, rep: DayReport, seen: Uint8Array, sh: Shipping, block: Float64Array, px: number): number {
  const g = sim.world.geo, s = sim.world.state;
  // Lanes into one port along one approach share a stub, drawn at the most closed lane's strength.
  const stubs = new Map<string, { L: LanePath; shut: number }>();
  for (const lane of g.lanes) {
    const open = rep.laneOpen[lane.id], L = sh.lanes[lane.id];
    if (open > 0.95 || !L || block[lane.id] !== Infinity) continue;
    if (sim.player >= 0 && s.holder[lane.to] !== sim.player && seen[lane.to] < LOOK.watched) continue;
    const [x, y, heading] = pointAt(L, L.total);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${heading.toFixed(1)}`, prev = stubs.get(key);
    if (!prev || prev.shut < 1 - open) stubs.set(key, { L, shut: 1 - open });
  }
  ctx.lineWidth = 2 * px;
  ctx.lineCap = 'round';
  for (const { L, shut } of stubs.values()) {
    const [ax, ay] = pointAt(L, Math.max(0, L.total - STUB_PX * px)), [bx, by] = pointAt(L, L.total);
    ctx.strokeStyle = `rgba(196,82,59,${0.25 + 0.6 * shut})`;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  return stubs.size;
}

export type Box = { x0: number; y0: number; x1: number; y1: number };

/** Rail lines, built once: every point for close views, a thinned copy for wide ones. */
export interface Rail { readonly fine: Path2D; readonly coarse: Path2D }

/** World units below which a wide view's rail drops a point. */
const RAIL_COARSE = 0.04;

export function buildRail(lines: readonly RailLine[]): Rail {
  const fine = new Path2D(), coarse = new Path2D();
  for (const line of lines) {
    const pts = line.points.map(([lon, lat]) => project(lon, lat));
    pts.forEach(([x, y], i) => (i === 0 ? fine.moveTo(x, y) : fine.lineTo(x, y)));
    let [lx, ly] = pts[0];
    coarse.moveTo(lx, ly);
    pts.forEach(([x, y], i) => {
      if (i === pts.length - 1 || Math.hypot(x - lx, y - ly) >= RAIL_COARSE) { coarse.lineTo(x, y); lx = x; ly = y; }
    });
  }
  return { fine, coarse };
}

/** Rail stays quiet: a hairline from the strait overview, the white-dashed track only up close. */
export function drawRail(ctx: CanvasRenderingContext2D, rail: Rail, k: number, px: number) {
  if (k < 60) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (k < 220) {
    ctx.strokeStyle = 'rgba(118,124,134,0.32)';
    ctx.lineWidth = px;
    ctx.stroke(k < 120 ? rail.coarse : rail.fine);
    return;
  }
  for (const [w, colour, dash] of [[2.6, 'rgba(118,124,134,0.45)', null], [1.1, 'rgba(255,255,255,0.95)', [5, 5]]] as const) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = w * px;
    ctx.setLineDash(dash ? dash.map((d) => d * px) : []);
    ctx.stroke(rail.fine);
  }
  ctx.setLineDash([]);
}

/** One engine lane as drawn: its harbour, the sea zones it crosses, the harbour it ends at. */
export interface LanePath {
  readonly pts: [number, number][];
  readonly seg: number[];
  readonly total: number;
  /** Distance along it to each sea zone it crosses, in the lane's order of zones. */
  readonly zones: number[];
  /** Ships it carries on average while open. */
  readonly ships: number;
}
export interface Shipping {
  /** By lane id; undefined for lanes with no sea leg (overland pipelines and rail). */
  readonly lanes: readonly (LanePath | undefined)[];
}

/** Merchant ships per world unit of a coastal lane, before blockades. */
const COASTAL_SHIPS_PER_UNIT = 0.1;
/**
 * Merchant ships per world unit across all of one nation's import lanes, per square root of its
 * trade in units of $100bn: the engine splits a nation's imports evenly over its import lanes, so a
 * nation with few lanes, like Taiwan, crowds each one.
 */
const IMPORT_SHIPS_PER_UNIT = 0.4;
/** World units a merchant ship covers per second of real time. */
const SHIP_SPEED = 0.07;
/** The map scale at and above which every lane carries all its ships. */
const SHIPS_FULL_K = 100;

/** `harbour(r, toward)` is where a lane meets land region r coming from the point `toward`. */
export function buildShipping(g: Geography, centre: readonly [number, number][], harbour: (r: number, toward: readonly [number, number]) => [number, number]): Shipping {
  const importLanes = new Float64Array(g.owners.length);
  for (const l of g.lanes) if (l.purpose === 'import' && g.homeOwner[l.to] >= 0) importLanes[g.homeOwner[l.to]]++;
  const perUnit = (o: number) => {
    const f = g.owners[o]?.facts, trade = f?.importsUsd?.value ?? f?.exportsUsd?.value ?? 1e10;
    return (IMPORT_SHIPS_PER_UNIT * Math.sqrt(trade / 1e11)) / Math.max(1, importLanes[o]);
  };
  const lanes = g.lanes.map((l): LanePath | undefined => {
    if (!l.via.length) return undefined;
    const sea = l.via.map((z) => centre[z]);
    const ashore = g.regions[l.from]?.kind === 'land' ? 1 : 0;
    const pts = [...(ashore ? [harbour(l.from, sea[0])] : []), ...sea, harbour(l.to, sea[sea.length - 1])];
    const seg: number[] = [], zones: number[] = [];
    let total = 0;
    if (!ashore) zones.push(0);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], d = Math.hypot(bx - ax, by - ay);
      seg.push(d);
      total += d;
      if (i - ashore < l.via.length) zones.push(total);
    }
    return { pts, seg, total, zones, ships: total * (l.purpose === 'import' ? perUnit(g.homeOwner[l.to]) : COASTAL_SHIPS_PER_UNIT) };
  });
  return { lanes };
}

/** The point `d` world units along a lane, and the heading of the leg it is on. */
export function pointAt(L: LanePath, d: number): [number, number, number] {
  let i = 0;
  while (i < L.seg.length - 1 && d > L.seg[i]) { d -= L.seg[i]; i++; }
  const [ax, ay] = L.pts[i], [bx, by] = L.pts[i + 1];
  const u = Math.min(1, Math.max(0, d / (L.seg[i] || 1)));
  return [ax + (bx - ax) * u, ay + (by - ay) * u, Math.atan2(by - ay, bx - ax)];
}

/** Screen pixels between merchant ships waiting at a blockade, and the longest line drawn on one approach. */
const QUEUE_PX = 11;
const QUEUE_MAX = 6;

/**
 * Merchant ships sailing the engine's lanes. Each lane carries ships in proportion to the share of
 * it blockades leave open, so a blockade empties exactly the lanes it denies. Where a hostile fleet
 * stands on a lane (`block`, the distance along it, or Infinity), nothing sails past it: the ships
 * that would have wait in a still line on the approach, longer the more of the lane is denied.
 * No lane track is drawn: the ships are the traffic. Lanes in `lit`, a selected port's, are drawn
 * and their ships strong. Only ships inside `box` are drawn; returns how many sail, per lane, and
 * how many wait.
 */
export function drawShipping(ctx: CanvasRenderingContext2D, sh: Shipping, open: Float64Array, block: Float64Array, t: number, px: number, box: Box, lit: ReadonlySet<number>): { sailing: Uint16Array; waiting: number } {
  ctx.setLineDash([3 * px, 4 * px]);
  ctx.strokeStyle = 'rgba(47,116,192,0.75)';
  ctx.lineWidth = 2.2 * px;
  for (const id of lit) {
    const L = sh.lanes[id];
    if (!L) continue;
    ctx.beginPath();
    L.pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const drawn = new Uint16Array(sh.lanes.length);
  // Lanes that reach a blockade along the same approach share one line, so it reads as one queue.
  const queues = new Map<string, number>();
  let waitingDrawn = 0;
  const ship = (x: number, y: number, heading: number, wake: boolean, strong: boolean) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heading);
    if (wake) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.4 * px;
      ctx.beginPath();
      ctx.moveTo(-4 * px, 0);
      ctx.lineTo(-14 * px, 0);
      ctx.stroke();
    }
    ctx.fillStyle = strong ? '#2f74c0' : '#55657a';
    ctx.beginPath();
    ctx.moveTo(5 * px, 0); ctx.lineTo(2.5 * px, -1.8 * px); ctx.lineTo(-4 * px, -1.8 * px); ctx.lineTo(-4 * px, 1.8 * px); ctx.lineTo(2.5 * px, 1.8 * px);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  // Wide views carry fewer ships, so a whole-region view does not read as solid lines.
  const thin = Math.min(1, 1 / (px * SHIPS_FULL_K));
  sh.lanes.forEach((L, id) => {
    if (!L) return;
    // A lane averaging under one ship carries one or none, decided by its phase, so short lanes stay quiet.
    const phase = (id * 0.618) % 1, ships = Math.floor(L.ships * open[id] * thin + phase), slots = Math.max(1, Math.ceil(L.ships));
    let held = 0;
    for (let j = 0; j < ships; j++) {
      const back = j % 2 === 1;
      let f = (j / slots + phase + ((j * 0.618) % 1) * 0.06 + (t * SHIP_SPEED) / L.total) % 1;
      if (back) f = 1 - f;
      if (f * L.total > block[id]) { held++; continue; }
      const [x, y, heading] = pointAt(L, f * L.total);
      if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
      drawn[id]++;
      ship(x, y, heading + (back ? Math.PI : 0), true, lit.has(id));
    }
    if (block[id] === Infinity) return;
    const [bx, by, heading] = pointAt(L, Math.max(0, block[id] - 1e-6));
    const key = `${bx.toFixed(3)},${by.toFixed(3)},${heading.toFixed(1)}`;
    const ahead = queues.get(key) ?? 0, wait = Math.min(QUEUE_MAX - ahead, held + Math.ceil(L.ships * (1 - open[id]) * thin * 0.5));
    for (let q = ahead; q < ahead + wait; q++) {
      const [x, y, h] = pointAt(L, Math.max(0, block[id] - (q + 1.5) * QUEUE_PX * px));
      if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
      waitingDrawn++;
      ship(x, y, h, false, lit.has(id));
    }
    queues.set(key, ahead + Math.max(0, wait));
  });
  return { sailing: drawn, waiting: waitingDrawn };
}

/**
 * Cities as white dots ringed in ink, infrastructure as small coloured chips with a glyph. A damaged
 * site reads as a gauge: graphite covers the share of its chip that is lost, clockwise from the top,
 * under a thin red rim of the same length, so a wrecked one has gone dark.
 */
export function drawPlaces(ctx: CanvasRenderingContext2D, shown: readonly Place[], px: number, condition: (siteId: number) => number, selected?: Place | null) {
  for (const p of shown) {
    if (p.kind === 'city') continue;
    const st = PLACE_STYLE[p.kind];
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, (INFRA_R + 1.5) * px, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = st.colour;
    ctx.beginPath();
    ctx.arc(p.x, p.y, INFRA_R * px, 0, Math.PI * 2);
    ctx.fill();
    const lost = p.siteId >= 0 ? 1 - condition(p.siteId) : 0;
    if (lost > 1 - SITE_WHOLE) {
      const a0 = -Math.PI / 2, a1 = a0 + lost * Math.PI * 2;
      ctx.fillStyle = '#3b4047';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.arc(p.x, p.y, INFRA_R * px, a0, a1);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#c4523b';
      ctx.lineWidth = 1.6 * px;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (INFRA_R + 1.2) * px, a0, a1);
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    drawGlyph(ctx, st.glyph, p.x, p.y, INFRA_R * 0.6 * px);
  }
  for (const p of shown) {
    if (p.site.kind !== 'city') continue;
    const r = p.radius * px;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = 1.3 * px;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (p.site.population >= 5e6) {
      ctx.fillStyle = INK.ink;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (selected) {
    ctx.strokeStyle = '#1d2933';
    ctx.lineWidth = 2.5 * px;
    ctx.beginPath();
    ctx.arc(selected.x, selected.y, (selected.radius + 5) * px, 0, Math.PI * 2);
    ctx.stroke();
  }
}

const SEAS: readonly [string, number, number, number][] = [
  ['Taiwan Strait', 119.55, 24.0, -0.95], ['East China Sea', 123.2, 28.6, 0], ['South China Sea', 117.3, 21.6, 0], ['Philippine Sea', 123.4, 22.6, 0],
];
const NATIONS: readonly [string, string, number, number][] = [['CHINA', 'CHN', 117.3, 27.4], ['TAIWAN', 'TWN', 121.08, 23.62]];

function halo(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number) {
  ctx.lineWidth = 3 * px;
  ctx.strokeStyle = 'rgba(245,246,244,0.9)';
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

/** A count in words, exact below ten thousand so a stock that runs down shows each drop: 840, 1,149, 12k, 1.2m, 3.4bn. */
export const fmt = (x: number) =>
  x >= 1e9 ? `${(x / 1e9).toFixed(1)}bn` : x >= 1e6 ? `${(x / 1e6).toFixed(1)}m` : x >= 1e4 ? `${Math.round(x / 1e3)}k` : Math.round(x).toLocaleString('en-US');

/** The widest a drag tag runs before it breaks onto another line, so a long plan stays near the pointer. A guess. */
const MAX_TAG_PX = 440;

/**
 * Where the drag tag goes: beside the pointer, broken at its ` · ` stops into lines that fit the map,
 * and pushed back inside the map (left of `right`, above `bottom`) when it would run off.
 */
export function pillBox(text: string, width: (s: string) => number, x: number, y: number, right: number, bottom: number) {
  const PAD = 10, LINE = 18, GAP = 8, fit = Math.min(MAX_TAG_PX, Math.max(120, right - 2 * GAP)) - 2 * PAD;
  const lines: string[] = [];
  for (const part of text.split(' · ')) {
    const last = lines.length - 1, joined = last >= 0 ? `${lines[last]} · ${part}` : part;
    if (last >= 0 && width(joined) <= fit) lines[last] = joined;
    else lines.push(part);
  }
  const w = Math.max(...lines.map(width)) + 2 * PAD, h = lines.length * LINE + 6;
  const bx = Math.max(GAP, Math.min(x + 16, right - GAP - w));
  const by = y + 14 + h <= bottom - GAP ? y + 14 : Math.max(GAP, y - 14 - h);
  return { lines, x: bx, y: by, w, h, line: LINE };
}
const CREW: Record<Group['arm'], string> = { army: 'troops', fleet: 'sailors', air: 'aircraft' };
const SERVICE_WORD: Record<Group['arm'], string> = { army: 'ground forces', fleet: 'warships', air: 'air wing' };

/** What a formation's name carries in italics under it: its strength and mission, or for one seen, how many and when. A battalion forming already counts itself in its name. */
export function formationNote(b: Group, mission: (b: Group) => string): string {
  if (b.forming) return 'reservists reporting';
  if (b.how !== LOOK.own) return `about ${fmt(b.total)}${b.age > 1 ? `, seen ${b.age} days ago` : ''}`;
  const doing = mission(b);
  return `${fmt(b.total)} ${CREW[b.arm]}${doing ? ` · ${doing}` : ''}`;
}

/** A word set under a city's name, in its own ink. */
export interface Note { readonly text: string; readonly colour: string }
/** A note as drawn: the region whose city carries it, its words and screen point. */
export interface NoteDrawn { readonly region: number; readonly text: string; readonly x: number; readonly y: number }
const NOTE_FONT = `italic 500 12.5px ${SERIF}`;

/** Formation names drawn per view at most, kept in `namedGroups`' order when more would show. A guess, checked by calm.cjs. */
export const LABEL_BUDGET = 20;
/** The player's own formations this close to the aim are named. A guess. */
export const AIM_NAMES_KM = 300;
/** From this scale up every formation is named, foreign ones with their estimate. */
const ALL_NAMES_K = 250;

/** What decides which formations are named: the view, the aim's district and point, what is selected, hovered or fighting. */
export interface Naming {
  readonly player: number;
  readonly k: number;
  readonly aim: { readonly at: number; readonly x: number; readonly y: number; readonly reach: number } | null;
  readonly selected: Group | null;
  readonly hovered: Group | null;
  /** Regions where a battle the player's side fights goes on. */
  readonly fighting: ReadonlySet<number>;
}

/**
 * The formations to name, most wanted first: the hovered token, the selected one, those at the aim,
 * those in battle and the player's battalions forming, the player's own within reach of the aim, then the player's own by size while it
 * has no aim. Foreign sightings are named only by those ranks or close in. A token left out keeps
 * its name on hover.
 */
export function namedGroups(groups: readonly Group[], n: Naming): Group[] {
  const own = (b: Group) => n.player < 0 || b.owner === n.player;
  const near = (b: Group) => (n.aim ? Math.hypot(b.x - n.aim.x, b.y - n.aim.y) : Infinity);
  const rank = (b: Group) =>
    b === n.hovered ? 0
      : b === n.selected ? 1
        : n.aim && b.regions.includes(n.aim.at) ? 2
          : b.regions.some((r) => n.fighting.has(r)) || (own(b) && b.forming) ? 3
            : own(b) && n.aim && near(b) <= n.aim.reach ? 4
              : own(b) && (!n.aim || n.k > ALL_NAMES_K) ? 5
                : n.k > ALL_NAMES_K ? 6 : Infinity;
  return groups.map((b) => ({ b, r: rank(b) })).filter((x) => x.r < Infinity)
    .sort((x, y) => x.r - y.r || (x.r === 4 ? near(x.b) - near(y.b) : y.b.total - x.b.total))
    .map((x) => x.b);
}

/**
 * Names, quiet to loud: seas and nations underneath, then formations by `named` up to the budget,
 * then cities by size, then infrastructure when zoomed in, then district names wherever no city
 * already names the place. A name that would cover a formation or a louder name is skipped. A city
 * with a note (a capital's footing word) carries it in italics under its name, and is never skipped.
 * Returns the formations named and the notes drawn.
 */
export function drawLabels(ctx: CanvasRenderingContext2D, g: Geography, centre: readonly [number, number][], k: number, badges: readonly Group[], named: readonly Group[], hovered: Group | null, shown: readonly Place[], avoid: readonly Box[], mission: (b: Group) => string, notes: ReadonlyMap<number, Note> = new Map()): { named: Group[]; noted: NoteDrawn[] } {
  // Text is set in screen pixels: fonts a fraction of a world unit tall render with broken metrics.
  const m = ctx.getTransform(), dpr = devicePixelRatio, W = ctx.canvas.width / dpr;
  const toScreen = (x: number, y: number): [number, number] => [(m.a * x + m.e) / dpr, (m.d * y + m.f) / dpr];
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  if (k >= 60) {
    ctx.font = `italic 400 14px ${SERIF}`;
    ctx.fillStyle = 'rgba(70,98,120,0.72)';
    for (const [name, lon, lat, rot] of SEAS) {
      const [x, y] = toScreen(...project(lon, lat));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillText(name, 0, 0);
      ctx.restore();
    }
    ctx.font = `500 15px ${SANS}`;
    for (const [name, iso, lon, lat] of NATIONS) {
      const [x, y] = toScreen(...project(lon, lat));
      ctx.fillStyle = `${OWNER_INK[iso] ?? INK.ink2}80`;
      ctx.fillText(name.split('').join('\u2009'), x, y);
    }
  }
  const taken: Box[] = [...avoid, ...badges.map((b) => {
    const hw = b.radius + 2, hh = b.radius * TOKEN_H / TOKEN_W + 2;
    return { x0: b.sx - hw, y0: b.sy - hh - (b.echelon ? 10 : 0), x1: b.sx + hw, y1: b.sy + hh };
  })];
  // A home off the map is named under the forces waiting there at the edge, so they do not read as forces at sea.
  ctx.font = `italic 400 12px ${SERIF}`;
  ctx.fillStyle = INK.ink3;
  for (const r of g.regions) {
    if (r.kind !== 'home' || !badges.some((b) => !b.moving && b.regions.includes(r.id))) continue;
    const [x, y] = toScreen(...centre[r.id]), text = `${r.name}, off the map`, w = ctx.measureText(text).width;
    const cx = Math.max(w / 2 + 4, Math.min(W - w / 2 - 4, x)), base = y + 30;
    taken.push({ x0: cx - w / 2, y0: base - 10, x1: cx + w / 2, y1: base + 3 });
    halo(ctx, text, cx, base, 1);
  }
  // Infrastructure icons block other infrastructure names, but a city's name may run over them:
  // a reader looks for Xiamen before the power plant beside it.
  const icons: Box[] = [];
  for (const p of shown) {
    const [x, y] = toScreen(p.x, p.y), r = p.radius;
    (p.kind === 'city' ? taken : icons).push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
  }
  // A name that would run off the canvas, as one beside forces drawn at the map's edge would, takes another spot.
  const overlaps = (a: Box, list: Box[]) => a.x0 < 0 || a.x1 > W || list.some((b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1);
  // A formation's name sits to its right, else its left, else below, with what it is in italics under
  // it once zoomed in or hovered. A command's fleet and air wing leave the name to its army.
  const drawn: Group[] = [];
  for (const b of named) {
    if (drawn.length >= LABEL_BUDGET) break;
    if (b.command >= 0 && b.arm !== 'army' && badges.some((o) => o.command === b.command && o.arm === 'army')) continue;
    const own = b.how === LOOK.own, sub = k >= 140 || b === hovered;
    const name = b.name || `${g.owners[b.owner].name} ${SERVICE_WORD[b.arm]}`;
    const note = formationNote(b, mission);
    ctx.font = `500 12px ${SANS}`;
    const w1 = ctx.measureText(name).width;
    ctx.font = `italic 400 11.5px ${SERIF}`;
    const w2 = sub ? ctx.measureText(note).width : 0, w = Math.max(w1, w2), h = sub ? 26 : 13;
    const hw = b.radius, hh = b.radius * TOKEN_H / TOKEN_W;
    const spots: [number, number, CanvasTextAlign][] = [[b.sx + hw + 7, b.sy + (sub ? -1 : 4), 'left'], [b.sx - hw - 7, b.sy + (sub ? -1 : 4), 'right'], [b.sx, b.sy + hh + 13, 'center']];
    for (const [x, y, align] of spots) {
      const x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
      const box = { x0, y0: y - 10, x1: x0 + w, y1: y - 10 + h };
      if (overlaps(box, taken)) continue;
      taken.push(box);
      drawn.push(b);
      ctx.globalAlpha = inkOf(b);
      ctx.textAlign = align;
      ctx.font = `500 12px ${SANS}`;
      ctx.fillStyle = own ? INK.ink : OWNER_INK[g.owners[b.owner].iso] ?? INK.ink2;
      halo(ctx, name, x, y, 1);
      if (sub) {
        ctx.font = `italic 400 11.5px ${SERIF}`;
        ctx.fillStyle = INK.ink2;
        halo(ctx, note, x, y + 13, 1);
      }
      ctx.globalAlpha = 1;
      break;
    }
  }
  ctx.textAlign = 'center';
  // A name tries above its mark, then below, right, left and the four corners, and is dropped if all are
  // taken; a noted name takes the first spot then, as its note says something nothing else on the map does.
  const noted: NoteDrawn[] = [];
  const label = (text: string, x: number, y: number, dy: number, font: string, colour: string, overIcons = false, note?: Note, region = -1) => {
    let nw = 0;
    if (note) { ctx.font = NOTE_FONT; nw = ctx.measureText(note.text).width; }
    ctx.font = font;
    const w = Math.max(ctx.measureText(text).width, nw), gap = Math.abs(dy), side = gap + w / 2 + 2, below = note ? 14 : 0;
    // A note under a name above the mark lifts the name by the note's line, clear of the mark.
    const up = y + dy - (dy < 0 ? below : 0);
    const spots: [number, number][] = [[x, up], [x, y + gap + 9], [x + side, y + 4], [x - side, y + 4],
      [x + side, up], [x - side, up], [x + side, y + gap + 9], [x - side, y + gap + 9]];
    const free = spots.find(([cx, base]) => {
      const box = { x0: cx - w / 2, y0: base - 10, x1: cx + w / 2, y1: base + 3 + below };
      return !overlaps(box, taken) && (overIcons || !overlaps(box, icons));
    }) ?? (note ? spots[0] : undefined);
    if (!free) return;
    const [cx, base] = free;
    taken.push({ x0: cx - w / 2, y0: base - 10, x1: cx + w / 2, y1: base + 3 + below });
    ctx.fillStyle = colour;
    halo(ctx, text, cx, base, 1);
    if (!note) return;
    ctx.font = NOTE_FONT;
    ctx.fillStyle = note.colour;
    halo(ctx, note.text, cx, base + below, 1);
    noted.push({ region, text: note.text, x: cx, y: base + below });
  };
  const cities = shown.flatMap((p) => (p.site.kind === 'city' ? [{ p, pop: p.site.population }] : [])).sort((a, b) => b.pop - a.pop);
  const placed = new Set<number>();
  for (const { p, pop } of cities) {
    const [x, y] = toScreen(p.x, p.y);
    const big = pop >= 3e6, r = p.site.region, note = placed.has(r) ? undefined : notes.get(r);
    placed.add(r);
    label(p.site.name, x, y, -(p.radius + 4), `${big ? 500 : 400} ${big ? 13 : 11.5}px ${SERIF}`, big ? INK.ink : INK.ink2, pop >= 1e6, note, r);
  }
  // A nation whose capital is not in view carries its word under its name instead.
  if (k >= 60) {
    ctx.font = NOTE_FONT;
    for (const [, iso, lon, lat] of NATIONS) {
      const o = g.owners.findIndex((x) => x.iso === iso), cap = o >= 0 ? g.capital[o] : -1, note = notes.get(cap);
      if (!note || noted.some((n) => n.region === cap)) continue;
      const [x, y] = toScreen(...project(lon, lat));
      ctx.fillStyle = note.colour;
      halo(ctx, note.text, x, y + 15, 1);
      noted.push({ region: cap, text: note.text, x, y: y + 15 });
    }
  }
  if (k >= 220) {
    for (const p of shown) {
      if (p.kind === 'city') continue;
      const [x, y] = toScreen(p.x, p.y);
      label(p.site.name, x, y, INFRA_R + 12, `500 10px ${SANS}`, PLACE_STYLE[p.kind].colour);
    }
  }
  if (k < 40) { ctx.restore(); return { named: drawn, noted }; }
  const minPeople = k > 200 ? 0 : k > 120 ? 2e6 : 6e6;
  const cityNames = new Set(cities.map(({ p }) => p.site.name));
  const cityXY = cities.map(({ p }) => toScreen(p.x, p.y));
  const regions = g.regions.filter((r) => r.kind === 'land' && r.people0 >= minPeople).sort((a, b) => b.people0 - a.people0);
  for (const r of regions) {
    const [x, y] = toScreen(...centre[r.id]);
    if (cityNames.has(r.name) || cityXY.some(([cx, cy]) => Math.hypot(cx - x, cy - y) < 0.3 * k)) continue;
    label(r.name.toUpperCase(), x, y, 4, `500 9.5px ${SANS}`, INK.ink3);
  }
  ctx.restore();
  return { named: drawn, noted };
}
