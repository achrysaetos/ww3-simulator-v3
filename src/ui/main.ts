// The map is the screen. It reads the world through the player's nation's sight, shows details and
// why-chains on demand, and turns drags into orders. It never reaches inside the engine's step.

import worldUrl from '../../data-build/out/world.json?url';
import geometryUrl from '../../data-build/out/geometry.json?url';
import { createSim, type Sim } from '../engine/sim';
import type { RawWorld } from '../engine/snapshot';
import { FORCE, KIND, SETTING, SETTINGS, STANCE, cell, forceCell, moodOf, type World } from '../engine/world';
import { sight, estimate } from '../engine/knowledge';
import { why } from '../engine/why';
import type { DayReport } from '../engine/step';
import type { Arm } from '../engine/orders';

interface Feature { id: number; geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] } }
interface Border { link: number; geometry: { type: string; coordinates: unknown } }
interface Geometry { features: Feature[]; borders: Border[] }

const LON0 = 118, LAT0 = 32, COS0 = Math.cos((LAT0 * Math.PI) / 180);
const project = (lon: number, lat: number): [number, number] => [(lon - LON0) * COS0, -(lat - LAT0)];

const OWNER_COLOURS: Record<string, string> = {
  CHN: '#dba08e', TWN: '#8fb4dc', JPN: '#e3bfcc', KOR: '#9fcab3', PRK: '#bfaedd', RUS: '#cfc6ad', USA: '#5f7fa6',
};
const NEUTRAL = '#dcd6c8';
const SEA = '#dde6ec';

async function boot() {
  const [raw, geo] = await Promise.all([
    fetch(worldUrl).then((r) => r.json() as Promise<RawWorld>),
    fetch(geometryUrl).then((r) => r.json() as Promise<Geometry>),
  ]);
  const params = new URLSearchParams(location.search);
  const playAs = params.get('play') ?? 'CHN';
  const sim = createSim(raw);
  sim.player = sim.world.geo.owners.findIndex((o) => o.iso === playAs);
  new Game(sim, geo, raw);
}

class Game {
  private readonly canvas = document.getElementById('map') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d')!;
  private readonly paths: Path2D[] = [];
  private readonly centre: [number, number][] = [];
  private readonly borders: { link: number; path: Path2D }[] = [];
  private k = 1;
  private tx = 0;
  private ty = 0;
  private speed = 0;
  private carry = 0;
  private last = performance.now();
  private selected = -1;
  private whyFor = -1;
  private drag: { from: Group | null; x: number; y: number; moved: boolean; pan: boolean; sx: number; sy: number } | null = null;
  /** Force badges as last drawn: one per owner per screen cell, so a national view stays readable. */
  private groups: Group[] = [];
  private hover = -1;
  private seen: Uint8Array;
  private dirty = true;
  private readonly offersSeen = new Set<number>();

  constructor(private readonly sim: Sim, geometry: Geometry, private readonly raw: RawWorld) {
    const g = sim.world.geo;
    for (const r of g.regions) {
      this.paths[r.id] = new Path2D();
      this.centre[r.id] = project(r.lon, r.lat);
    }
    for (const f of geometry.features) {
      const p = this.paths[f.id];
      const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][][];
      for (const poly of polys) for (const ring of poly) {
        ring.forEach(([lon, lat], i) => {
          const [x, y] = project(lon, lat);
          if (i === 0) p.moveTo(x, y); else p.lineTo(x, y);
        });
        p.closePath();
      }
    }
    for (const b of geometry.borders) {
      const p = new Path2D();
      for (const line of lineStrings(b.geometry)) {
        line.forEach(([lon, lat], i) => {
          const [x, y] = project(lon, lat);
          if (i === 0) p.moveTo(x, y); else p.lineTo(x, y);
        });
      }
      this.borders.push({ link: b.link, path: p });
    }
    this.seen = sight(sim.world, sim.player);
    this.fit();
    this.wire();
    (window as unknown as { game: unknown }).game = this.api();
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------ view

  private fit() {
    const w = innerWidth, h = innerHeight;
    this.canvas.width = w * devicePixelRatio;
    this.canvas.height = h * devicePixelRatio;
    // Frame East Asia: about 100E to 146E, 18N to 48N.
    const [x0, y0] = project(100, 48), [x1, y1] = project(146, 18);
    this.k = Math.min(w / (x1 - x0), h / (y1 - y0));
    this.tx = (w - (x1 - x0) * this.k) / 2 - x0 * this.k;
    this.ty = (h - (y1 - y0) * this.k) / 2 - y0 * this.k;
    this.dirty = true;
  }

  private toWorld(px: number, py: number): [number, number] {
    return [(px - this.tx) / this.k, (py - this.ty) / this.k];
  }

  private regionAt(px: number, py: number): number {
    const [x, y] = this.toWorld(px, py);
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = this.sim.world.geo;
    // Land first, so a coast click picks the land, not the sea cell under it.
    for (const pass of ['land', 'outside', 'sea'] as const) {
      for (const r of g.regions) if (r.kind === pass && ctx.isPointInPath(this.paths[r.id], x, y)) return r.id;
    }
    return -1;
  }

  // ------------------------------------------------------------ input

  private wire() {
    addEventListener('resize', () => this.fit());
    const c = this.canvas;
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const f = Math.exp(-e.deltaY * 0.0015);
      this.tx = e.clientX - (e.clientX - this.tx) * f;
      this.ty = e.clientY - (e.clientY - this.ty) * f;
      this.k *= f;
      this.dirty = true;
    }, { passive: false });
    c.addEventListener('pointerdown', (e) => {
      const from = this.ownGroupAt(e.clientX, e.clientY);
      this.drag = { from, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, pan: !from };
      const mine = !!from;
      c.setPointerCapture(e.pointerId);
      c.classList.add(mine ? 'ordering' : 'dragging');
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const d = this.drag;
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) d.moved = true;
      if (d.pan) {
        this.tx += e.clientX - d.x;
        this.ty += e.clientY - d.y;
      } else {
        this.hover = this.regionAt(e.clientX, e.clientY);
      }
      d.x = e.clientX;
      d.y = e.clientY;
      this.dirty = true;
    });
    c.addEventListener('pointerup', (e) => {
      const d = this.drag;
      this.drag = null;
      c.classList.remove('ordering', 'dragging');
      if (!d) return;
      if (!d.moved) {
        this.select(this.regionAt(e.clientX, e.clientY));
      } else if (d.from) {
        const to = this.regionAt(e.clientX, e.clientY);
        if (to >= 0 && d.from.regions.some((r) => r !== to)) this.dragOrder(d.from, to, e.clientX, e.clientY);
      }
      this.hover = -1;
      this.dirty = true;
    });
    for (const b of document.querySelectorAll<HTMLButtonElement>('#bar button[data-speed]')) {
      b.addEventListener('click', () => this.setSpeed(Number(b.dataset.speed)));
    }
    addEventListener('keydown', (e) => {
      if (e.key === ' ') { e.preventDefault(); this.setSpeed(this.speed ? 0 : 7); }
      if (e.key === 'Escape') { this.select(-1); this.hideRing(); }
    });
    const who = document.getElementById('who') as HTMLSelectElement;
    const g = this.sim.world.geo;
    who.innerHTML = `<option value="-1">Watch the world</option>` +
      g.owners.filter((o) => o.depth === 'deep').map((o) => `<option value="${o.id}">Play ${o.name}</option>`).join('');
    who.value = String(this.sim.player);
    who.addEventListener('change', () => {
      this.sim.player = Number(who.value);
      this.seen = sight(this.sim.world, this.sim.player);
      this.dirty = true;
      this.renderPanel();
    });
    this.setSpeed(0);
  }

  private setSpeed(days: number) {
    this.speed = days;
    for (const b of document.querySelectorAll<HTMLButtonElement>('#bar button[data-speed]')) {
      b.classList.toggle('on', Number(b.dataset.speed) === days);
    }
  }

  /** The player's badge under the pointer, or failing that the player's forces in the region under it. */
  private ownGroupAt(px: number, py: number): Group | null {
    const p = this.sim.player;
    if (p < 0) return null;
    for (const gr of this.groups) {
      if (gr.owner === p && Math.hypot(px - gr.sx, py - gr.sy) <= gr.radius + 4) return gr;
    }
    const r = this.regionAt(px, py);
    if (r < 0) return null;
    const g = this.sim.world.geo, a = this.sim.world.state.amount;
    const arm = ARMS.find((k) => a[forceCell(g, r, p, ARM_FORCE[k])] > 0);
    if (!arm) return null;
    const [x, y] = this.centre[r];
    return { owner: p, arm, regions: [r], total: a[forceCell(g, r, p, ARM_FORCE[arm])], x, y, sx: px, sy: py, radius: 0 };
  }

  /**
   * The obvious verb for a drag of your forces: move onto your own or allied ground or the sea.
   * An army onto enemy ground takes it, a fleet onto an enemy coast blockades it, and an air wing
   * onto anything hostile strikes it. Doing any of these to a nation at peace starts a war, so it
   * asks through the verb ring.
   */
  private dragOrder(group: Group, to: number, px: number, py: number) {
    const w = this.sim.world, g = w.geo, p = this.sim.player, O = g.owners.length;
    const from = group.regions.filter((r) => r !== to);
    const holder = w.state.holder[to];
    const stance = holder >= 0 ? w.state.stance[p * O + holder] : STANCE.peace;
    const foreign = holder >= 0 && holder !== p && stance !== STANCE.ally;
    const hostileAtSea = holder < 0 && group.arm === 'air' && this.enemiesAt(to);
    if (!foreign && !hostileAtSea) return this.give('move', from, to, group.arm);
    const act = group.arm === 'fleet' ? () => this.blockade(from, to)
      : group.arm === 'air' ? () => this.strike(from, to)
        : () => this.give('take', from, to, 'army');
    if (hostileAtSea || stance === STANCE.war) return act();
    const label = group.arm === 'fleet' ? `Blockade ${g.owners[holder].name}'s coast`
      : group.arm === 'air' ? `Strike ${g.regions[to].name}` : `Take ${g.regions[to].name}`;
    this.showRing(px, py, [
      { label: `${label} (war with ${g.owners[holder].name})`, danger: true, run: act },
      { label: 'Cancel', run: () => undefined },
    ]);
  }

  private enemiesAt(r: number): boolean {
    const w = this.sim.world, g = w.geo, p = this.sim.player, O = g.owners.length;
    for (let b = 0; b < O; b++) {
      if (w.state.stance[p * O + b] !== STANCE.war) continue;
      const c = forceCell(g, r, b, FORCE.troops);
      if (w.state.amount[c] + w.state.amount[c + 1] + w.state.amount[c + 2] > 0) return true;
    }
    return false;
  }

  private strike(from: number[], to: number) {
    const g = this.sim.world.geo;
    let sent = 0, reason = '', note = '';
    for (const r of from) {
      const res = this.sim.order({ owner: this.sim.player, origin: 'will', act: { verb: 'strike', from: r, to } });
      if (res.ok) { sent++; note ||= res.note; } else reason ||= res.reason;
    }
    if (sent) this.toast(`Air wings striking ${g.regions[to].name} every day${note ? `: ${note}` : ''}.`);
    else this.toast(`Cannot strike ${g.regions[to].name}: ${reason}.`);
    this.dirty = true;
  }

  private blockade(from: number[], coast: number) {
    const g = this.sim.world.geo;
    let sent = 0, reason = '', note = '';
    for (const r of from) {
      const res = this.sim.order({ owner: this.sim.player, origin: 'will', act: { verb: 'blockade', from: r, coast } });
      if (res.ok) { sent++; note ||= res.note; } else reason ||= res.reason;
    }
    if (sent) this.toast(`Fleet sailing to blockade ${g.owners[this.sim.world.state.holder[coast]].name}: ${note}.`);
    else this.toast(`Cannot blockade: ${reason}.`);
    this.dirty = true;
  }

  /** One order per region of the dragged group; the toast says how many set off. */
  private give(verb: 'move' | 'take', from: number[], to: number, arm: Arm = 'all') {
    const g = this.sim.world.geo;
    let sent = 0, reason = '', note = '';
    for (const r of from) {
      const res = this.sim.order({ owner: this.sim.player, origin: 'will', act: { verb, from: r, to, share: 1, arm } });
      if (res.ok) { sent++; note ||= res.note ?? ''; } else reason ||= res.reason;
    }
    const groups = from.length > 1 ? ` from ${sent} of ${from.length} places` : '';
    if (sent) this.toast(`${verb === 'take' ? 'Taking' : 'Moving to'} ${g.regions[to].name}${groups}${note ? `: ${note}` : ''}.`);
    else this.toast(`Cannot ${verb} ${g.regions[to].name}: ${reason}.`);
    this.seen = sight(this.sim.world, this.sim.player);
    this.dirty = true;
  }

  private showRing(px: number, py: number, items: { label: string; danger?: boolean; run: () => void }[]) {
    const ring = document.getElementById('ring')!;
    ring.innerHTML = '';
    for (const it of items) {
      const b = document.createElement('button');
      b.textContent = it.label;
      if (it.danger) b.className = 'danger';
      b.onclick = () => { this.hideRing(); it.run(); };
      ring.appendChild(b);
    }
    ring.style.display = 'flex';
    ring.style.left = `${Math.min(px, innerWidth - 360)}px`;
    ring.style.top = `${py + 12}px`;
    this.setSpeed(0);
  }

  private hideRing() {
    document.getElementById('ring')!.style.display = 'none';
  }

  private toast(text: string) {
    const box = document.getElementById('toasts')!;
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    box.appendChild(t);
    while (box.children.length > 4) box.firstChild!.remove();
    setTimeout(() => t.remove(), 7000);
  }

  // ------------------------------------------------------------ clock

  private frame = (now: number) => {
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    if (this.speed > 0) {
      this.carry += dt * this.speed;
      let n = Math.floor(this.carry);
      if (n > 0) {
        this.carry -= n;
        n = Math.min(n, 5);
        for (const rep of this.sim.advance(n)) this.notice(rep);
        this.seen = sight(this.sim.world, this.sim.player);
        this.dirty = true;
        this.renderPanel();
      }
    }
    if (this.dirty) this.render();
    requestAnimationFrame(this.frame);
  };

  /** Notable events slow the clock to a day a second and are said once. Never a question. */
  private notice(rep: DayReport) {
    const g = this.sim.world.geo, p = this.sim.player, s = this.sim.world.state, O = g.owners.length;
    if (p >= 0) {
      for (let b = 0; b < O; b++) {
        const offer = s.offers[b * O + p] === 1;
        if (offer && !this.offersSeen.has(b)) {
          this.toast(`${g.owners[b].name} offers peace on current lines. Click any of its regions to answer.`);
          if (this.speed > 1) this.setSpeed(1);
        }
        if (offer) this.offersSeen.add(b); else this.offersSeen.delete(b);
      }
    }
    for (const c of rep.captures) {
      if (p < 0 || c.from === p || c.to === p || this.seen[c.region]) {
        this.toast(`${g.regions[c.region].name} taken by ${g.owners[c.to].name}${c.from >= 0 ? ` from ${g.owners[c.from].name}` : ''}.`);
        if (this.speed > 1) this.setSpeed(1);
      }
    }
  }

  private date(): string {
    const d = new Date(Date.UTC(2025, 0, 1 + this.sim.world.state.day));
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  // ------------------------------------------------------------ drawing

  private condition(r: number): number {
    const w = this.sim.world, rep = this.sim.report();
    const o = w.state.holder[r];
    if (o < 0) return 1;
    const g = w.geo;
    const people = w.state.amount[cell(r, KIND.people)];
    const foodDays = people > 0 ? w.state.amount[cell(r, KIND.food)] / people / g.foodTargetDays[o] : 1;
    const cap = w.state.amount[cell(r, KIND.capacity)];
    const out = cap > 0 ? rep.output[r] / cap : 1;
    return Math.min(1, foodDays, rep.energyMet[r], moodOf(w, r) / 0.6, out || 1);
  }

  private fill(r: number): string {
    const w = this.sim.world, g = w.geo;
    const reg = g.regions[r];
    if (reg.kind === 'sea') return SEA;
    const o = w.state.holder[r];
    const base = o >= 0 ? OWNER_COLOURS[g.owners[o].iso] ?? NEUTRAL : NEUTRAL;
    if (o >= 0 && o === this.sim.player) {
      const c = this.condition(r);
      if (c < 0.6) return '#d9775f';
      if (c < 0.85) return '#e3b25f';
    }
    return base;
  }

  private render() {
    this.dirty = false;
    const ctx = this.ctx, w = this.sim.world, g = w.geo, s = w.state;
    const dpr = devicePixelRatio;
    document.getElementById('date')!.textContent = this.date();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.k * dpr, 0, 0, this.k * dpr, this.tx * dpr, this.ty * dpr);
    const px = 1 / this.k;
    for (const r of g.regions) {
      if (r.kind === 'sea') continue;
      ctx.fillStyle = this.fill(r.id);
      ctx.fill(this.paths[r.id]);
    }
    // District lines, then national borders drawn heavier where holders differ.
    ctx.lineWidth = 0.6 * px;
    ctx.strokeStyle = 'rgba(31,42,51,0.12)';
    for (const r of g.regions) if (r.kind === 'land') ctx.stroke(this.paths[r.id]);
    ctx.lineWidth = 1.4 * px;
    ctx.strokeStyle = 'rgba(31,42,51,0.5)';
    for (const b of this.borders) {
      const l = g.links[b.link];
      if (s.holder[l.a] !== s.holder[l.b]) ctx.stroke(b.path);
    }

    const rep = this.sim.report();
    // Denied sea lanes: a red line along the lane's sea zones.
    ctx.lineWidth = 2 * px;
    for (const lane of g.lanes) {
      const open = rep.laneOpen[lane.id];
      if (open > 0.95 || lane.via.length === 0) continue;
      if (this.sim.player >= 0 && s.holder[lane.to] !== this.sim.player && !this.seen[lane.to]) continue;
      ctx.strokeStyle = `rgba(180,68,47,${0.15 + 0.5 * (1 - open)})`;
      ctx.beginPath();
      lane.via.forEach((z, i) => {
        const [x, y] = this.centre[z];
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.lineTo(...this.centre[lane.to]);
      ctx.stroke();
    }
    // Battles.
    for (const b of rep.battles) {
      if (!this.seen[b.region]) continue;
      const [x, y] = this.centre[b.region];
      ctx.strokeStyle = 'rgba(180,68,47,0.9)';
      ctx.lineWidth = 2.5 * px;
      ctx.beginPath();
      ctx.arc(x, y, 9 * px, 0, Math.PI * 2);
      ctx.stroke();
    }
    this.drawIntents(px);
    this.drawForces(px);
    // Selection.
    if (this.selected >= 0) {
      ctx.lineWidth = 2.2 * px;
      ctx.strokeStyle = '#1f2a33';
      ctx.stroke(this.paths[this.selected]);
    }
    if (this.drag?.from) {
      const { x: fx, y: fy } = this.drag.from;
      const [hx, hy] = this.toWorld(this.drag.x, this.drag.y);
      ctx.strokeStyle = '#1f2a33';
      ctx.setLineDash([6 * px, 4 * px]);
      ctx.lineWidth = 2 * px;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.setLineDash([]);
      if (this.hover >= 0) {
        ctx.lineWidth = 2 * px;
        ctx.stroke(this.paths[this.hover]);
      }
    }
    this.drawLabels(px);
  }

  /** Moving groups as arrows along their remaining path: solid for your orders, dashed for habits. */
  private drawIntents(px: number) {
    const ctx = this.ctx, p = this.sim.player;
    for (const it of this.sim.intents) {
      if (it.status === 'striking' && (it.owner === p || p < 0 || this.seen[it.path[1]])) {
        const [ax, ay] = this.centre[it.path[0]], [bx, by] = this.centre[it.path[1]];
        const mx = (ax + bx) / 2 - (by - ay) * 0.2, my = (ay + by) / 2 + (bx - ax) * 0.2;
        ctx.strokeStyle = 'rgba(180,68,47,0.75)';
        ctx.lineWidth = 1.4 * px;
        ctx.setLineDash([2 * px, 3 * px]);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.quadraticCurveTo(mx, my, bx, by);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(bx, by, 5 * px, 0, Math.PI * 2);
        ctx.moveTo(bx - 8 * px, by); ctx.lineTo(bx + 8 * px, by);
        ctx.moveTo(bx, by - 8 * px); ctx.lineTo(bx, by + 8 * px);
        ctx.stroke();
        continue;
      }
      if (it.status !== 'moving') continue;
      const own = it.owner === p || p < 0;
      if (!own && !this.seen[it.path[it.at]]) continue;
      const pts = it.path.slice(it.at).map((r) => this.centre[r]);
      if (pts.length < 2) continue;
      ctx.strokeStyle = own ? (it.origin === 'will' ? 'rgba(31,42,51,0.85)' : 'rgba(31,42,51,0.45)') : 'rgba(180,68,47,0.8)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = (it.origin === 'will' ? 2.2 : 1.4) * px;
      ctx.setLineDash(it.origin === 'will' ? [] : [5 * px, 4 * px]);
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
      ctx.setLineDash([]);
      const [ax, ay] = pts[pts.length - 2], [bx, by] = pts[pts.length - 1];
      const ang = Math.atan2(by - ay, bx - ax), head = 7 * px;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - head * Math.cos(ang - 0.45), by - head * Math.sin(ang - 0.45));
      ctx.lineTo(bx - head * Math.cos(ang + 0.45), by - head * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawForces(px: number) {
    const ctx = this.ctx, w = this.sim.world, g = w.geo, s = w.state, O = g.owners.length;
    const cellPx = 46;
    const byKey = new Map<string, Group>();
    for (const r of g.regions) {
      if (!this.seen[r.id]) continue;
      const [x, y] = this.centre[r.id];
      const sx = x * this.k + this.tx, sy = y * this.k + this.ty;
      if (sx < -cellPx || sy < -cellPx || sx > innerWidth + cellPx || sy > innerHeight + cellPx) continue;
      for (let o = 0; o < O; o++) {
        const base = forceCell(g, r.id, o, 0);
        for (const arm of ARMS) {
          const total = s.amount[base + ARM_FORCE[arm]];
          if (total < 1) continue;
          const key = `${Math.floor(sx / cellPx)},${Math.floor(sy / cellPx)},${o},${arm}`;
          const gr = byKey.get(key) ?? { owner: o, arm, regions: [], total: 0, x: 0, y: 0, sx: 0, sy: 0, radius: 0 };
          gr.regions.push(r.id);
          gr.x += x * total;
          gr.y += y * total;
          gr.total += total;
          byKey.set(key, gr);
        }
      }
    }
    this.groups = [...byKey.values()];
    ctx.font = `${11 * px}px "IBM Plex Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const slots = new Map<string, number>();
    for (const gr of this.groups) {
      gr.x /= gr.total;
      gr.y /= gr.total;
      const own = gr.owner === this.sim.player;
      const shown = own || this.sim.player < 0 ? gr.total : estimate(gr.total);
      const r = 5 + Math.log10(Math.max(10, shown)) * 1.8;
      // Badges of different owners in one cell sit side by side.
      const cellKey = `${Math.floor((gr.x * this.k + this.tx) / cellPx)},${Math.floor((gr.y * this.k + this.ty) / cellPx)}`;
      const slot = slots.get(cellKey) ?? 0;
      slots.set(cellKey, slot + 1);
      gr.x += slot * r * 2.2 * px;
      gr.sx = gr.x * this.k + this.tx;
      gr.sy = gr.y * this.k + this.ty;
      gr.radius = r;
      ctx.fillStyle = shade(OWNER_COLOURS[g.owners[gr.owner].iso] ?? NEUTRAL, 0.72);
      ctx.strokeStyle = own ? '#1f2a33' : 'rgba(31,42,51,0.6)';
      ctx.lineWidth = (own ? 1.6 : 1) * px;
      ctx.beginPath();
      // Armies are discs, fleets diamonds, air wings triangles.
      const d = r * 1.25 * px;
      if (gr.arm === 'army') ctx.arc(gr.x, gr.y, r * px, 0, Math.PI * 2);
      else if (gr.arm === 'fleet') {
        ctx.moveTo(gr.x, gr.y - d); ctx.lineTo(gr.x + d, gr.y); ctx.lineTo(gr.x, gr.y + d); ctx.lineTo(gr.x - d, gr.y); ctx.closePath();
      } else {
        ctx.moveTo(gr.x, gr.y - d); ctx.lineTo(gr.x + d * 0.95, gr.y + d * 0.7); ctx.lineTo(gr.x - d * 0.95, gr.y + d * 0.7); ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1f2a33';
      ctx.fillText(shown >= 1e6 ? `${(shown / 1e6).toFixed(1)}m` : `${Math.max(1, Math.round(shown / 1000))}k`, gr.x, gr.y + (r + 7) * px);
    }
  }

  private drawLabels(px: number) {
    if (this.k < 40) return;
    const ctx = this.ctx, g = this.sim.world.geo;
    ctx.font = `italic ${11.5 * px}px "IBM Plex Serif", Georgia, serif`;
    ctx.fillStyle = 'rgba(31,42,51,0.75)';
    ctx.textAlign = 'center';
    const minPeople = this.k > 120 ? 0 : this.k > 70 ? 2e6 : 6e6;
    for (const r of g.regions) {
      if (r.kind !== 'land' || r.people0 < minPeople) continue;
      const [x, y] = this.centre[r.id];
      ctx.fillText(r.name, x, y - 12 * px);
    }
  }

  // ------------------------------------------------------------ details on demand

  private select(r: number) {
    this.selected = r;
    this.whyFor = -1;
    this.renderPanel();
    this.dirty = true;
  }

  private renderPanel() {
    const panel = document.getElementById('panel')!;
    const r = this.selected;
    if (r < 0) { panel.style.display = 'none'; return; }
    const w = this.sim.world, g = w.geo, s = w.state, reg = g.regions[r], rep = this.sim.report();
    const holder = s.holder[r];
    const own = holder === this.sim.player || this.sim.player < 0;
    const seen = this.seen[r] > 0;
    const rows: { label: string; value: string; cell?: number; cls?: string }[] = [];
    const fmt = (x: number) => x >= 1e9 ? `${(x / 1e9).toFixed(1)}bn` : x >= 1e6 ? `${(x / 1e6).toFixed(1)}m` : x >= 1e3 ? `${Math.round(x / 1e3)}k` : `${Math.round(x)}`;
    const grade = (x: number) => (x >= 0.9 ? 'ok' : x >= 0.6 ? 'warn' : 'bad');
    if (reg.kind === 'land' && holder >= 0) {
      const people = s.amount[cell(r, KIND.people)];
      rows.push({ label: 'People', value: fmt(people), cell: cell(r, KIND.people) });
      if (own) {
        const mood = moodOf(w, r);
        rows.push({ label: 'Public mood', value: `${Math.round(mood * 100)}%`, cell: cell(r, KIND.mood), cls: grade(mood / 0.6) });
        const foodDays = people > 0 ? s.amount[cell(r, KIND.food)] / people : 0;
        rows.push({ label: 'Food in store', value: `${Math.round(foodDays)} days`, cell: cell(r, KIND.food), cls: grade(foodDays / g.foodTargetDays[holder]) });
        const eNeed = s.amount[cell(r, KIND.capacity)] * g.energyPerDollar[holder] + people * g.energyPerPerson[holder];
        const eDays = eNeed > 0 ? s.amount[cell(r, KIND.energy)] / eNeed : 0;
        rows.push({ label: 'Energy in store', value: `${Math.round(eDays)} days`, cell: cell(r, KIND.energy), cls: grade(eDays / g.energyTargetDays[holder]) });
        const cap = s.amount[cell(r, KIND.capacity)];
        const out = cap > 0 ? rep.output[r] / cap : 0;
        rows.push({ label: 'Output', value: `${Math.round(out * 100)}% of capacity`, cell: cell(r, KIND.capacity), cls: grade(out) });
        rows.push({ label: 'Output per year', value: `$${fmt(rep.output[r] * 365)}` });
      }
    }
    for (let o = 0; o < g.owners.length; o++) {
      const base = forceCell(g, r, o, 0);
      const t = s.amount[base], sh = s.amount[base + 1], pl = s.amount[base + 2];
      if (t + sh + pl <= 0) continue;
      const mine = o === this.sim.player || this.sim.player < 0;
      if (!mine && !seen) continue;
      const v = (x: number) => (mine ? fmt(x) : `about ${fmt(estimate(x))}`);
      rows.push({ label: `${g.owners[o].name} forces`, value: `${v(t)} troops, ${v(sh)} navy, ${v(pl)} air`, cell: base });
    }
    const holderName = holder >= 0 ? g.owners[holder].name : reg.kind === 'sea' ? 'Open sea' : '';
    const sub = reg.kind === 'sea' ? 'Sea zone' : `${reg.province} · ${holderName}`;
    let html = `<button class="close" aria-label="Close">×</button><h2>${reg.name}</h2><div class="sub">${sub}</div>`;
    for (const row of rows) {
      html += `<div class="row" data-cell="${row.cell ?? ''}"><span>${row.label}</span><span class="${row.cls ?? ''}">${row.value}</span></div>`;
      if (row.cell !== undefined && row.cell === this.whyFor) {
        const steps = why(w, this.sim.params, this.sim.causes, rep, this.sim.intents, row.cell);
        html += `<div class="why">${steps.map((st) => `<p>${st.text}</p>`).join('')}</div>`;
      }
    }
    if (!rows.length) html += `<div class="sub">${seen ? 'Nothing here.' : 'Your nation cannot see here.'}</div>`;
    if (this.sim.player >= 0 && holder === this.sim.player) html += this.nationControls();
    else if (this.sim.player >= 0 && holder >= 0) html += this.diplomacy(holder);
    panel.innerHTML = html;
    panel.style.display = 'block';
    panel.querySelector('.close')!.addEventListener('click', () => this.select(-1));
    for (const el of panel.querySelectorAll<HTMLElement>('.row[data-cell]')) {
      const c = el.dataset.cell;
      if (!c) continue;
      el.addEventListener('click', () => {
        this.whyFor = this.whyFor === Number(c) ? -1 : Number(c);
        this.renderPanel();
      });
    }
    panel.querySelector<HTMLButtonElement>('button[data-peace]')?.addEventListener('click', (e) => {
      const b = Number((e.currentTarget as HTMLButtonElement).dataset.peace);
      const res = this.sim.order({ owner: this.sim.player, origin: 'will', act: { verb: 'peace', with: b } });
      this.toast(res.ok ? `${capitalise(res.note)}.` : `Cannot make peace: ${res.reason}.`);
      this.renderPanel();
      this.dirty = true;
    });
    for (const el of panel.querySelectorAll<HTMLInputElement>('input[data-setting]')) {
      el.addEventListener('change', () => {
        const k = Number(el.dataset.setting);
        const v = Number(el.value) * (k === SETTING.militaryBudget ? this.baseMilitary() : 1);
        this.sim.order({ owner: this.sim.player, origin: 'will', act: { verb: 'change', setting: k, value: v } });
        this.toast(`Changed ${el.dataset.name}.`);
      });
    }
  }

  /** Where you stand with the nation holding this region, and peace on current lines while at war. */
  private diplomacy(b: number): string {
    const s = this.sim.world.state, g = this.sim.world.geo, p = this.sim.player, O = g.owners.length;
    const stance = s.stance[p * O + b];
    const name = g.owners[b].name;
    if (stance === STANCE.ally) return `<div class="sub" style="margin-top:10px">${name} is your ally.</div>`;
    if (stance !== STANCE.war) return `<div class="sub" style="margin-top:10px">You are at peace with ${name}.</div>`;
    const theyOffer = s.offers[b * O + p] === 1, weOffer = s.offers[p * O + b] === 1;
    const line = theyOffer ? `${name} offers peace on current lines.` : weOffer ? `You have offered ${name} peace on current lines.` : `You are at war with ${name}.`;
    const button = weOffer ? '' : `<button class="act" data-peace="${b}">${theyOffer ? 'Accept peace' : 'Offer peace on current lines'}</button>`;
    return `<div class="sub bad" style="margin-top:10px">${line}</div>${button}`;
  }

  private baseMilitary() {
    const o = this.sim.world.geo.owners[this.sim.player];
    return (o.facts.militaryUsd?.value ?? 0) / 365;
  }

  private nationControls(): string {
    const s = this.sim.world.state, p = this.sim.player;
    const tax = s.setting[p * SETTINGS + SETTING.taxRate];
    const mil = s.setting[p * SETTINGS + SETTING.militaryBudget] / (this.baseMilitary() || 1);
    return `<div class="sub" style="margin-top:10px">Your nation</div>
      <label>Tax rate ${(tax * 100).toFixed(0)}%<input type="range" min="0.05" max="0.5" step="0.01" value="${tax}" data-setting="${SETTING.taxRate}" data-name="the tax rate"></label>
      <label>Military budget ×${mil.toFixed(1)}<input type="range" min="0.5" max="4" step="0.1" value="${mil}" data-setting="${SETTING.militaryBudget}" data-name="the military budget"></label>`;
  }

  // ------------------------------------------------------------ verification hooks

  private api() {
    const g = this.sim.world.geo;
    const byName = (name: string) => g.regions.find((r) => r.name === name)?.id ?? -1;
    return {
      sim: this.sim,
      day: () => this.sim.world.state.day,
      regionId: byName,
      select: (name: string) => this.select(byName(name)),
      panelText: () => document.getElementById('panel')!.innerText,
      setSpeed: (d: number) => this.setSpeed(d),
      advance: (days: number) => { for (const rep of this.sim.advance(days)) this.notice(rep); this.seen = sight(this.sim.world, this.sim.player); this.dirty = true; this.renderPanel(); },
      order: (verb: 'move' | 'take', from: string, to: string, arm?: Arm) => this.give(verb, [byName(from)], byName(to), arm),
      badges: () => this.groups.map((gr) => ({ owner: g.owners[gr.owner].iso, arm: gr.arm, total: gr.total, regions: gr.regions.length, x: gr.sx, y: gr.sy })),
      screenPoint: (name: string) => {
        const [x, y] = this.centre[byName(name)];
        return [x * this.k + this.tx, y * this.k + this.ty];
      },
      zoomTo: (name: string, k: number) => {
        const [x, y] = this.centre[byName(name)];
        this.k = k;
        this.tx = innerWidth / 2 - x * k;
        this.ty = innerHeight / 2 - y * k;
        this.dirty = true;
      },
      world: (): World => this.sim.world,
      raw: this.raw,
    };
  }
}

type BadgeArm = 'army' | 'fleet' | 'air';
const ARMS: readonly BadgeArm[] = ['army', 'fleet', 'air'];
const ARM_FORCE: Record<BadgeArm, 0 | 1 | 2> = { army: FORCE.troops, fleet: FORCE.ships, air: FORCE.planes };

interface Group {
  owner: number;
  /** Troops march, ships sail and planes fly. They are drawn and dragged apart. */
  arm: BadgeArm;
  regions: number[];
  total: number;
  /** World position (force-weighted centre), then its screen position and radius in pixels. */
  x: number;
  y: number;
  sx: number;
  sy: number;
  radius: number;
}

/** A hex colour scaled toward black, so badges stand out on ground of the same nation. */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.round(v * k).toString(16).padStart(2, '0');
  return `#${c(n >> 16)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

const capitalise = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function lineStrings(geom: { type: string; coordinates: unknown }): number[][][] {
  if (geom.type === 'LineString') return [geom.coordinates as number[][]];
  if (geom.type === 'MultiLineString') return geom.coordinates as number[][][];
  if (geom.type === 'GeometryCollection') return ((geom as unknown as { geometries: { type: string; coordinates: unknown }[] }).geometries).flatMap(lineStrings);
  return [];
}

boot();
