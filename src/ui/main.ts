// The map is the screen. It reads the world through the player's nation's sight, shows details and
// why-chains on demand, and turns drags into orders. It never reaches inside the engine's step.

import worldUrl from '../../data-build/out/world.json?url';
import geometryUrl from '../../data-build/out/geometry.json?url';
import { createSim, type Sim } from '../engine/sim';
import type { RawWorld } from '../engine/snapshot';
import { FORCE, SETTING, STANCE, forceCell, type World } from '../engine/world';
import { SIGHT, sight } from '../engine/knowledge';
import type { DayReport } from '../engine/report';
import type { Act, Arm, Issued } from '../engine/orders';
import { buildShapes, project, type Geometry, type Shapes } from './shapes';
import { ARMS, ARM_FORCE, drawBadges, groupForces, type Group } from './badges';
import { buildDots, drawDots, type Dots } from './dots';
import { SEA, drawIntents, drawLabels, drawWar, regionFill } from './paint';
import { baseMilitary, dateOf, panelHtml } from './panel';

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
  private readonly shapes: Shapes;
  private readonly dots: Dots;
  private k = 1;
  /** The scale that frames the whole map, the yardstick for zoom. */
  private fitK = 1;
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
  private offersSeen = new Uint8Array(0);
  /** The player's stance toward each nation, and whether each trades with the player, as last told. */
  private stanceSeen = new Int8Array(0);
  private cutSeen = new Uint8Array(0);

  constructor(private readonly sim: Sim, geometry: Geometry, private readonly raw: RawWorld) {
    this.shapes = buildShapes(sim.world.geo, geometry);
    this.dots = buildDots(sim.world, this.shapes);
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
    this.k = this.fitK = Math.min(w / (x1 - x0), h / (y1 - y0));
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
      for (const r of g.regions) if (r.kind === pass && ctx.isPointInPath(this.shapes.paths[r.id], x, y)) return r.id;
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
      if (e.key === 'Escape') { this.select(-1); this.hideRing(); document.getElementById('help')!.hidden = true; }
    });
    const who = document.getElementById('who') as HTMLSelectElement;
    const g = this.sim.world.geo;
    who.innerHTML = `<option value="-1">Watch the world</option>` +
      g.owners.filter((o) => o.depth === 'deep').map((o) => `<option value="${o.id}">Play ${o.name}</option>`).join('');
    who.value = String(this.sim.player);
    who.addEventListener('change', () => {
      this.sim.player = Number(who.value);
      this.seen = sight(this.sim.world, this.sim.player);
      this.syncRelations();
      this.dirty = true;
      this.renderPanel();
    });
    const help = document.getElementById('help')!;
    const closeHelp = () => { help.hidden = true; };
    help.querySelector('.close')!.addEventListener('click', closeHelp);
    document.getElementById('help-go')!.addEventListener('click', closeHelp);
    this.syncRelations();
    this.setSpeed(0);
  }

  /**
   * An order of the player's own. Its own toast names the war it starts; allies of the target who
   * join that war get one more.
   */
  private will(act: Act): Issued {
    const res = this.sim.order({ owner: this.sim.player, origin: 'will', act });
    const s = this.sim.world.state, g = this.sim.world.geo, p = this.sim.player, O = g.owners.length;
    const target = 'to' in act ? s.holder[act.to] : 'coast' in act ? s.holder[act.coast] : -1;
    for (let b = 0; b < O; b++) {
      if (b !== target && this.stanceSeen[b] !== STANCE.war && s.stance[p * O + b] === STANCE.war) this.toast(`${g.owners[b].name} is at war with you too.`);
    }
    this.syncRelations();
    return res;
  }

  private syncRelations() {
    const s = this.sim.world.state, p = this.sim.player, O = this.sim.world.geo.owners.length;
    this.stanceSeen = p < 0 ? new Int8Array(0) : s.stance.slice(p * O, p * O + O);
    this.cutSeen = p < 0 ? new Uint8Array(0) : Uint8Array.from({ length: O }, (_, b) => s.embargo[b * O + p]);
    this.offersSeen = p < 0 ? new Uint8Array(0) : Uint8Array.from({ length: O }, (_, b) => s.offers[b * O + p]);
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
    // The nearest badge whose shape the pointer is on: a tucked air wing overlaps its army's disc.
    let hit: Group | null = null, best = Infinity;
    for (const gr of this.groups) {
      const d = Math.hypot(px - gr.sx, py - gr.sy);
      if (gr.owner === p && d <= gr.radius + 4 && d / gr.radius < best) { best = d / gr.radius; hit = gr; }
    }
    if (hit) return hit;
    const r = this.regionAt(px, py);
    if (r < 0) return null;
    const g = this.sim.world.geo, a = this.sim.world.state.amount;
    const arm = ARMS.find((k) => a[forceCell(g, r, p, ARM_FORCE[k])] > 0);
    if (!arm) return null;
    const [x, y] = this.shapes.centre[r];
    return { owner: p, arm, regions: [r], total: a[forceCell(g, r, p, ARM_FORCE[arm])], sight: SIGHT.own, x, y, sx: px, sy: py, radius: 0, tucked: false };
  }

  /**
   * The obvious verb for a drag of your forces: move onto your own or allied ground or the sea.
   * An army onto enemy ground takes it, a fleet onto an enemy coast blockades it, and an air wing
   * onto anything hostile strikes it. Doing any of these to a nation at peace starts a war, so it
   * asks through the verb ring, which also offers to give the forces to that nation instead. Onto
   * an ally's ground the ring asks whether to station the forces there or give them away.
   */
  private dragOrder(group: Group, to: number, px: number, py: number) {
    const w = this.sim.world, g = w.geo, p = this.sim.player, O = g.owners.length;
    const from = group.regions.filter((r) => r !== to);
    const holder = w.state.holder[to];
    const stance = holder >= 0 ? w.state.stance[p * O + holder] : STANCE.peace;
    const foreign = holder >= 0 && holder !== p && stance !== STANCE.ally;
    const hostileAtSea = holder < 0 && group.arm === 'air' && this.enemiesAt(to);
    if (holder >= 0 && holder !== p && stance === STANCE.ally) {
      return this.showRing(px, py, [
        { label: `Move to ${g.regions[to].name}`, run: () => this.send('move', from, to, group.arm) },
        { label: `Give these forces to ${g.owners[holder].name}`, run: () => this.send('give', from, to, group.arm) },
        { label: 'Cancel', run: () => undefined },
      ]);
    }
    if (!foreign && !hostileAtSea) return this.send('move', from, to, group.arm);
    const act = group.arm === 'fleet' ? () => this.blockade(from, to)
      : group.arm === 'air' ? () => this.strike(from, to)
        : () => this.send('take', from, to, 'army');
    if (hostileAtSea || stance === STANCE.war) return act();
    const label = group.arm === 'fleet' ? `Blockade ${g.owners[holder].name}'s coast`
      : group.arm === 'air' ? `Strike ${g.regions[to].name}` : `Take ${g.regions[to].name}`;
    this.showRing(px, py, [
      { label: `${label} (war with ${g.owners[holder].name})`, danger: true, run: act },
      { label: `Give these forces to ${g.owners[holder].name}`, run: () => this.send('give', from, to, group.arm) },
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
      const res = this.will({ verb: 'strike', from: r, to });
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
      const res = this.will({ verb: 'blockade', from: r, coast });
      if (res.ok) { sent++; note ||= res.note; } else reason ||= res.reason;
    }
    if (sent) this.toast(`Fleet sailing to blockade ${g.owners[this.sim.world.state.holder[coast]].name}: ${note}.`);
    else this.toast(`Cannot blockade: ${reason}.`);
    this.dirty = true;
  }

  /** One order per region of the dragged group; the toast says how many set off. */
  private send(verb: 'move' | 'take' | 'give', from: number[], to: number, arm: Arm = 'all') {
    const g = this.sim.world.geo;
    let sent = 0, reason = '', note = '';
    for (const r of from) {
      const res = this.will({ verb, from: r, to, share: 1, arm });
      if (res.ok) { sent++; note ||= res.note ?? ''; } else reason ||= res.reason;
    }
    const left = sent < from.length ? ` ${from.length - sent} of ${from.length} places could not go: ${reason}.` : '';
    const doing = { move: 'Moving to', take: 'Taking', give: 'Sending a gift to' }[verb];
    if (sent) this.toast(`${doing} ${g.regions[to].name}${note ? `: ${note}` : ''}.${left}`);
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
        if (offer && !this.offersSeen[b]) {
          this.toast(`${g.owners[b].name} offers peace on current lines. Click any of its regions to answer.`);
          if (this.speed > 1) this.setSpeed(1);
        }
        const name = g.owners[b].name, stance = s.stance[p * O + b], cut = s.embargo[b * O + p];
        if (b !== p && stance !== this.stanceSeen[b]) {
          if (stance === STANCE.war) this.toast(`${name} is at war with you.`);
          else if (this.stanceSeen[b] === STANCE.war) this.toast(`Peace with ${name}.`);
          if (this.speed > 1) this.setSpeed(1);
        }
        if (b !== p && cut !== this.cutSeen[b]) {
          this.toast(cut ? `${name} stopped trading with you.` : `${name} trades with you again.`);
        }
      }
      this.syncRelations();
    }
    for (const it of rep.ended) {
      if (it.owner !== p || it.origin !== 'will') continue;
      const place = g.regions[it.to].name;
      const ashore = g.regions[it.to].kind === 'land';
      if (it.status === 'arrived' && it.verb !== 'take' && ashore) this.toast(it.verb === 'give' ? `The gift reached ${place}.` : `Forces arrived at ${place}.`);
      if (it.status === 'impossible') {
        this.toast(`The order to ${it.verb} ${place} ended: ${it.reason}.`);
        if (this.speed > 1) this.setSpeed(1);
      }
    }
    for (const ev of rep.politics) {
      const mine = ev.owner === p, name = g.owners[ev.owner].name;
      const atWar = s.stance.subarray(ev.owner * O, ev.owner * O + O).includes(STANCE.war);
      const after = atWar ? ` The new government offers peace to ${mine ? 'every enemy' : 'its enemies'}.` : '';
      const text = {
        held: mine ? 'Your government won the election.' : `${name} held its election; the government stays.`,
        lost: `${mine ? 'Your' : `${name}'s`} government lost the election.${after}`,
        postponed: `${mine ? 'Your' : `${name}'s`} election is put off while enemies hold ${mine ? 'your' : 'its'} land.`,
        toppled: `${mine ? 'Your' : `${name}'s`} government fell: ${mine ? 'your' : 'its'} people turned against it.${after}`,
        capital: `${mine ? 'Your' : `${name}'s`} capital has fallen. The nation is shaken.`,
      }[ev.kind];
      this.toast(text);
      const enemy = p >= 0 && s.stance[p * O + ev.owner] === STANCE.war;
      if ((mine || (enemy && ev.kind !== 'held' && ev.kind !== 'postponed')) && this.speed > 1) this.setSpeed(1);
    }
    for (const c of rep.captures) {
      if (p < 0 || c.from === p || c.to === p || this.seen[c.region]) {
        this.toast(`${g.regions[c.region].name} taken by ${g.owners[c.to].name}${c.from >= 0 ? ` from ${g.owners[c.from].name}` : ''}.`);
        if ((p < 0 || c.from === p || c.to === p) && this.speed > 1) this.setSpeed(1);
      }
    }
  }


  // ------------------------------------------------------------ drawing

  private render() {
    this.dirty = false;
    const ctx = this.ctx, w = this.sim.world, g = w.geo, s = w.state;
    const dpr = devicePixelRatio;
    document.getElementById('date')!.textContent = dateOf(this.sim.world.state.day);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.k * dpr, 0, 0, this.k * dpr, this.tx * dpr, this.ty * dpr);
    const px = 1 / this.k;
    const rep = this.sim.report();
    for (const r of g.regions) {
      if (r.kind === 'sea') continue;
      ctx.fillStyle = regionFill(w, rep, this.sim.player, r.id);
      ctx.fill(this.shapes.paths[r.id]);
    }
    // District lines, then national borders drawn heavier where holders differ.
    ctx.lineWidth = 0.6 * px;
    ctx.strokeStyle = 'rgba(31,42,51,0.12)';
    for (const r of g.regions) if (r.kind === 'land') ctx.stroke(this.shapes.paths[r.id]);
    ctx.lineWidth = 1.4 * px;
    ctx.strokeStyle = 'rgba(31,42,51,0.5)';
    for (const b of this.shapes.borders) {
      const l = g.links[b.link];
      if (s.holder[l.a] !== s.holder[l.b]) ctx.stroke(b.path);
    }

    // About one dot per few screen pixels of land: a quarter of a million people each at the starting view.
    drawDots(ctx, w, this.dots, 2 * px, 250_000 * (this.fitK / this.k) ** 2);
    drawWar(ctx, this.sim, rep, this.seen, this.shapes.centre, px);
    drawIntents(ctx, this.sim, this.seen, this.shapes.centre, px);
    this.groups = groupForces(w, this.sim.player, this.seen, this.shapes.centre, { k: this.k, tx: this.tx, ty: this.ty });
    drawBadges(ctx, w, this.sim.player, this.groups, px);
    // Selection.
    if (this.selected >= 0) {
      ctx.lineWidth = 2.2 * px;
      ctx.strokeStyle = '#1f2a33';
      ctx.stroke(this.shapes.paths[this.selected]);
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
        ctx.stroke(this.shapes.paths[this.hover]);
      }
    }
    drawLabels(ctx, g, this.shapes.centre, this.k, px, this.groups);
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
    panel.innerHTML = panelHtml(this.sim, this.seen, r, this.whyFor);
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
      const res = this.will({ verb: 'peace', with: b });
      this.toast(res.ok ? `${capitalise(res.note)}.` : `Cannot make peace: ${res.reason}.`);
      this.renderPanel();
      this.dirty = true;
    });
    panel.querySelector<HTMLButtonElement>('button[data-trade]')?.addEventListener('click', (e) => {
      const el = e.currentTarget as HTMLButtonElement, b = Number(el.dataset.trade), open = el.dataset.open === '1';
      const res = this.will({ verb: 'trade', with: b, open });
      const name = this.sim.world.geo.owners[b].name;
      this.toast(res.ok ? `${open ? 'Trading again with' : 'Stopped trading with'} ${name}: ${res.note}.` : `Cannot change trade with ${name}: ${res.reason}.`);
      this.renderPanel();
      this.dirty = true;
    });
    for (const el of panel.querySelectorAll<HTMLInputElement>('input[data-setting]')) {
      el.addEventListener('change', () => {
        const k = Number(el.dataset.setting);
        const v = Number(el.value) * (k === SETTING.militaryBudget ? baseMilitary(this.sim, this.sim.player) : 1);
        this.will({ verb: 'change', setting: k, value: v });
        this.toast(`Changed ${el.dataset.name}.`);
      });
    }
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
      order: (verb: 'move' | 'take' | 'give', from: string, to: string, arm?: Arm) => this.send(verb, [byName(from)], byName(to), arm),
      badges: () => this.groups.map((gr) => ({ owner: g.owners[gr.owner].iso, arm: gr.arm, total: gr.total, regions: gr.regions.map((r) => g.regions[r].name), x: gr.sx, y: gr.sy })),
      screenPoint: (name: string) => {
        const [x, y] = this.shapes.centre[byName(name)];
        return [x * this.k + this.tx, y * this.k + this.ty];
      },
      zoomTo: (name: string, k: number) => {
        const [x, y] = this.shapes.centre[byName(name)];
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

const capitalise = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

boot();
