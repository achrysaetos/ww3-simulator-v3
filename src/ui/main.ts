// The map is the screen. It reads the world through the player's nation's sight, shows details and
// why-chains on demand, and turns drags into orders. It never reaches inside the engine's step.

import worldUrl from '../../data-build/out/world.json?url';
import geometryUrl from '../../data-build/out/geometry.json?url';
import sitesUrl from '../../data-build/out/sites.json?url';
import popgridUrl from '../../data-build/out/popgrid.json?url';
import reliefUrl from '../../data-build/out/relief.jpg?url';
import goodsUrl from '../../data-build/out/goods.json?url';
import orbatUrl from '../../data-build/out/orbat.json?url';
import { createSim, type Opened, type Sim } from '../engine/sim';
import { allSites, type RawWorld } from '../engine/snapshot';
import type { RawGoods } from '../engine/goods';
import type { RawOrbat } from '../engine/formations';
import { BUILD, BUILDS, EQUIP_KINDS, FORCE, FORM, KIND, SETTING, SETTINGS, STANCE, formCell, gdp0, type BuildKind, type EquipKind, type SiteBuildKind, type World } from '../engine/world';
import { national } from '../engine/beliefs';
import { FADE_DAYS, LOOK, STRIKE_SEEN_DAYS, lastLook, sight, siteSeen, workSeen } from '../engine/knowledge';
import { DONE, progress } from '../engine/sites';
import { aBuild, buildTerms, buildWord } from '../engine/build';
import type { DayReport } from '../engine/report';
import { buildRefusal, plan, type Act, type Arm, type Bound, type FormRef, type Issued } from '../engine/orders';
import { buildShapes, project, type Geometry, type Shapes } from './shapes';
import { commandsFor, type Commands } from './commands';
import { ARM_KINDS, START_READINESS, TALLY, forceTotal, forcesAt, formationName, formationsAt, garrisonOf, peopleOf, pickForms, tallyOf, type TallyKind } from '../engine/formations';
import { aimOf, aimRefusal } from '../engine/aims';
import { liveBattles, reservesFor } from '../engine/battles';
import { wayOut } from '../engine/laws/contest';
import { fillStore } from '../engine/laws/supply';
import { ARMS, ARM_FORCE, THEATRE_K, TOKEN_H, TOKEN_W, anchorsFor, drawBadges, echelonOf, groupForces, postureMark, postureOfGroup, type Anchors, type BadgeArm, type Group } from './badges';
import { POSTURES, POSTURE_SAYS, homePort } from '../engine/postures';
import { buildDots, drawDots, type Dots } from './dots';
import { COAST, INK, NEUTRAL, OWNER_COLOURS, OWNER_INK, SEA, fmt, pillBox, pointAt, buildRail, buildShipping, drawLabels, drawOrders, namedGroups, AIM_NAMES_KM, LABEL_BUDGET, drawPlaces, drawRail, drawShipping, drawWar, regionFill, type Rail, type Shipping } from './paint';
import { ARM_WORD, aimHtml, baseMilitary, battlesHtml, beatText, deliveredText, flagSvg, chip, dateOf, lanesAt, panelHtml, placeHtml, seasonOf, settingLabel, unitHtml, worksAdd, type UnitPick } from './panel';
import { atWarWords, sayWord } from './said';
import { BANS, BOYCOTT, STATECRAFT, banAt } from '../engine/statecraft';
import { GOOD_DEFS } from '../engine/goods';
import { INFRA_R, buildPlaces, builtPlace, byShowing, placesShown, type Place } from './places';
import { BUILD_STYLE, PLACE_STYLE, drawGlyph, type Glyph } from './icons';
import { loadPopGrid, loadSites, type PopGrid, type RawSites } from './sites';
import { Flashes, Trips, motionRate, type Convoy } from './motion';
import { Fronts } from './fronts';
import { Flows } from './flows';
import { drawWeather } from './weather';
import { drawRaidMarks, drawRaids, gatherRaids, markBox, markRaids, type Raid, type RaidMark } from './raids';
import { downloadSave, pickSave, readAutosave, writeAutosave } from './saves';

/** Kilometres per world unit: the projection keeps a degree of latitude as one unit. */
const KM_PER_UNIT = 111;
/** Milliseconds of each frame the clock may spend running days; at least one day runs when one is due. */
const SIM_BUDGET_MS = 8;
/** The right edge of the map: the margin column covers the rest on a wide screen. */
const mapRight = () => (innerWidth > 640 ? innerWidth - 360 : innerWidth);

/** A choice in the verb ring. */
interface RingItem { readonly label: string; readonly danger?: boolean; readonly run: () => void }

/** What letting a dragged group go would do: the tag beside the pointer, whether it starts a war, and the act. */
interface Drop { readonly tag: string; readonly war: boolean; readonly drop: (px: number, py: number) => void }

async function boot() {
  const [world, goods, orbat, geo, listed, pop] = await Promise.all([
    fetch(worldUrl).then((r) => r.json() as Promise<Omit<RawWorld, 'goods' | 'orbat'>>),
    fetch(goodsUrl).then((r) => r.json() as Promise<RawGoods>),
    fetch(orbatUrl).then((r) => r.json() as Promise<RawOrbat>),
    fetch(geometryUrl).then((r) => r.json() as Promise<Geometry>),
    loadSites(sitesUrl),
    loadPopGrid(popgridUrl),
  ]);
  const raw: RawWorld = { ...world, goods, orbat };
  const params = new URLSearchParams(location.search);
  const playAs = params.get('play') ?? 'CHN';
  const sim = createSim(raw, listed, { seed: Number(params.get('seed') ?? 1) });
  // The map draws every site the engine knows, LNG terminals from goods.json among them.
  const sites = allSites(listed, goods);
  sim.player = sim.world.geo.owners.findIndex((o) => o.iso === playAs);
  const saved = readAutosave();
  new Game(sim, geo, raw, sites, pop, saved === null ? null : sim.open(saved));
}

/** Months since the start of year 0, so that a change of month is a change of this number. */
function monthOf(day: number): number {
  const d = new Date(Date.UTC(2025, 0, 1 + day));
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

/** A group with no formations named: orders made of it send a share of each place's forces. */
/** The relief image's corners, longitude and latitude: the ETOPO1 grid's edges over the snapshot's box. */
const RELIEF_NW: [number, number] = [71.9833, 55.0167], RELIEF_SE: [number, number] = [150.0167, 3.9833];
/** The farthest out the map zooms: the mapped world, the relief's extent, still fills the screen. */
const minZoom = () => {
  const [x0, y0] = project(...RELIEF_NW), [x1, y1] = project(...RELIEF_SE);
  return Math.max(innerWidth / (x1 - x0), innerHeight / (y1 - y0));
};
const NO_GROUP: Group = { owner: -1, arm: 'army', regions: [], total: 0, how: LOOK.own, age: 0, x: 0, y: 0, sx: 0, sy: 0, radius: 0, command: -1, forms: [], name: '', kit: 'tank', echelon: '', posture: null };

class Game {
  private readonly canvas = document.getElementById('map') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d')!;
  /** The slow layers (land, people, rail), redrawn only when the view or the world changes. */
  private readonly base = document.createElement('canvas');
  private readonly bctx = this.base.getContext('2d')!;
  /** The sea and the soft coastline, which change only with the view: stroking every coast was most of a frame zoomed out. */
  private readonly coast = document.createElement('canvas');
  private coastView = '';
  /** Seconds of motion: ships sail and columns march with the clock, a little faster as it runs faster, and stand still while it is paused. */
  private t = 0;
  /** Real seconds, for what answers the pointer (the drag line) whatever the clock does. */
  private real = 0;
  private trips!: Trips;
  private flashes!: Flashes;
  private fronts!: Fronts;
  private flows!: Flows;
  private frontsDrawn: ReturnType<Fronts['draw']> = { fronts: 0, contested: [], pushes: [] };
  /** Groups on the move as last drawn. */
  private convoys: Convoy[] = [];
  private flashesDrawn = 0;
  /** Lines drawn in the last frame: raid arcs, denied-lane stubs, a selected port's lane routes, order segments. */
  private linesDrawn = { raids: 0, lanes: 0, routes: 0, orders: 0 };
  private weatherDrawn = 0;
  /** Raid marks as last drawn. */
  private raidMarks: RaidMark[] = [];
  /** Every real place, in the order they show as you zoom in. */
  private readonly basePlaces: Place[];
  /** The real places and the sites being built or built since, in the same order. */
  private places: Place[];
  /** The built and building sites last added to the places, so they are rebuilt only when that changes. */
  private worksKey = '';
  /** A building chip dragged out of the panel: what it builds, the district it came from, and the pointer. */
  private buildDrag: { what: BuildKind | Craft; from: number; sx: number; sy: number; x: number; y: number; moved: boolean } | null = null;
  private buildHover = -1;
  /** Places as last drawn. */
  private shown: Place[] = [];
  private pickPlace: Place | null = null;
  private pickUnit: UnitPick | null = null;
  private aimShown = '';
  private battlesShown = '';
  /** Districts where the player's troops were short of supply yesterday, out of battle. */
  private short = new Set<number>();
  /** Beats already told, per battle id. */
  private beatsTold = new Map<number, number>();
  /** Hill shading and sea depth from ETOPO1, multiplied over the map (data-build/scripts/relief.py). */
  private readonly relief = new Image();
  private readonly anchors: Anchors;
  private readonly commands: Commands;
  private readonly shapes: Shapes;
  private readonly dots: Dots;
  private readonly rail: Rail;
  private readonly shipping: Shipping;
  private shipsDrawn: Uint16Array = new Uint16Array(0);
  private shipsWaiting = 0;
  /** Milliseconds of work in each recent frame, for measuring. */
  private work: number[] = [];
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
  /** A press on the map: a pan, or a drag of the player's forces sending `share` of them (keys 1 to 9 and 0 set it). */
  private drag: { from: Group | null; x: number; y: number; moved: boolean; pan: boolean; sx: number; sy: number; share: number } | null = null;
  /** The drag tag drawn last frame, and what it was drawn for. */
  private tag: { key: string; drop: Drop | null } = { key: '', drop: null };
  /** Where the drag tag was last drawn, in screen pixels. */
  private tagDrawn: ReturnType<typeof pillBox> | null = null;
  /** The orders of one drag share a key, so their ends are told once: intent id to the drag's first intent id. */
  private dragOf = new Map<number, number>();
  /** Which ends of each drag have been told, so four arrivals of one gift make one toast. */
  private told = new Set<string>();
  /** Force badges as last drawn: one per owner per screen cell, so a national view stays readable. */
  private groups: Group[] = [];
  private hover = -1;
  /** The pointer over the map, for the token under it to show its name; null once it leaves. */
  private pointer: [number, number] | null = null;
  /** The formations named in the last frame. */
  private named: Group[] = [];
  /** The enemy site under an air wing being dragged, which letting go strikes. */
  private hoverSite: Place | null = null;
  private seen: Uint8Array;
  private dirty = true;
  private offersSeen = new Uint8Array(0);
  /** The player's stance toward each nation, and whether each trades with the player, as last told. */
  private stanceSeen = new Int8Array(0);
  private cutSeen = new Uint8Array(0);
  /** Bans other nations hold on the player's, as last told (owner x BANS). */
  private bansSeen = new Uint8Array(0);
  /** The month of the last autosave check: a new month saves the game. */
  private month: number;
  /** Heavy equipment the player's arms works made since the month began, by kind. */
  private made = new Float64Array(EQUIP_KINDS);

  constructor(private readonly sim: Sim, geometry: Geometry, private readonly raw: RawWorld, private readonly sites: RawSites, pop: PopGrid, private readonly autosaved: Opened | null) {
    const g = sim.world.geo;
    this.relief.onload = () => { this.dirty = true; };
    this.relief.src = reliefUrl;
    this.shapes = buildShapes(g, geometry, [...project(...RELIEF_NW), ...project(...RELIEF_SE)]);
    this.places = this.basePlaces = buildPlaces(sites.sites, g);
    const bases = (kinds: Place['kind'][]) => this.places.filter((p) => kinds.includes(p.kind)).map((p) => ({ region: p.site.region, x: p.x, y: p.y }));
    this.commands = commandsFor(g);
    this.anchors = { air: anchorsFor(g, this.shapes.centre, bases(['airbase'])), fleet: anchorsFor(g, this.shapes.centre, bases(['navalbase', 'port'])) };
    const harbours = new Map<number, [number, number]>();
    for (const p of this.places) if (p.kind === 'port' && !harbours.has(p.site.region)) harbours.set(p.site.region, [p.x, p.y]);
    // A lane lands at the district's main port, or else at the point of its outline nearest the sea it comes from.
    this.shipping = buildShipping(g, this.shapes.centre, (r, [sx, sy]) => {
      const port = harbours.get(r);
      if (port) return port;
      const v = this.shapes.outline[r];
      let best: [number, number] = this.shapes.centre[r], bd = Infinity;
      for (let i = 0; i < v.length; i += 2) {
        const d = (v[i] - sx) ** 2 + (v[i + 1] - sy) ** 2;
        if (d < bd) { bd = d; best = [v[i], v[i + 1]]; }
      }
      return best;
    });
    this.rail = buildRail(sites.rails);
    this.resetMotion();
    this.month = monthOf(sim.world.state.day);
    this.dots = buildDots(sim.world, this.shapes, geometry, pop);
    this.seen = sight(sim.world, sim.tally, sim.player);
    this.fit();
    this.wire();
    (window as unknown as { game: unknown }).game = this.api();
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------ view

  private fit() {
    const w = innerWidth, h = innerHeight;
    this.canvas.width = this.base.width = w * devicePixelRatio;
    this.canvas.height = this.base.height = h * devicePixelRatio;
    // East Asia, about 100E to 146E and 18N to 48N, is the yardstick for zoom; the view opens on the strait.
    const [ex0, ey0] = project(100, 48), [ex1, ey1] = project(146, 18);
    this.fitK = Math.min(w / (ex1 - ex0), h / (ey1 - ey0));
    const [x0, y0] = project(116.4, 28.4), [x1, y1] = project(122.6, 21.8);
    this.k = Math.min(w / (x1 - x0), h / (y1 - y0));
    this.tx = (w - (x1 - x0) * this.k) / 2 - x0 * this.k;
    this.ty = (h - (y1 - y0) * this.k) / 2 - y0 * this.k;
    this.dirty = true;
  }

  /** The place whose mark is under the pointer, nearest first. */
  private placeAt(px: number, py: number, slack = 4): Place | null {
    let hit: Place | null = null, best = Infinity;
    for (const p of this.shown) {
      const d = Math.hypot(p.x * this.k + this.tx - px, p.y * this.k + this.ty - py);
      if (d <= p.radius + slack && d < best) { best = d; hit = p; }
    }
    return hit;
  }

  /** The formation token under the pointer, of any nation: inside its frame or within `slack` px of it, nearest centre first. */
  private groupAt(px: number, py: number, owner = -2, slack = 3): Group | null {
    let hit: Group | null = null, best = Infinity;
    for (const gr of this.groups) {
      if (owner !== -2 && gr.owner !== owner) continue;
      const dx = Math.abs(px - gr.sx), dy = Math.abs(py - gr.sy);
      if (dx > gr.radius + slack || dy > gr.radius * TOKEN_H / TOKEN_W + slack) continue;
      const d = Math.hypot(dx, dy) / gr.radius;
      if (d < best) { best = d; hit = gr; }
    }
    return hit;
  }

  /** The world box on screen, [x0, y0, x1, y1]. */
  private viewBox(): [number, number, number, number] {
    return [-this.tx / this.k, -this.ty / this.k, (innerWidth - this.tx) / this.k, (innerHeight - this.ty) / this.k];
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
    // The bar wraps to more lines on some fonts and widths; the panel starts below it.
    const bar = document.getElementById('bar')!;
    new ResizeObserver(() => document.documentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`)).observe(bar);
    const c = this.canvas;
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const f = Math.max(Math.exp(-e.deltaY * 0.0015), minZoom() / this.k);
      this.tx = e.clientX - (e.clientX - this.tx) * f;
      this.ty = e.clientY - (e.clientY - this.ty) * f;
      this.k *= f;
      this.bound();
      this.dirty = true;
    }, { passive: false });
    c.addEventListener('pointerdown', (e) => {
      const from = this.ownGroupAt(e.clientX, e.clientY);
      this.drag = { from, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, pan: !from, share: 1 };
      const mine = !!from;
      c.setPointerCapture(e.pointerId);
      c.classList.add(mine ? 'ordering' : 'dragging');
    });
    c.addEventListener('pointermove', (e) => {
      this.pointer = [e.clientX, e.clientY];
      if (!this.drag) return;
      const d = this.drag;
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) d.moved = true;
      if (d.pan) {
        this.tx += e.clientX - d.x;
        this.ty += e.clientY - d.y;
        this.bound();
        this.dirty = true;
      } else {
        this.hover = this.regionAt(e.clientX, e.clientY);
        this.hoverSite = d.from?.arm === 'air' ? this.strikableAt(e.clientX, e.clientY) : null;
      }
      d.x = e.clientX;
      d.y = e.clientY;
    });
    c.addEventListener('pointerleave', () => { this.pointer = null; });
    c.addEventListener('pointerup', (e) => {
      const d = this.drag;
      this.drag = null;
      c.classList.remove('ordering', 'dragging');
      if (!d) return;
      if (!d.moved) {
        this.pickAt(e.clientX, e.clientY);
      } else if (d.from) {
        const site = d.from.arm === 'air' ? this.strikableAt(e.clientX, e.clientY) : null;
        this.dropAt(d.from, this.regionAt(e.clientX, e.clientY), site, d.share)?.drop(e.clientX, e.clientY);
      }
      this.hover = -1;
      this.hoverSite = null;
      this.dirty = true;
    });
    const flag = document.getElementById('flag')!;
    flag.addEventListener('pointerdown', (e) => {
      if (this.sim.player < 0) return;
      e.preventDefault();
      this.buildDrag = { what: 'aim', from: -1, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
      document.body.classList.add('ordering');
    });
    for (const b of document.querySelectorAll<HTMLButtonElement>('#bar button[data-speed]')) {
      b.addEventListener('click', () => this.setSpeed(Number(b.dataset.speed)));
    }
    addEventListener('pointermove', (e) => {
      const d = this.buildDrag;
      if (!d) return;
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) d.moved = true;
      d.x = e.clientX;
      d.y = e.clientY;
      this.buildHover = document.elementFromPoint(d.x, d.y) === c ? this.regionAt(d.x, d.y) : -1;
    });
    addEventListener('pointerup', () => {
      const d = this.buildDrag;
      this.buildDrag = null;
      this.buildHover = -1;
      document.body.classList.remove('ordering');
      if (!d) return;
      const at = !d.moved ? d.from : document.elementFromPoint(d.x, d.y) === c ? this.regionAt(d.x, d.y) : -1;
      if (at >= 0) isCraft(d.what) ? (d.moved ? this.craftDrop(at, d.what).run() : undefined) : this.build(at, d.what);
    });
    addEventListener('keydown', (e) => {
      if (e.key === ' ') { e.preventDefault(); this.setSpeed(this.speed ? 0 : 7); }
      if (this.drag?.from && /^[0-9]$/.test(e.key)) this.drag.share = e.key === '0' ? 1 : Number(e.key) / 10;
      if (e.key === 'Escape') { this.select(-1); this.hideRing(); document.getElementById('help')!.hidden = true; }
    });
    const who = document.getElementById('who') as HTMLSelectElement;
    const g = this.sim.world.geo;
    who.innerHTML = `<option value="-1">Watch the world</option>` +
      g.owners.filter((o) => g.books[o.id]).map((o) => `<option value="${o.id}">Play ${o.name}</option>`).join('');
    who.value = String(this.sim.player);
    who.addEventListener('change', () => {
      this.sim.player = Number(who.value);
      this.seen = sight(this.sim.world, this.sim.tally, this.sim.player);
      this.syncRelations();
      this.dirty = true;
      this.renderPanel();
    });
    const help = document.getElementById('help')!;
    const closeHelp = () => { help.hidden = true; };
    help.querySelector('.close')!.addEventListener('click', closeHelp);
    document.getElementById('help-go')!.addEventListener('click', closeHelp);
    const saved = this.autosaved;
    if (saved?.ok) {
      const go = document.getElementById('help-continue')!;
      go.textContent = `Continue ${dateOf(saved.day)}`;
      go.hidden = false;
      go.addEventListener('click', () => { this.resume(saved); closeHelp(); });
    } else if (saved) {
      this.toast(`Your last game was not continued. ${saved.reason}`);
    }
    document.getElementById('save')!.addEventListener('click', () => {
      const day = new Date(Date.UTC(2025, 0, 1 + this.sim.world.state.day)).toISOString().slice(0, 10);
      downloadSave(this.sim.save(), `world-${day}.json`);
    });
    document.getElementById('open')!.addEventListener('click', async () => {
      const opened = this.sim.open(await pickSave());
      if (!opened.ok) return this.toast(opened.reason);
      this.resume(opened);
      this.toast(`Continued from ${dateOf(opened.day)}.`);
    });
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
      if (b !== target && this.stanceSeen[b] !== STANCE.war && s.stance[p * O + b] === STANCE.war) this.toast(`${g.owners[b].name} is at war with you too.`, 'war');
    }
    this.syncRelations();
    return res;
  }

  private syncRelations() {
    const s = this.sim.world.state, p = this.sim.player, O = this.sim.world.geo.owners.length;
    this.stanceSeen = p < 0 ? new Int8Array(0) : s.stance.slice(p * O, p * O + O);
    this.cutSeen = p < 0 ? new Uint8Array(0) : Uint8Array.from({ length: O }, (_, b) => s.embargo[b * O + p]);
    this.bansSeen = p < 0 ? new Uint8Array(0) : Uint8Array.from({ length: O * BANS }, (_, i) => s.ban[banAt(O, Math.floor(i / BANS), p, i % BANS)]);
    this.offersSeen = p < 0 ? new Uint8Array(0) : Uint8Array.from({ length: O }, (_, b) => s.offers[b * O + p]);
  }

  private setSpeed(days: number) {
    if (days === 0 && this.speed > 0) writeAutosave(this.sim.save());
    this.speed = days;
    const flag = document.getElementById('flag')!;
    flag.addEventListener('pointerdown', (e) => {
      if (this.sim.player < 0) return;
      e.preventDefault();
      this.buildDrag = { what: 'aim', from: -1, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
      document.body.classList.add('ordering');
    });
    for (const b of document.querySelectorAll<HTMLButtonElement>('#bar button[data-speed]')) {
      b.classList.toggle('on', Number(b.dataset.speed) === days);
    }
  }

  /** Continues a saved game: the world is replaced, so what the map remembered of the old one goes. */
  private resume(opened: Extract<Opened, { ok: true }>) {
    opened.resume();
    this.month = monthOf(this.sim.world.state.day);
    (document.getElementById('who') as HTMLSelectElement).value = String(this.sim.player);
    this.resetMotion();
    this.convoys = [];
    this.select(-1);
    this.hideRing();
    this.setSpeed(0);
    this.seen = sight(this.sim.world, this.sim.tally, this.sim.player);
    this.syncRelations();
    this.dirty = true;
  }

  private resetMotion() {
    const g = this.sim.world.geo;
    this.flashes = new Flashes();
    this.fronts = new Fronts(this.shapes);
    this.flows = new Flows(g, this.shipping);
    // A group sets off from, and arrives at, the point its badge sits on there.
    this.trips = new Trips(g, (r, arm) => this.anchors[arm]?.[r] ?? this.shapes.centre[r]);
  }

  /** Days have passed: the first day of a new month saves the game and tells what the arms works delivered. */
  private advanced() {
    const m = monthOf(this.sim.world.state.day);
    if (m !== this.month) {
      writeAutosave(this.sim.save());
      const p = this.sim.player, s = this.sim.world.state;
      const text = p >= 0 ? deliveredText(this.sim.world.geo.owners[p].iso, this.made, s.setting[p * SETTINGS + SETTING.militaryBudget] > baseMilitary(this.sim, p) * 1.01) : '';
      if (text) this.toast(text);
      this.made.fill(0);
    }
    this.month = m;
  }

  /** The player's badge under the pointer, or failing that the player's forces in the region under it. */
  private ownGroupAt(px: number, py: number): Group | null {
    const p = this.sim.player;
    if (p < 0) return null;
    const hit = this.groupAt(px, py, p);
    if (hit) return hit;
    // Pressing an air base, naval base or port picks up what is based there; elsewhere, the district's forces.
    const place = this.placeAt(px, py);
    const r = place ? place.site.region : this.regionAt(px, py);
    if (r < 0) return null;
    const g = this.sim.world.geo, t = this.sim.tally, O = g.owners.length;
    const prefer: BadgeArm[] = place?.kind === 'airbase' ? ['air'] : place && ['port', 'navalbase'].includes(place.kind) ? ['fleet'] : [];
    const arm = [...prefer, ...ARMS].find((k) => forcesAt(t, O, r, p, ARM_FORCE[k]) > 0);
    if (!arm) return null;
    const [x, y] = place ? [place.x, place.y] : this.shapes.centre[r];
    const forms = formationsAt(this.sim.world.state.forms, r, p, [ARM_FORCE[arm]]);
    return { owner: p, arm, regions: [r], total: forcesAt(t, O, r, p, ARM_FORCE[arm]), how: LOOK.own, age: 0, x, y, sx: px, sy: py, radius: 0, command: -1, forms, name: '', kit: 'tank', echelon: '', posture: null };
  }

  /** The player's token whose posture mark is under the pointer. */
  private postureAt(px: number, py: number): Group | null {
    const p = this.sim.player;
    for (const gr of this.groups) {
      if (gr.owner !== p || !gr.forms.length || gr.moving) continue;
      const m = postureMark(gr);
      if (Math.hypot(px - m.x, py - m.y) <= m.r + 2) return gr;
    }
    return null;
  }

  /** One click on a token's posture mark switches its formations to their arm's other posture. */
  private switchPosture(gr: Group) {
    const row = POSTURES[ARM_FORCE[gr.arm]], now = postureOfGroup(this.sim.world, gr), next = now === row[0] ? row[1] : row[0];
    const f = this.sim.world.state.forms;
    const res = this.will({ verb: 'posture', forms: gr.forms.map((i) => ({ slot: i, gen: f.gen[i] })), posture: next });
    const who = gr.name || 'They';
    this.toast(res.ok ? `${who} on ${next}: ${POSTURE_SAYS[next]}.` : `Cannot change posture: ${res.reason}.`, 'order');
    this.renderPanel();
  }

  /** A click picks, in order, a token's posture mark, a formation, a real place, or the district under the pointer. */
  private pickAt(px: number, py: number) {
    const marked = this.postureAt(px, py);
    if (marked) return this.switchPosture(marked);
    // A port, plant or base's mark is drawn over the tokens and wins; inside a token's frame the token
    // wins over a city beneath it; then whatever is near.
    const works = this.placeAt(px, py, 1);
    const onMark = works && (works.kind !== 'city' || !this.groupAt(px, py, -2, 0)) ? works : null;
    if (onMark) return this.selectPlace(onMark);
    const gr = this.groupAt(px, py);
    if (gr) {
      const command = gr.command < 0 ? undefined : { name: this.commands.name[gr.command], whole: this.k < THEATRE_K };
      return this.selectUnit({ owner: gr.owner, arm: gr.arm, regions: gr.regions, command, forms: gr.forms, name: gr.name, kit: gr.kit, echelon: gr.echelon });
    }
    const place = this.placeAt(px, py);
    if (place) return this.selectPlace(place);
    this.select(this.regionAt(px, py));
  }

  /** An engine site under the pointer that the player could strike: one held by a nation that is not the player's or an ally's. */
  private strikableAt(px: number, py: number): Place | null {
    const place = this.placeAt(px, py);
    if (!place || place.siteId < 0) return null;
    const s = this.sim.world.state, p = this.sim.player, O = this.sim.world.geo.owners.length;
    const holder = s.holder[place.site.region];
    return holder >= 0 && holder !== p && s.stance[p * O + holder] !== STANCE.ally ? place : null;
  }

  /**
   * What letting a dragged group go here would do: the tag beside the pointer, in the words the toast
   * will use, and the act itself, so the two never disagree. Onto your own ground or the sea the forces
   * move. An army onto enemy ground takes it, a fleet onto an enemy coast blockades it, and an air wing
   * onto anything hostile strikes it. Onto a nation at peace the verb ring asks first, because the act
   * starts a war; it leads with the gift when that nation is a friend of a friend, else with the war.
   * Onto an ally's ground the ring asks whether to station the forces there or give them away. An army
   * that must sail and has no ships where it stands is refused before it is ordered.
   */
  private dropAt(group: Group, to: number, site: Place | null, share: number): Drop | null {
    const w = this.sim.world, g = w.geo, s = w.state, p = this.sim.player, O = g.owners.length;
    const size = ` · ${share < 1 ? `${Math.round(share * 100)}%, ` : 'all '}${fmt(share * group.total)} ${ARM_WORD[group.arm]}`;
    const cancel: RingItem = { label: 'Cancel', run: () => undefined };
    const asks = (items: RingItem[]) => (px: number, py: number) => this.showRing(px, py, items);
    if (site) {
      const holder = s.holder[site.site.region], atWar = s.stance[p * O + holder] === STANCE.war;
      const strike = () => this.strikeSite(group, site, share);
      return {
        tag: `Strike ${site.site.name}${size}${atWar ? '' : ' · means war'}`, war: !atWar,
        drop: atWar ? strike : asks([{ label: `Strike ${site.site.name} (war with ${g.owners[holder].name})`, danger: true, run: strike }, cancel]),
      };
    }
    if (to < 0 || group.regions.every((r) => r === to)) return null;
    const from = group.regions.filter((r) => r !== to);
    const holder = s.holder[to], name = g.regions[to].name;
    const stance = holder >= 0 ? s.stance[p * O + holder] : STANCE.peace;
    const nation = g.owners[holder]?.name ?? '';
    const part = share < 1 ? `${Math.round(share * 100)}% of ` : '';
    const give: RingItem = { label: `Give ${part}these forces to ${nation}`, run: () => this.send('give', group, from, to, group.arm, share) };
    const foreign = holder >= 0 && holder !== p;
    const hostileAtSea = holder < 0 && group.arm === 'air' && this.enemiesAt(to);
    const ally = foreign && stance === STANCE.ally;
    // A fleet onto a foreign coast blockades and a wing onto hostile ground strikes: neither travels a plan.
    const lift = ally || (!foreign && !hostileAtSea) || group.arm === 'army' ? this.planFor(group, from, to, share) : null;
    const lifted = lift?.ok ? lift.text : '';
    if (ally) {
      return { tag: `Station at ${name} or give${size}${lifted}`, war: false, drop: asks([{ label: `Move to ${name}`, run: () => this.send('move', group, from, to, group.arm, share) }, give, cancel]) };
    }
    if (!foreign && !hostileAtSea) {
      if (lift && !lift.ok) return { tag: capitalise(lift.refusal), war: false, drop: () => this.toast(`Cannot move to ${name}: ${lift.refusal}.`, 'order') };
      return { tag: `Move to ${name}${size}${lifted}`, war: false, drop: () => this.send('move', group, from, to, group.arm, share) };
    }
    const act: RingItem = group.arm === 'fleet' ? { label: `Blockade ${nation}'s coast`, run: () => this.blockade(group, from, to, share) }
      : group.arm === 'air' ? { label: `Strike ${name}`, run: () => this.strike(group, from, to, share) }
        : { label: `Take ${name}`, run: () => this.send('take', group, from, to, 'army', share) };
    const friend = !hostileAtSea && stance !== STANCE.war && this.friendOf(holder);
    if (lift && !lift.ok) return { tag: capitalise(lift.refusal), war: false, drop: () => this.toast(`Cannot ${friend ? 'give' : 'take'} ${name}: ${lift.refusal}.`, 'order') };
    if (hostileAtSea || stance === STANCE.war) return { tag: `${act.label}${size}${lifted}`, war: false, drop: act.run };
    const war: RingItem = { label: `${act.label} (war with ${nation})`, danger: true, run: act.run };
    return friend
      ? { tag: `Give to ${nation}${size}${lifted}`, war: false, drop: asks([give, war, cancel]) }
      : { tag: `${act.label}${size}${lifted} · means war`, war: true, drop: asks([war, give, cancel]) };
  }

  /** A nation the player's nation is tied to through one ally or partner, or directly as a partner. */
  private friendOf(b: number): boolean {
    const g = this.sim.world.geo, s = this.sim.world.state, p = this.sim.player, O = g.owners.length;
    const tied = (x: number, y: number) => x !== y && (s.stance[x * O + y] === STANCE.ally || g.partners[x * O + y] === 1);
    if (tied(p, b)) return true;
    for (let x = 0; x < O; x++) if (tied(p, x) && tied(x, b)) return true;
    return false;
  }

  /**
   * The plan the drag would set going, in the tag's words: when the first and last waves arrive or come
   * ashore and where, what the ships land a day, and the screens left on the ground behind them. Every place the
   * group stands in has its own route; the tag gives the earliest and latest arrival. A refusal when none can go.
   */
  private planFor(group: Group, from: readonly number[], to: number, share: number): { ok: true; text: string } | { ok: false; refusal: string } {
    const w = this.sim.world, g = w.geo, P = this.sim.params, p = this.sim.player;
    let first = Infinity, last = -Infinity, beach = -1, berths = 0, perDay = 0, refusal = '', bound = '', stuck = 0;
    const screened: number[] = [];
    let screen = 0;
    for (const r of from) {
      const pl = plan(w, P, this.sim.intents, p, this.refsAt(group, r, group.arm, share), to);
      if ('refusal' in pl) { refusal ||= pl.refusal; stuck++; continue; }
      if (pl.arrival.last > last) bound = pl.arrival.bound;
      first = Math.min(first, pl.arrival.first);
      last = Math.max(last, pl.arrival.last);
      if (beach < 0) beach = pl.beach;
      berths += pl.berths;
      perDay += pl.liftPerDay;
      for (const x of pl.screens) { screened.push(x.region); screen += x.people; }
    }
    if (!Number.isFinite(first)) return { ok: false, refusal };
    const day = (d: number) => dateOf(d).replace(/ \d{4}$/, '');
    const when = first === last ? day(first) : `first ${day(first)}, last ${day(last)}`;
    const pace = { march: '', road: ', the roads set the pace', beach: ', the beach sets the pace', lift: ', the lift sets the pace', season: ', the seas set the pace' }[bound as Bound] ?? '';
    const where = beach < 0 ? ` · arrives ${when}${pace}` : beach === to ? ` · ashore ${when}${pace}` : ` · lands at ${g.regions[beach].name}, in ${g.regions[to].name} ${when}${pace}`;
    const short = berths > 0 ? ` · ${fmt(berths)} berths land ${fmt(perDay)} a day` : '';
    const left = stuck ? ` · ${stuck} of ${from.length} places cannot go` : '';
    const names = screened.map((r) => g.regions[r].name), list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    const screens = names.length ? ` · leaves ${names.length > 1 ? 'screens' : 'a screen'} in ${list} (${fmt(screen)})` : '';
    return { ok: true, text: `${where}${short}${screens}${left}` };
  }

  /**
   * The formations a drag sends from one place: the group's own there, or, with a part picked (keys 1
   * to 9) or none named, that share of the place's forces of the arm.
   */
  private refsAt(group: Group, r: number, arm: Arm, share: number): FormRef[] {
    const f = this.sim.world.state.forms, own = group.forms.filter((i) => f.region[i] === r);
    if (!own.length) return this.sim.pick(this.sim.player, r, arm, share);
    return share >= 1 ? own.map((i) => ({ slot: i, gen: f.gen[i] })) : pickForms(this.sim.world, this.sim.intents, this.sim.player, r, arm, share, own);
  }

  private strikeSite(group: Group, place: Place, share: number) {
    const { sent, reason, note } = this.orders(group.regions.map((r) => ({ verb: 'strike', forms: this.refsAt(group, r, 'air', share), to: place.site.region, site: place.siteId })));
    this.toast(sent ? `Air wings striking ${place.site.name} every day${note ? `: ${note}` : ''}.` : `Cannot strike ${place.site.name}: ${reason}.`, 'order');
    this.dirty = true;
  }

  /**
   * Issues one drag's orders, one per region of the dragged group, under one key so that their ends
   * are told once. Returns how many were taken, the first refusal and the first note.
   */
  private orders(acts: readonly Act[]): { sent: number; reason: string; note: string } {
    let sent = 0, reason = '', note = '', key = -1;
    for (const act of acts) {
      const before = this.sim.intents.length;
      const res = this.will(act);
      if (res.ok) { sent++; note ||= res.note; } else reason ||= res.reason;
      for (const it of this.sim.intents.slice(before)) {
        if (key < 0) key = it.id;
        this.dragOf.set(it.id, key);
      }
    }
    return { sent, reason, note };
  }

  private enemiesAt(r: number): boolean {
    const w = this.sim.world, g = w.geo, p = this.sim.player, O = g.owners.length;
    for (let b = 0; b < O; b++) {
      if (w.state.stance[p * O + b] !== STANCE.war) continue;
      if (forceTotal(this.sim.tally, O, r, b) > 0) return true;
    }
    return false;
  }

  private strike(group: Group, from: number[], to: number, share: number) {
    const name = this.sim.world.geo.regions[to].name;
    const { sent, reason, note } = this.orders(from.map((r) => ({ verb: 'strike', forms: this.refsAt(group, r, 'air', share), to })));
    this.toast(sent ? `Air wings striking ${name} every day${note ? `: ${note}` : ''}.` : `Cannot strike ${name}: ${reason}.`, 'order');
    this.dirty = true;
  }

  private blockade(group: Group, from: number[], coast: number, share: number) {
    const g = this.sim.world.geo;
    const { sent, reason, note } = this.orders([{ verb: 'blockade', forms: from.flatMap((r) => this.refsAt(group, r, 'fleet', share)), coast }]);
    this.toast(sent ? `Fleet sailing to blockade ${g.owners[this.sim.world.state.holder[coast]].name}: ${note}.` : `Cannot blockade: ${reason}.`, 'order');
    this.dirty = true;
  }

  /** One order per region of the dragged group, naming its formations there; the toast says how many set off. */
  private send(verb: 'move' | 'take' | 'give', group: Group, from: number[], to: number, arm: Arm = 'all', share = 1) {
    const g = this.sim.world.geo;
    const acts = from.map((r): Act => ({ verb, forms: this.refsAt(group, r, arm, share), to }));
    const { sent, reason, note } = this.orders(acts);
    const left = sent < from.length ? ` ${from.length - sent} of ${from.length} places could not go: ${reason}.` : '';
    const doing = { move: 'Moving to', take: 'Taking', give: 'Sending a gift to' }[verb];
    this.toast(sent ? `${doing} ${g.regions[to].name}${note ? `: ${note}` : ''}.${left}` : `Cannot ${verb} ${g.regions[to].name}: ${reason}.`, 'order');
    this.seen = sight(this.sim.world, this.sim.tally, this.sim.player);
    this.dirty = true;
  }

  /**
   * What letting a statecraft chip go over a region does: a gift to the nation holding it, or a ban
   * on one good (or a boycott) toggled. The tag says it before the drop, the toast after.
   */
  private craftDrop(at: number, what: Craft): { tag: string; ok: boolean; run: () => void } {
    const g = this.sim.world.geo, s = this.sim.world.state, p = this.sim.player, O = g.owners.length, b = s.holder[at];
    if (what === 'aim') {
      const verb = b === p ? 'protect' : 'take', place = g.regions[at].name;
      const refusal = aimRefusal(this.sim.world, p, verb, at);
      if (refusal) return { tag: `No aim here: ${refusal}`, ok: false, run: () => {} };
      return {
        tag: `Aim to ${verb} ${place}`, ok: true,
        run: () => { const res = this.will({ verb: 'aim', aim: verb, at }); if (!res.ok) this.toast(`Cannot aim at ${place}: ${res.reason}.`); this.dirty = true; },
      };
    }
    if (b < 0 || b === p) return { tag: 'Drop on another nation', ok: false, run: () => {} };
    const name = g.owners[b].name;
    if (what === 'aid') {
      const usd = STATECRAFT.giftShare.value * gdp0(g, p);
      return {
        tag: `Give ${name} $${fmt(usd)} from your treasury`, ok: true,
        run: () => { const res = this.will({ verb: 'aid', to: b, usd }); this.toast(res.ok ? `Gave ${name} $${fmt(usd)}: ${res.note}.` : `Cannot give ${name} money: ${res.reason}.`, 'order'); this.renderPanel(); },
      };
    }
    const k = Number(what.slice(4)), on = !s.ban[banAt(O, p, b, k)];
    const thing = k === BOYCOTT ? `${name}'s goods` : GOOD_DEFS[k].name.toLowerCase();
    const tag = k === BOYCOTT ? `${on ? 'Boycott' : 'Buy again'} ${thing}` : on ? `Stop selling ${name} ${thing}` : `Sell ${name} ${thing} again`;
    return {
      tag, ok: true,
      run: () => { const res = this.will({ verb: 'ban', with: b, good: k, on }); this.toast(res.ok ? `${tag}: ${res.note}.` : `Cannot change trade with ${name}: ${res.reason}.`, 'order'); this.renderPanel(); },
    };
  }

  private build(at: number, what: BuildKind) {
    const name = this.sim.world.geo.regions[at].name;
    const res = this.will({ verb: 'build', at, what });
    this.toast(res.ok ? `Building ${aBuild(what)} at ${name}: ${res.note}.` : `Cannot build ${aBuild(what)} at ${name}: ${res.reason}.`);
    this.renderPanel();
    this.dirty = true;
  }

  private showRing(px: number, py: number, items: readonly RingItem[]) {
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

  /**
   * The last four toasts show for 7 seconds. A crowd pushes out the oldest of the least weighty first:
   * the world's news ('event'), then what the player's own orders did ('order'), and last a nation
   * going to war or peace with the player or entering a war ('war'), so a day of battle reports never
   * hides who has just come in against you.
   */
  private toast(text: string, kind: 'event' | 'order' | 'war' = 'event') {
    const box = document.getElementById('toasts')!;
    const t = document.createElement('div');
    t.className = 'toast';
    t.dataset.kind = kind;
    t.textContent = text;
    box.appendChild(t);
    while (box.children.length > 4) (box.querySelector('[data-kind="event"]') ?? box.querySelector('[data-kind="order"]') ?? box.firstChild!).remove();
    setTimeout(() => t.remove(), 7000);
  }

  // ------------------------------------------------------------ clock

  private frame = (now: number) => {
    const t0 = performance.now();
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    this.t += dt * motionRate(this.speed);
    this.real += dt;
    if (this.speed > 0) {
      // Days run one at a time while they fit the frame's budget, so a slow day lowers the clock's
      // pace instead of the frame rate. Days left over wait for the next frame, a quarter second at most.
      const speed = this.speed;
      this.carry = Math.min(this.carry + dt * speed, Math.max(1, speed * 0.25));
      let ran = 0;
      while (this.carry >= 1 && this.speed === speed && (ran === 0 || performance.now() - t0 < SIM_BUDGET_MS)) {
        this.carry -= 1;
        ran++;
        for (const rep of this.sim.advance(1)) this.notice(rep);
      }
      if (this.speed !== speed) this.carry %= 1;
      if (ran > 0) {
        this.advanced();
        this.seen = sight(this.sim.world, this.sim.tally, this.sim.player);
        this.dirty = true;
        this.renderPanel();
      }
    }
    if (this.dirty) this.renderBase();
    this.fronts.update(this.sim, this.sim.report(), this.seen, dt);
    this.flows.update(this.sim, this.sim.report(), this.seen, this.shapes.centre);
    this.renderOverlay();
    if (this.work.push(performance.now() - t0) > 2000) this.work.shift();
    requestAnimationFrame(this.frame);
  };

  /** Notable events slow the clock to a day a second and are said once. Never a question. */
  private notice(rep: DayReport) {
    const g = this.sim.world.geo, p = this.sim.player, s = this.sim.world.state, O = g.owners.length;
    this.fronts.record(this.sim, rep, this.seen);
    this.flashes.record(rep, this.seen, p, (to, site) => (site >= 0 ? project(g.sites[site].lon, g.sites[site].lat) : this.shapes.centre[to]), this.t);
    if (p >= 0) {
      for (let e = 0; e < EQUIP_KINDS; e++) this.made[e] += rep.made[p * EQUIP_KINDS + e];
      for (let b = 0; b < O; b++) {
        const offer = s.offers[b * O + p] === 1;
        if (offer && !this.offersSeen[b]) {
          this.toast(`${g.owners[b].name} offers peace on current lines. Click any of its regions to answer.`);
          if (this.speed > 1) this.setSpeed(1);
        }
        const name = g.owners[b].name, stance = s.stance[p * O + b], cut = s.embargo[b * O + p];
        if (b !== p && stance !== this.stanceSeen[b]) {
          // A nation that entered a war already under way started neither side of it; its own words say so, with its reasons.
          const entered = !s.started[b * O + p] && !s.started[p * O + b];
          if (stance === STANCE.war && !entered) this.toast(atWarWords(g, b, p), 'war');
          else if (this.stanceSeen[b] === STANCE.war && stance !== STANCE.war) this.toast(`Peace with ${name}.`, 'war');
          if (this.speed > 1) this.setSpeed(1);
        }
        if (b !== p && cut !== this.cutSeen[b]) {
          this.toast(cut ? `${name} stopped trading with you.` : `${name} trades with you again.`);
        }
        for (let k = 0; b !== p && k < BANS; k++) {
          const now = s.ban[banAt(O, b, p, k)];
          if (now === this.bansSeen[b * BANS + k]) continue;
          const thing = k === BOYCOTT ? 'your goods' : GOOD_DEFS[k].name.toLowerCase();
          const feel = `${Math.round(s.favour[b * O + p] * 100)}% of its people view you favourably`;
          this.toast(now ? (k === BOYCOTT ? `${name} boycotts your goods; ${feel}.` : `${name} stops selling you ${thing}; ${feel}.`) : (k === BOYCOTT ? `${name} buys your goods again.` : `${name} sells you ${thing} again.`));
          if (this.speed > 1) this.setSpeed(1);
        }
      }
      this.syncRelations();
    }
    for (const word of rep.words) {
      const text = sayWord(this.sim.world, this.sim.tally, word, p);
      if (!text) continue;
      const toYou = word.toward === p || (word.kind === 'enter' && word.beside === p);
      this.toast(text, word.kind === 'enter' || toYou ? 'war' : 'event');
      if (toYou && this.speed > 1) this.setSpeed(1);
    }
    if (p >= 0) {
      // Troops cut off out of battle are told once, when the food and fuel stop getting through; a battle's own beat tells it there.
      const fighting = new Set(rep.battles.map((b) => b.region)), now = new Set<number>();
      for (let r = 0; r < g.regions.length; r++) if (forcesAt(this.sim.tally, O, r, p, TALLY.troops) >= 100 && rep.supplied[r * O + p] < 0.5 && !fighting.has(r)) now.add(r);
      const fresh = [...now].filter((r) => !this.short.has(r));
      if (fresh.length) {
        this.toast(`Your troops at ${fresh.slice(0, 3).map((r) => g.regions[r].name).join(', ')}${fresh.length > 3 ? ` and ${fresh.length - 3} more` : ''} are out of supply: their own stores are spent and food and fuel are not getting through.`);
        if (this.speed > 1) this.setSpeed(1);
      }
      this.short = now;
    }
    if (p >= 0) for (const b of liveBattles(s, O, p)) {
      const told = this.beatsTold.get(b.id);
      if (told === undefined && this.speed > 1) this.setSpeed(1);
      for (const beat of b.beats.slice(told ?? 0)) this.toast(beatText(this.sim, b, beat));
      this.beatsTold.set(b.id, b.beats.length);
    }
    for (const it of rep.ended) {
      if (it.owner !== p || it.origin !== 'will') continue;
      const place = g.regions[it.to].name;
      const ashore = g.regions[it.to].kind === 'land';
      const text = it.status === 'impossible' ? `The order to ${it.verb} ${place} ended: ${it.reason}.`
        : it.status === 'arrived' && it.verb !== 'take' && ashore ? (it.verb === 'give' ? `The gift reached ${place}.` : `Forces arrived at ${place}.`) : '';
      // One drag sends an order from each region of its badge: each way they end is told once, by the first to end so.
      const told = `${this.dragOf.get(it.id) ?? `i${it.id}`}|${it.status}`;
      this.dragOf.delete(it.id);
      if (!text || this.told.has(told)) continue;
      this.told.add(told);
      this.toast(text, 'order');
      if (it.status === 'impossible' && this.speed > 1) this.setSpeed(1);
    }
    for (const ev of rep.politics) {
      const mine = ev.owner === p, name = g.owners[ev.owner].name;
      const atWar = s.stance.subarray(ev.owner * O, ev.owner * O + O).includes(STANCE.war);
      const after = atWar ? ` The new government offers peace to ${mine ? 'every enemy' : 'its enemies'}.` : '';
      const backing = () => `${Math.round(national(g, s, ev.owner, KIND.backing) * 100)}%`;
      const text = {
        held: mine ? 'Your government won the election.' : `${name} held its election; the government stays.`,
        lost: `${mine ? 'Your' : `${name}'s`} government lost the election.${after}`,
        postponed: `${mine ? 'Your' : `${name}'s`} election is put off while enemies hold ${mine ? 'your' : 'its'} land.`,
        toppled: `${mine ? 'Your' : `${name}'s`} government fell: ${mine ? 'your' : 'its'} people turned against it.${after}`,
        coup: `${mine ? 'Your' : `${name}'s`} generals removed the government over a war ${mine ? 'your' : 'its'} people no longer back.${after}`,
        capital: `${mine ? 'Your' : `${name}'s`} capital has fallen. The nation is shaken.`,
        protests: `Protests and strikes spread in ${mine ? 'your nation' : name}: only ${backing()} back the government.`,
        calm: `Protests die down in ${mine ? 'your nation' : name}: ${backing()} back the government again.`,
      }[ev.kind];
      this.toast(text);
      const enemy = p >= 0 && s.stance[p * O + ev.owner] === STANCE.war;
      if ((mine || (enemy && ev.kind !== 'held' && ev.kind !== 'postponed' && ev.kind !== 'calm')) && this.speed > 1) this.setSpeed(1);
    }
    for (const ev of rep.builds) {
      if (ev.owner !== p) continue;
      const place = g.regions[ev.region].name;
      this.toast(ev.done ? `The ${ev.kind === 'arms' ? 'new arms works' : buildWord(ev.kind)} at ${place} ${ev.kind === 'arms' ? 'are' : 'is'} open: ${worksAdd(this.sim, ev.kind, 1)}.` : `Work on ${aBuild(ev.kind)} at ${place} stopped: the ground was lost.`, ev.done ? 'order' : 'event');
    }
    const names = (all: readonly string[]) => { const xs = [...new Set(all)]; return xs.length > 3 ? `${xs.slice(0, 3).join(', ')} and ${xs.length - 3} more` : xs.join(' and '); };
    for (const e of rep.surrenders) {
      if (p >= 0 && e.owner !== p && e.by !== p) continue;
      this.toast(`${e.owner === p ? 'Your' : `${g.owners[e.owner].name}'s`} ${names(e.names)} surrendered at ${g.regions[e.region].name}: ${fmt(e.prisoners)} taken prisoner by ${e.by === p ? 'your forces' : g.owners[e.by].name}, their kit abandoned.`);
      if (this.speed > 1) this.setSpeed(1);
    }
    for (const e of rep.evacuations) {
      if (p >= 0 && e.owner !== p) continue;
      this.toast(`Beaten at ${g.regions[e.region].name}, ${fmt(e.people)} ${e.owner === p ? 'of your troops' : `${g.owners[e.owner].name} troops`} went aboard ${formationName(g, s.forms, e.fleet)} to sail home.`);
    }
    for (const c of rep.captures) {
      if (p < 0 || c.from === p || c.to === p || this.seen[c.region]) {
        this.toast(`${g.regions[c.region].name} taken by ${g.owners[c.to].name}${c.from >= 0 ? ` from ${g.owners[c.from].name}` : ''}.`);
        if ((p < 0 || c.from === p || c.to === p) && this.speed > 1) this.setSpeed(1);
      }
    }
  }


  // ------------------------------------------------------------ drawing

  private renderBase() {
    this.dirty = false;
    const ctx = this.bctx, w = this.sim.world, g = w.geo, s = w.state;
    const dpr = devicePixelRatio;
    document.getElementById('date')!.textContent = dateOf(this.sim.world.state.day);
    const season = seasonOf(this.sim.world.state.day, g.owners[this.sim.player]?.iso ?? ''), seasonEl = document.getElementById('season')!;
    seasonEl.textContent = season.text;
    seasonEl.title = season.title;
    const backs = document.getElementById('backs')!, p = this.sim.player;
    const share = p >= 0 ? national(g, s, p, KIND.backing) : 0;
    backs.textContent = p >= 0 ? `${Math.round(share * 100)}% back you` : '';
    backs.className = p >= 0 && share < this.sim.params.protestLine ? 'bad' : '';
    this.renderAim();
    this.renderBattles();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.coastLayer(), 0, 0);
    ctx.setTransform(this.k * dpr, 0, 0, this.k * dpr, this.tx * dpr, this.ty * dpr);
    const px = 1 / this.k;
    const [vx0, vy0, vx1, vy1] = this.viewBox();
    this.weatherDrawn = drawWeather(ctx, s.day, this.k, this.t, { x0: vx0, y0: vy0, x1: vx1, y1: vy1 });
    for (const r of g.regions) {
      if (r.kind === 'sea') continue;
      ctx.fillStyle = regionFill(w, r.id);
      ctx.fill(this.shapes.paths[r.id]);
    }
    if (this.relief.naturalWidth) {
      const [x0, y0] = project(...RELIEF_NW), [x1, y1] = project(...RELIEF_SE);
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(this.relief, x0, y0, x1 - x0, y1 - y0);
      ctx.globalCompositeOperation = 'source-over';
    }
    // A faint haze over land the player's nation has not looked at for days, deepening as the look ages.
    // The sea is left clear: its zones are a grid, and hazing them draws rectangles.
    if (this.sim.player >= 0) {
      for (const r of g.regions) {
        if (r.kind !== 'land') continue;
        const look = lastLook(w, this.sim.player, r.id), age = look.how === LOOK.none ? FADE_DAYS : s.day - look.day;
        if (age <= STRIKE_SEEN_DAYS) continue;
        ctx.fillStyle = `rgba(120,128,140,${(0.05 + 0.13 * Math.min(1, age / FADE_DAYS)).toFixed(2)})`;
        ctx.fill(this.shapes.paths[r.id]);
      }
    }
    // Districts in a fine dotted rule, firmer as the map zooms in; nations in a dash and dot.
    ctx.lineWidth = 0.5 * px;
    ctx.strokeStyle = `rgba(72,88,102,${Math.min(0.42, Math.max(0.14, 0.14 + (this.k - 100) / 1500)).toFixed(2)})`;
    ctx.setLineDash([2 * px, 1.6 * px]);
    for (const r of g.regions) if (r.kind === 'land') ctx.stroke(this.shapes.paths[r.id]);
    ctx.lineWidth = 1 * px;
    ctx.strokeStyle = 'rgba(29,41,51,0.5)';
    ctx.setLineDash([5 * px, 2 * px, 1 * px, 2 * px]);
    // Borders between nations at war are drawn as fronts, over this layer.
    const O = g.owners.length;
    for (const b of this.shapes.borders) {
      const l = g.links[b.link], ha = s.holder[l.a], hb = s.holder[l.b];
      if (ha !== hb && !(ha >= 0 && hb >= 0 && s.stance[ha * O + hb] === STANCE.war)) ctx.stroke(b.path);
    }
    ctx.setLineDash([]);
    drawDots(ctx, w, this.dots, 1.6 * px, 250_000 * (this.fitK / this.k) ** 2, this.viewBox());
    drawRail(ctx, this.rail, this.k, px);
    if (this.selected >= 0) {
      ctx.fillStyle = 'rgba(29,41,51,0.07)';
      ctx.fill(this.shapes.paths[this.selected]);
      ctx.lineWidth = (this.pickPlace ? 1.2 : 2.2) * px;
      ctx.strokeStyle = 'rgba(29,41,51,0.8)';
      ctx.stroke(this.shapes.paths[this.selected]);
    }
  }

  /** The sea with an inked coastline: every land outline stroked in a pale band and a fine ink line, for the land to be filled over. */
  private coastLayer(): HTMLCanvasElement {
    const dpr = devicePixelRatio, c = this.coast;
    const view = `${this.base.width}x${this.base.height} ${dpr} ${this.k} ${this.tx} ${this.ty}`;
    if (view === this.coastView) return c;
    this.coastView = view;
    c.width = this.base.width;
    c.height = this.base.height;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(this.k * dpr, 0, 0, this.k * dpr, this.tx * dpr, this.ty * dpr);
    ctx.lineJoin = 'round';
    const land = this.sim.world.geo.regions.filter((r) => r.kind !== 'sea');
    ctx.lineWidth = 5 / this.k;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    for (const r of land) ctx.stroke(this.shapes.paths[r.id]);
    ctx.lineWidth = 1.5 / this.k;
    ctx.strokeStyle = COAST;
    for (const r of land) ctx.stroke(this.shapes.paths[r.id]);
    return c;
  }

  /** The player's aim as the naming of formations needs it: its district, its world point and the reach around it. */
  private aimPoint() {
    const p = this.sim.player, aim = p >= 0 ? aimOf(this.sim.world, p) : null;
    if (!aim) return null;
    const [x, y] = this.shapes.centre[aim.at];
    return { at: aim.at, x, y, reach: AIM_NAMES_KM / KM_PER_UNIT };
  }

  /** Regions where a battle goes on that the player's side fights, or any battle while watching. */
  private fighting(): Set<number> {
    const s = this.sim.world.state, p = this.sim.player;
    return new Set((p >= 0 ? liveBattles(s, this.sim.world.geo.owners.length, p) : s.battles.filter((b) => b.ended < 0)).map((b) => b.region));
  }

  /** The player's aim on the map: its district ruled round in ink, with the player's pennant planted at its centre. */
  private drawAim(ctx: CanvasRenderingContext2D, px: number) {
    const p = this.sim.player, aim = p >= 0 ? aimOf(this.sim.world, p) : null;
    if (!aim) return;
    const ink = OWNER_INK[this.sim.world.geo.owners[p].iso] ?? INK.ink2, [x, y] = this.shapes.centre[aim.at];
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.6 * px;
    ctx.setLineDash([5 * px, 3 * px]);
    ctx.stroke(this.shapes.paths[aim.at]);
    ctx.setLineDash([]);
    ctx.lineWidth = 1.3 * px;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 16 * px);
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(x, y - 16 * px);
    ctx.lineTo(x + 11 * px, y - 16 * px);
    ctx.lineTo(x + 8 * px, y - 12.5 * px);
    ctx.lineTo(x + 11 * px, y - 9 * px);
    ctx.lineTo(x, y - 9 * px);
    ctx.fill();
  }

  /** What the selection lets you do, drawn on the map: an air wing's reach, an army's next day of march. */
  private drawReach(ctx: CanvasRenderingContext2D, px: number, sel: Group | null | undefined) {
    const g = this.sim.world.geo;
    const u = this.pickUnit, pl = this.pickPlace;
    let ring: [number, number] | null = null;
    if (u?.arm === 'air' && sel) ring = [sel.x, sel.y];
    if (pl?.kind === 'airbase') ring = [pl.x, pl.y];
    if (ring) {
      const rad = this.sim.params.airRangeKm / KM_PER_UNIT;
      ctx.fillStyle = 'rgba(29,41,51,0.05)';
      ctx.strokeStyle = 'rgba(29,41,51,0.6)';
      ctx.lineWidth = 1.5 * px;
      ctx.setLineDash([6 * px, 5 * px]);
      ctx.beginPath();
      ctx.arc(ring[0], ring[1], rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (u && u.arm !== 'air' && (u.owner === this.sim.player || this.sim.player < 0)) {
      const next = new Set<number>();
      for (const r of u.regions) {
        for (let i = g.adjStart[r]; i < g.adjStart[r + 1]; i++) {
          const l = g.links[g.adjLink[i]], o = l.a === r ? l.b : l.a;
          const kind = g.regions[o].kind;
          if (!u.regions.includes(o) && (u.arm === 'army' ? kind === 'land' : kind === 'sea')) next.add(o);
        }
      }
      ctx.fillStyle = 'rgba(29,41,51,0.035)';
      ctx.strokeStyle = 'rgba(29,41,51,0.5)';
      ctx.lineWidth = 0.9 * px;
      ctx.setLineDash([4 * px, 3 * px]);
      for (const o of next) {
        ctx.fill(this.shapes.paths[o]);
        ctx.stroke(this.shapes.paths[o]);
      }
      ctx.setLineDash([]);
    }
  }

  /** Everything that moves or sits on top: shipping, orders, battles, places, formations, names, the drag. */
  private renderOverlay() {
    const ctx = this.ctx, w = this.sim.world, g = w.geo;
    const dpr = devicePixelRatio;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.base, 0, 0);
    ctx.setTransform(this.k * dpr, 0, 0, this.k * dpr, this.tx * dpr, this.ty * dpr);
    const px = 1 / this.k;
    const rep = this.sim.report();
    const pl = this.pickPlace;
    const lit = new Set(pl && ['port', 'navalbase'].includes(pl.kind) ? lanesAt(g, pl.site) : []);
    const [x0, y0, x1, y1] = this.viewBox();
    this.syncWorks();
    this.shown = placesShown(this.places, { k: this.k, tx: this.tx, ty: this.ty, w: innerWidth, h: innerHeight });
    this.convoys = this.trips.update(this.sim, this.seen, this.carry % 1, 1 / this.k);
    this.groups = groupForces(w, this.sim.tally, this.sim.player, this.seen, this.shapes.centre, { k: this.k, tx: this.tx, ty: this.ty }, this.commands, this.anchors, this.convoys);
    const u = this.pickUnit;
    const selGroup = u ? this.groups.find((gr) => gr.owner === u.owner && gr.arm === u.arm && gr.regions.some((r) => u.regions.includes(r))) : null;
    this.drawReach(ctx, px, selGroup);
    this.drawAim(ctx, px);
    this.frontsDrawn = this.fronts.draw(ctx, this.k, this.t);
    this.flows.draw(ctx, this.t, this.k, { x0, y0, x1, y1 });
    ({ sailing: this.shipsDrawn, waiting: this.shipsWaiting } = drawShipping(ctx, this.shipping, rep.laneOpen, this.flows.block, this.t, px, { x0, y0, x1, y1 }, lit));
    const lanes = drawWar(ctx, this.sim, rep, this.seen, this.shipping, this.flows.block, px);
    const orders = drawOrders(ctx, this.sim, this.shapes.centre, px, this.t, new Map(this.convoys.map((c) => [c.id, [c.x, c.y] as const])));
    const building = (p: Place) => p.siteId >= 0 && workSeen(w, this.sim.player, p.siteId) < DONE;
    // Cities lie under the tokens; ports, plants and bases sit on top of them, so a base under its own
    // air wing still shows and can be pressed.
    const condition = (id: number) => siteSeen(w, this.sim.player, id);
    const standing = this.shown.filter((p) => !building(p));
    drawPlaces(ctx, standing.filter((p) => p.kind === 'city'), px, condition, pl?.kind === 'city' ? pl : null);
    this.drawWorks(ctx, this.shown.filter(building), px);
    // A raid's arcs show for its selected target, or for a selected formation it flies from or strikes.
    const sel = this.selected, raids = gatherRaids(this.sim, this.seen, this.shapes.centre);
    const picked = (r: Raid) => r.target === sel || (!!u && (u.regions.includes(r.target) || (u.arm === 'air' && r.byOwner.has(u.owner) && u.regions.some((x) => r.from.has(x)))));
    this.linesDrawn = { raids: drawRaids(ctx, this.sim, raids, this.shapes.centre, this.k, this.t, picked), lanes, routes: [...lit].filter((id) => this.shipping.lanes[id]).length, orders };
    this.flashesDrawn = this.flashes.draw(ctx, this.t, px);
    this.raidMarks = markRaids(raids, this.k, picked);
    const hovered = this.pointer && !this.drag ? this.groupAt(...this.pointer) : null;
    const named = namedGroups(this.groups, { player: this.sim.player, k: this.k, aim: this.aimPoint(), selected: selGroup ?? null, hovered, fighting: this.fighting() });
    this.named = drawLabels(ctx, g, this.shapes.centre, this.k, this.groups, named, hovered, this.shown, this.raidMarks.map((m) => markBox(m.x * this.k + this.tx, m.y * this.k + this.ty)));
    drawBadges(ctx, w, this.groups, px, selGroup);
    drawPlaces(ctx, standing.filter((p) => p.kind !== 'city'), px, condition, pl?.kind === 'city' ? null : pl);
    drawRaidMarks(ctx, this.raidMarks);
    if (this.drag?.from && this.drag.moved) {
      const { x: fx, y: fy } = this.drag.from;
      const [hx, hy] = this.toWorld(this.drag.x, this.drag.y);
      const site = this.hoverSite;
      if (site) {
        ctx.strokeStyle = '#b23a26';
        ctx.lineWidth = 2.5 * px;
        ctx.beginPath();
        ctx.arc(site.x, site.y, (site.radius + 5) * px, 0, Math.PI * 2);
        ctx.stroke();
      } else if (this.hover >= 0) {
        ctx.fillStyle = 'rgba(29,41,51,0.12)';
        ctx.fill(this.shapes.paths[this.hover]);
        ctx.strokeStyle = 'rgba(29,41,51,0.9)';
        ctx.lineWidth = 2 * px;
        ctx.stroke(this.shapes.paths[this.hover]);
      }
      ctx.strokeStyle = '#1d2933';
      ctx.setLineDash([6 * px, 4 * px]);
      ctx.lineDashOffset = -this.real * 30 * px;
      ctx.lineWidth = 2.5 * px;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      const key = `${this.hover}|${site?.siteId ?? -1}|${this.drag.share}|${this.sim.world.state.day}|${this.drag.from.regions.join()}`;
      if (key !== this.tag.key) this.tag = { key, drop: this.dropAt(this.drag.from, this.hover, site, this.drag.share) };
      const drop = this.tag.drop;
      if (drop) this.pill(drop.tag, this.drag.x, this.drag.y, drop.war ? '#b23a26' : '#1d2933');
    }
    if (this.buildDrag?.moved) this.drawBuildDrag(ctx, px, this.buildDrag);
  }

  /** The words for what letting go will do, in a dark pill beside the pointer. */
  private pill(text: string, x: number, y: number, ink: string) {
    const ctx = this.ctx;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.font = '600 12px "Inter", system-ui, sans-serif';
    const box = pillBox(text, (s) => ctx.measureText(s).width, x, y, mapRight(), innerHeight);
    this.tagDrawn = box;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, 12);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    box.lines.forEach((l, i) => ctx.fillText(l, box.x + 10, box.y + 3 + box.line * (i + 0.5) + 0.5));
  }

  /** A building chip on its way to the map: the district it would go to, the chip, and what letting go does. */
  private drawBuildDrag(ctx: CanvasRenderingContext2D, px: number, d: NonNullable<Game['buildDrag']>) {
    const g = this.sim.world.geo, r = this.buildHover;
    const refusal = r >= 0 && !isCraft(d.what) ? buildRefusal(g, this.sim.world.state, this.sim.player, r, d.what) : null;
    if (r >= 0 && !refusal && (!isCraft(d.what) || this.craftDrop(r, d.what).ok)) {
      ctx.fillStyle = 'rgba(29,41,51,0.12)';
      ctx.fill(this.shapes.paths[r]);
      ctx.strokeStyle = 'rgba(29,41,51,0.9)';
      ctx.lineWidth = 2 * px;
      ctx.stroke(this.shapes.paths[r]);
    }
    if (isCraft(d.what)) {
      const drop = r >= 0 ? this.craftDrop(r, d.what) : null;
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      if (drop) this.pill(drop.tag, d.x, d.y, drop.ok ? '#1d2933' : '#6b7280');
      return;
    }
    const st = BUILD_STYLE[d.what], dpr = devicePixelRatio;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = st.colour;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    drawGlyph(ctx, st.glyph, d.x, d.y, 6.5);
    if (r < 0) return;
    const { cost, time } = buildTerms(d.what);
    if (refusal) this.pill(`Cannot build here: ${refusal}`, d.x, d.y, '#6b7280');
    else this.pill(`Build ${aBuild(d.what)} at ${g.regions[r].name} · ${cost}, ${time}`, d.x, d.y, '#1d2933');
  }

  /** Adds to the places each site the player knows is being built or built, and drops those whose work is gone. */
  private syncWorks() {
    const g = this.sim.world.geo, s = this.sim.world.state, p = this.sim.player, ids: number[] = [];
    for (const id of g.slots) {
      if (id < 0) continue;
      const site = g.sites[id], r = site.region;
      const begun = p < 0 || s.holder[r] === p ? progress(g, s, site) > 0 || s.building[r * BUILDS + BUILD[site.kind as SiteBuildKind]] >= 0 : workSeen(this.sim.world, p, id) > 0;
      if (begun) ids.push(id);
    }
    const key = ids.join(',');
    if (key === this.worksKey) return;
    this.worksKey = key;
    this.places = [...this.basePlaces, ...ids.map((id) => builtPlace(g.sites[id], g))].sort(byShowing);
  }

  /** Sites under construction: the mark of their kind, pale, ringed by how far the work has come. */
  private drawWorks(ctx: CanvasRenderingContext2D, works: readonly Place[], px: number) {
    for (const p of works) {
      if (p.kind === 'city') continue;
      const st = PLACE_STYLE[p.kind], done = workSeen(this.sim.world, this.sim.player, p.siteId), a0 = -Math.PI / 2;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, (INFRA_R + 2.5) * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#eef0f3';
      ctx.beginPath();
      ctx.arc(p.x, p.y, INFRA_R * px, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ctx.strokeStyle = st.colour;
      drawGlyph(ctx, st.glyph, p.x, p.y, INFRA_R * 0.6 * px);
      ctx.lineWidth = 1 * px;
      ctx.strokeStyle = '#9aa3ad';
      ctx.setLineDash([2 * px, 2 * px]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, (INFRA_R + 1.6) * px, a0 + done * Math.PI * 2, a0 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 2.2 * px;
      ctx.strokeStyle = st.colour;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (INFRA_R + 1.6) * px, a0, a0 + done * Math.PI * 2);
      ctx.stroke();
    }
  }

  // ------------------------------------------------------------ details on demand

  private select(r: number) {
    this.selected = r;
    this.pickPlace = null;
    this.pickUnit = null;
    this.whyFor = -1;
    this.renderPanel();
    this.dirty = true;
  }

  private selectPlace(place: Place) {
    this.select(place.site.region);
    this.pickPlace = place;
    this.renderPanel();
  }

  private selectUnit(u: UnitPick) {
    this.select(-1);
    this.pickUnit = u;
    this.renderPanel();
  }

  /** The strip along the top: the player's aim and what stands in its way; and the flag in its nation's ink. */
  /** The player's battles under the aim strip, with the two calls a commander makes during one. */
  private renderBattles() {
    const el = document.getElementById('battles')!;
    const html = this.sim.player >= 0 ? battlesHtml(this.sim) : '';
    if (html === this.battlesShown) return;
    this.battlesShown = html;
    el.hidden = !html;
    el.innerHTML = html;
    const g = this.sim.world.geo, s = this.sim.world.state, p = this.sim.player;
    const battle = (id: string | undefined) => s.battles.find((b) => b.id === Number(id))!;
    for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-zoom]')) b.addEventListener('click', () => this.centreOn(Number(b.dataset.zoom)));
    for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-commit]')) b.addEventListener('click', () => {
      const r = battle(b.dataset.commit).region, from = reservesFor(g, s, this.sim.tally, p, r);
      const verb = s.holder[r] === p ? 'move' : 'take';
      const sent = from.filter((v) => this.will({ verb, forms: this.sim.pick(p, v, 'army'), to: r }).ok);
      this.toast(sent.length ? `Reserves from ${sent.map((v) => g.regions[v].name).join(', ')} march on ${g.regions[r].name}.` : `No reserves could set off for ${g.regions[r].name}.`, 'order');
      this.dirty = true;
    });
    for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-pullback]')) b.addEventListener('click', () => {
      const r = battle(b.dataset.pullback).region, out = wayOut(g, s, this.sim.tally, this.sim.params, r, p);
      const to = !out ? -1 : out.fleet < 0 ? out.to : homePort(this.sim.world, this.sim.intents, p, out.fleet);
      // Everyone of the player's in the fight goes, whatever order brought them there.
      const forms = formationsAt(s.forms, r, p, out && out.fleet >= 0 ? [FORCE.troops] : undefined).map((i) => ({ slot: i, gen: s.forms.gen[i] }));
      const res = to >= 0 ? this.will({ verb: 'move', forms, to }) : null;
      const doing = out && out.fleet >= 0 ? `Re-embarking at ${g.regions[r].name} onto ${formationName(g, s.forms, out.fleet)}, home to ${g.regions[to].name}` : `Falling back from ${g.regions[r].name} to ${g.regions[to]?.name}`;
      this.toast(res?.ok ? `${doing}.` : `Cannot pull back from ${g.regions[r].name}${res && !res.ok ? `: ${res.reason}` : ''}.`, 'order');
      this.dirty = true;
    });
  }

  /** Brings a region to the middle of the open map, closing in if far out. */
  private centreOn(r: number) {
    const [x, y] = this.shapes.centre[r];
    this.k = Math.max(this.k, 60);
    this.tx = mapRight() / 2 - x * this.k;
    this.ty = innerHeight / 2 - y * this.k;
    this.bound();
    this.dirty = true;
  }

  /** Keeps the mapped world, the relief's extent, covering the screen, so no edge of it shows. */
  private bound() {
    const [x0, y0] = project(...RELIEF_NW), [x1, y1] = project(...RELIEF_SE);
    this.tx = Math.min(-x0 * this.k, Math.max(innerWidth - x1 * this.k, this.tx));
    this.ty = Math.min(-y0 * this.k, Math.max(innerHeight - y1 * this.k, this.ty));
  }

  private renderAim() {
    const el = document.getElementById('aim')!, p = this.sim.player, g = this.sim.world.geo;
    document.getElementById('flag')!.innerHTML = p < 0 ? '' : flagSvg(OWNER_INK[g.owners[p].iso] ?? '#485866');
    const aim = p >= 0 ? aimOf(this.sim.world, p) : null;
    const html = aim ? aimHtml(this.sim, aim) : '';
    if (html === this.aimShown) return;
    this.aimShown = html;
    el.hidden = !aim;
    el.innerHTML = html;
    el.querySelector('.close')?.addEventListener('click', () => { this.will({ verb: 'aim', aim: null, at: -1 }); this.dirty = true; });
  }

  private renderPanel() {
    const panel = document.getElementById('panel')!;
    const r = this.selected, u = this.pickUnit;
    if (r < 0 && !u) { panel.style.display = 'none'; return; }
    panel.innerHTML = u ? unitHtml(this.sim, u, OWNER_INK[this.sim.world.geo.owners[u.owner].iso] ?? '#6b7280')
      : this.pickPlace ? placeHtml(this.sim, this.pickPlace, this.sites.sources[this.pickPlace.site.src], lanesAt(this.sim.world.geo, this.pickPlace.site), this.whyFor)
        : panelHtml(this.sim, r, this.whyFor);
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
    for (const el of panel.querySelectorAll<HTMLElement>('.row[data-form]')) {
      el.addEventListener('click', () => {
        const i = Number(el.dataset.form), f = this.sim.world.state.forms, g = this.sim.world.geo;
        const one = this.groups.find((gr) => gr.forms.length === 1 && gr.forms[0] === i);
        this.selectUnit({ owner: f.owner[i], arm: ARMS[f.arm[i]], regions: [f.region[i]], forms: [i], name: formationName(g, f, i), kit: one?.kit ?? u!.kit, echelon: echelonOf(ARMS[f.arm[i]], formationName(g, f, i), peopleOf(g, this.sim.world.state, i)) });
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
    for (const el of panel.querySelectorAll<HTMLButtonElement>('button[data-build]')) {
      el.innerHTML = chip(el.dataset.glyph as Glyph, el.dataset.colour!);
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.buildDrag = { what: el.dataset.build as BuildKind, from: this.selected, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
        document.body.classList.add('ordering');
      });
    }
    for (const el of panel.querySelectorAll<HTMLButtonElement>('button[data-craft]')) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.buildDrag = { what: el.dataset.craft as Craft, from: this.selected, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
        document.body.classList.add('ordering');
      });
    }
    for (const el of panel.querySelectorAll<HTMLButtonElement>('button[data-crackdown]')) {
      el.addEventListener('click', () => {
        const on = Number(el.dataset.crackdown);
        this.will({ verb: 'change', setting: SETTING.crackdown, value: on });
        this.toast(on ? 'Police and troops break up protests and strikes from now on.' : 'Protesters may march again.', 'order');
        this.renderPanel();
      });
    }
    for (const el of panel.querySelectorAll<HTMLButtonElement>('button[data-make]')) {
      el.addEventListener('click', () => {
        const res = this.will({ verb: 'produce', kind: Number(el.dataset.make) as EquipKind | -1 });
        this.toast(res.ok ? `${capitalise(res.note)}.` : `Cannot change what the arms works make: ${res.reason}.`, 'order');
        this.renderPanel();
      });
    }
    for (const el of panel.querySelectorAll<HTMLInputElement>('input[data-setting]')) {
      const k = Number(el.dataset.setting);
      el.addEventListener('input', () => { el.previousElementSibling!.textContent = settingLabel(k, Number(el.value)); });
      el.addEventListener('change', () => {
        const v = Number(el.value) * (k === SETTING.militaryBudget ? baseMilitary(this.sim, this.sim.player) : 1);
        this.will({ verb: 'change', setting: k, value: v });
        this.toast(`${settingLabel(k, Number(el.value))} from now on.`, 'order');
        this.renderPanel();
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
      /** Places as last drawn, with their screen points. */
      places: () => this.shown.map((p) => ({
        name: p.site.name, kind: p.kind, region: g.regions[p.site.region].name, x: p.x * this.k + this.tx, y: p.y * this.k + this.ty,
        siteId: p.siteId, condition: p.siteId >= 0 ? siteSeen(this.sim.world, this.sim.player, p.siteId) : null,
        progress: p.siteId >= 0 ? workSeen(this.sim.world, this.sim.player, p.siteId) : null,
      })),
      /** Merchant ships sailing on screen in the last frame, all and by the nation holding each lane's end, and how many wait at blockades. */
      ships: () => {
        const byNation: Record<string, number> = {};
        let total = 0;
        this.shipsDrawn.forEach((n, id) => {
          const h = this.sim.world.state.holder[g.lanes[id].to], iso = h >= 0 ? g.owners[h].iso : 'none';
          byNation[iso] = (byNation[iso] ?? 0) + n;
          total += n;
        });
        return { total, byNation, waiting: this.shipsWaiting };
      },
      /** Milliseconds of work per recent frame; `reset` starts a fresh count. */
      frames: (reset = false) => (reset ? void (this.work = []) : [...this.work]),
      formationName: (i: number) => formationName(g, this.sim.world.state.forms, i),
      zoomToPoint: (lon: number, lat: number, k: number) => {
        const [x, y] = project(lon, lat);
        k = Math.max(k, minZoom());
        this.k = k;
        this.tx = innerWidth / 2 - x * k;
        this.ty = innerHeight / 2 - y * k;
        this.bound();
        this.dirty = true;
      },
      panelText: () => document.getElementById('panel')!.innerText,
      /** The drag tag beside the pointer as last drawn, or '' when none shows. */
      tag: () => {
        const d = this.buildDrag;
        if (d?.moved && isCraft(d.what)) return this.buildHover >= 0 ? this.craftDrop(this.buildHover, d.what).tag : '';
        return this.drag?.from && this.drag.moved ? this.tag.drop?.tag ?? '' : '';
      },
      /** The drag tag's box as last drawn, `{ x, y, w, h, lines }` in screen pixels, and the map's right edge, or null when no tag shows. */
      tagBox: () => (this.tagDrawn && ((this.drag?.from && this.drag.moved) || this.buildDrag?.moved) ? { ...this.tagDrawn, right: mapRight() } : null),
      setSpeed: (d: number) => this.setSpeed(d),
      advance: (days: number) => { for (const rep of this.sim.advance(days)) this.notice(rep); this.advanced(); this.seen = sight(this.sim.world, this.sim.tally, this.sim.player); this.dirty = true; this.renderPanel(); },
      order: (verb: 'move' | 'take' | 'give', from: string, to: string, arm: Arm = 'all') => {
        const r = byName(from), forms = formationsAt(this.sim.world.state.forms, r, this.sim.player, ARM_KINDS[arm]);
        this.send(verb, { ...NO_GROUP, owner: this.sim.player, forms }, [r], byName(to), arm);
      },
      badges: () => this.groups.map((gr) => ({ owner: g.owners[gr.owner].iso, arm: gr.arm, total: gr.total, age: gr.age, regions: gr.regions.map((r) => g.regions[r].name), x: gr.sx, y: gr.sy, moving: gr.moving ? gr.moving.id : -1, command: gr.command >= 0 ? this.commands.name[gr.command] : '', name: gr.name, forms: gr.forms.length, posture: gr.posture, mark: gr.posture ? [postureMark(gr).x, postureMark(gr).y] : null })),
      /** The real number of a nation's forces of one kind in a region (0 troops, 1 ships, 2 planes), to check what the player is shown against. */
      truth: (name: string, iso: string, kind = 0) => forcesAt(this.sim.tally, g.owners.length, byName(name), g.owners.findIndex((o) => o.iso === iso), kind as TallyKind),
      /** Setup for a recipe, never a player's path: puts a nation's forces of one kind in a region, as if they had marched there unseen. */
      plant: (name: string, iso: string, kind: number, amount: number) => {
        const o = g.owners.findIndex((x) => x.iso === iso);
        const s = this.sim.world.state;
        const i = garrisonOf(g, s, o, byName(name), kind, START_READINESS);
        s.amount[formCell(g, i, FORM.people)] += amount;
        fillStore(g, s, this.sim.params, i);
        tallyOf(g, this.sim.world.state, this.sim.tally);
        this.dirty = true;
      },
      /** The player's nation's latest look at a region: days ago, and how (LOOK: 1 open sources, 2 strike, 3 patrols and radar, 4 own ground). */
      look: (name: string) => { const l = lastLook(this.sim.world, this.sim.player, byName(name)); return { age: this.sim.world.state.day - l.day, how: l.how }; },
      /** Supply particles drawn in the last frame on the roads to the fronts, and where a hostile fleet stops a lane's traffic. */
      flows: () => {
        const stops = [...this.flows.block].flatMap((d, id) => {
          const L = this.shipping.lanes[id];
          if (!L || d === Infinity) return [];
          const [x, y] = pointAt(L, d);
          return [{ lane: id, x: x * this.k + this.tx, y: y * this.k + this.ty }];
        });
        return { supply: this.flows.drawnSupply, stops };
      },
      /** Front segments drawn in the last frame, and the names of the regions drawn contested. */
      fronts: () => ({
        fronts: this.frontsDrawn.fronts,
        contested: this.frontsDrawn.contested.map((r) => g.regions[r].name),
        pushes: this.frontsDrawn.pushes.map((x) => ({ region: g.regions[x.region].name, by: g.owners[x.owner].iso, share: x.share, km: this.sim.world.state.push[x.region * g.owners.length + x.owner] })),
      }),
      /** Strike flashes drawn in the last frame. */
      flashes: () => this.flashesDrawn,
      /** The formation names drawn in the last frame, in priority order, and the budget they are held to. */
      labels: () => ({ budget: LABEL_BUDGET, names: this.named.map((gr) => ({ name: gr.name, owner: g.owners[gr.owner].iso, arm: gr.arm, x: gr.sx, y: gr.sy, regions: gr.regions.map((r) => g.regions[r].name) })) }),
      /** The tint a region's land should carry: its holder's, whatever its condition. */
      holderTint: (name: string) => { const h = this.sim.world.state.holder[byName(name)]; return h >= 0 ? OWNER_COLOURS[g.owners[h].iso] ?? NEUTRAL : NEUTRAL; },
      /** Lines drawn in the last frame: raid arcs, denied-lane stubs, the selected port's lane routes and order segments. */
      lines: () => ({ ...this.linesDrawn }),
      weather: () => this.weatherDrawn,
      /** Raid marks as last drawn: each target's screen point, the strike orders and planes it bundles, its targets, and whether it is selected. */
      raids: () => this.raidMarks.map((m) => ({ x: m.x * this.k + this.tx, y: m.y * this.k + this.ty, wings: m.wings, planes: Math.round(m.planes), targets: m.targets.map((r) => g.regions[r].name), lit: m.lit })),
      /** Groups on the move as last drawn, at their screen points along their paths. */
      convoys: () => this.convoys.map((c) => ({
        id: c.id, owner: g.owners[c.owner].iso, arm: c.arm, afloat: c.afloat, here: g.regions[c.here].name, next: g.regions[c.next].name,
        pos: c.pos, x: c.x * this.k + this.tx, y: c.y * this.k + this.ty,
      })),
      screenPoint: (name: string) => {
        const [x, y] = this.shapes.centre[byName(name)];
        return [x * this.k + this.tx, y * this.k + this.ty];
      },
      /** A screen point on the district's open ground, clear of formation chips and place icons, as a player would click it. */
      groundPoint: (name: string) => {
        // Chips and icons are laid out when drawn; draw now so a view or nation just changed is what gets searched.
        if (this.dirty) this.renderBase();
        this.renderOverlay();
        const r = byName(name), [cx, cy] = this.shapes.centre[r];
        const px = cx * this.k + this.tx, py = cy * this.k + this.ty;
        const right = mapRight();
        for (let ring = 0; ring <= 120; ring += 3) {
          for (let a = 0; a < 16; a++) {
            const x = px + ring * Math.cos((a * Math.PI) / 8), y = py + ring * Math.sin((a * Math.PI) / 8);
            if (x < 0 || y < 0 || x > right || y > innerHeight) continue;
            if (this.regionAt(x, y) === r && !this.groupAt(x, y) && !this.placeAt(x, y)) return [x, y];
          }
        }
        return [px, py];
      },
      zoomTo: (name: string, k: number) => {
        const [x, y] = this.shapes.centre[byName(name)];
        k = Math.max(k, minZoom());
        this.k = k;
        this.tx = innerWidth / 2 - x * k;
        this.ty = innerHeight / 2 - y * k;
        this.bound();
        this.dirty = true;
      },
      world: (): World => this.sim.world,
      raw: this.raw,
    };
  }
}

const capitalise = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

boot();

/** A statecraft chip being dragged: the treasury as a gift, or a good (BOYCOTT: the other nation's goods) to withhold. */
type Craft = 'aid' | 'aim' | `ban:${number}`;
const isCraft = (x: BuildKind | Craft): x is Craft => x === 'aid' || x === 'aim' || x.startsWith('ban:');
