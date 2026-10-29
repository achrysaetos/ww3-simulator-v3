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
import { BUILD, BUILDS, BUILD_KINDS, FOOTING, FORCE, FORM, KIND, SETTING, STANCE, cap, formCell, gdp0, peopleIn, type BuildKind, type EquipKind, type Footing, type SiteBuildKind, type World } from '../engine/world';
import { WHY } from '../engine/will/will';
import { national } from '../engine/beliefs';
import { ERROR, FADE_DAYS, LOOK, STRIKE_SEEN_DAYS, believed, lastLook, sight, siteSeen, strikesAt, workSeen } from '../engine/knowledge';
import { DONE, progress } from '../engine/sites';
import { aBuild, buildTerms } from '../engine/build';
import type { DayReport } from '../engine/report';
import { REST_BACK, buildRefusal, plan, raiseRefusal, restRefusal, type Act, type Arm, type Bound, type FormRef, type Issued } from '../engine/orders';
import { buildShapes, project, unproject, type Geometry, type Shapes } from './shapes';
import { commandsFor, type Commands } from './commands';
import { ARM_KINDS, BATTALION, TALLY, START_READINESS, armSends, berthsAt, firesSalvos, forcesAt, fullMissiles, isSalvo, formationName, formationsAt, garrisonOf, peopleOf, pickForms, tallyOf, type TallyKind } from '../engine/formations';
import { watersOf } from '../engine/laws/shared';
import { aimOf, aimRefusal } from '../engine/aims';
import { liveBattles, reservesFor } from '../engine/battles';
import type { Line } from '../engine/chronicle';
import { wayOut } from '../engine/laws/contest';
import { fillStore } from '../engine/laws/supply';
import { ARMS, ARM_FORCE, THEATRE_K, TOKEN_H, TOKEN_W, anchorsFor, drawBadges, echelonOf, groupForces, postureMark, postureOfGroup, type Anchors, type BadgeArm, type Group } from './badges';
import { POSTURES, POSTURE_SAYS, homePort } from '../engine/postures';
import { buildDots, drawDots, type Dots } from './dots';
import { buildUrban, cityShare, drawUrban, type Urban } from './city';
import { drawBrackets, footingWords, intelBrackets, type Bracket, type FootingWord } from './brackets';
import { cordons, drawCordons, type Cordon } from './cordon';
import { COAST, INK, NEUTRAL, OWNER_COLOURS, OWNER_INK, SEA, fmt, pillBox, pointAt, buildRail, buildShipping, drawLabels, formationNote, namedGroups, type Box, type NoteDrawn, AIM_NAMES_KM, LABEL_BUDGET, drawPlaces, drawRail, drawShipping, drawWar, regionFill, type Rail, type Shipping } from './paint';
import { ARM_WORD, aimHtml, baseMilitary, battlesHtml, cardBattle, flagSvg, dateOf, handHtml, handOf, lanesAt, nationHtml, offersHtml, panelHtml, placeHtml, placeLine, seasonOf, settingLabel, shortDate, unitHtml, whyHtml, type Hand, type HandDrag, type PlaceNews, type UnitPick } from './panel';
import { BOYCOTT, STATECRAFT, banAt } from '../engine/statecraft';
import { GOOD_DEFS } from '../engine/goods';
import { INFRA_R, SITE_WHOLE, buildPlaces, builtPlace, byShowing, placesShown, type Place } from './places';
import { BUILD_STYLE, PLACE_STYLE, drawGlyph } from './icons';
import { fabSites, loadPopGrid, loadSites, type PopGrid, type RawSites } from './sites';
import { Flashes, Trips, motionRate, type Convoy } from './motion';
import { Fronts } from './fronts';
import { Flows } from './flows';
import { drawWeather } from './weather';
import { drawRaidMarks, drawRaids, gatherRaids, markBox, markRaids, orbitAt, type Raid, type RaidMark } from './raids';
import { downloadSave, pickSave, readAutosave, writeAutosave } from './saves';
import { drawSky, skyHeld, type SkyHeld } from './sky';
import { Memory, drawUnder, drawVoices, drawWords, gatherMarks, layoutVoices, layoutWords, markWords, placeMarks, tokenBox, type Laid, type Mark, type Placed, type Voice } from './marks';
import { PENCIL_WORDS_K, drawRoutes, pencilOf, pencilStroke, type Pencil } from './pencil';
import { drawLens, inLens, lensFor, lensTarget, type Lens } from './lens';

/** Kilometres per world unit: the projection keeps a degree of latitude as one unit. */
const KM_PER_UNIT = 111;
/** Milliseconds of each frame the clock may spend running days; at least one day runs when one is due. */
const SIM_BUDGET_MS = 8;
/** How long what an act did stays on the drag tag where it was let go. */
const SAID_MS = 3000;
/** Chronicle lines under the headline before the rest wait for a click (look.md's budget). */
const CHRONICLE_LINES = 3;
/** guess: game days the newest momentous line stays the headline, about three seconds once the clock slows to a day a second. */
const HEADLINE_DAYS = 3;
/** The right edge of the map: the margin column covers the rest on a wide screen. */
/** guess: tokens in the lens are drawn at this share of their size on the map, so a small district is not buried under them. */
const LENS_TOKEN = 0.8;
/** Seconds the view takes to fly to the lens's battle. */
const FLY_S = 0.9;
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
  /** Scratch for the held skies' wash: the zones painted solid, then blurred. */
  private readonly wash = [document.createElement('canvas'), document.createElement('canvas')] as const;
  /** Seconds of motion: ships sail and columns march with the clock, a little faster as it runs faster, and stand still while it is paused. */
  private t = 0;
  private trips!: Trips;
  private flashes!: Flashes;
  private memory!: Memory;
  private dayMarks: { key: string; marks: Mark[] } = { key: '', marks: [] };
  private marksDrawn: Placed[] = [];
  private pencilDrawn: Pencil = { routes: [], written: [] };
  private wordsDrawn: Laid[] = [];
  private voicesDrawn: Voice[] = [];
  private fronts!: Fronts;
  private flows!: Flows;
  private frontsDrawn: ReturnType<Fronts['draw']> = { fronts: 0, contested: [], pushes: [] };
  /** Groups on the move as last drawn. */
  private convoys: Convoy[] = [];
  private flashesDrawn = 0;
  /** Lines drawn in the last frame: raid arcs, denied-lane stubs, a selected port's lane routes, order segments. */
  private linesDrawn = { raids: 0, lanes: 0, routes: 0, orders: 0 };
  private bracketsDrawn: Bracket[] = [];
  /** The day's intel as the player's nation reads it, kept until the day or the player changes. */
  private intel: { key: string; brackets: Bracket[]; footing: FootingWord[] } = { key: '', brackets: [], footing: [] };
  /** Footing words drawn under capitals in the last frame. */
  private footingDrawn: NoteDrawn[] = [];
  private cordonsDrawn: Cordon[] = [];
  private weatherDrawn = 0;
  /** Raid marks as last drawn. */
  private raidMarks: RaidMark[] = [];
  /** Held skies as last drawn. */
  private skyDrawn: SkyHeld[] = [];
  /** Cover orbits as last drawn, in world units: over which region, whose, and how many aircraft. */
  private orbits: { at: readonly [number, number]; target: number; owner: number; planes: number }[] = [];
  /** Every real place, in the order they show as you zoom in. */
  private readonly basePlaces: Place[];
  /** The real places and the sites being built or built since, in the same order. */
  private places: Place[];
  /** The built and building sites last added to the places, so they are rebuilt only when that changes. */
  private worksKey = '';
  /** A building chip dragged out of the panel: what it builds, the district it came from, and the pointer. */
  /** A chip or a hand row on its way to the map; `kind` is what the treasury builds (BUILD_KINDS index, keys 1 to 7). */
  private buildDrag: { what: Craft | HandDrag; sx: number; sy: number; x: number; y: number; moved: boolean } | null = null;
  /** What the treasury last built, so the next drag starts there. */
  private buildKind = 0;
  private buildHover = -1;
  /** Places as last drawn. */
  private shown: Place[] = [];
  private pickPlace: Place | null = null;
  private pickUnit: UnitPick | null = null;
  private pickNation = false;
  private aimShown = '';
  private battlesShown = '';
  private handShown = '';
  private offersShown = '';
  /** The hand as it stood before the last day ran, for its daily change. */
  private handBefore: Hand | null = null;
  /** The battle the player last picked for the margin's one battle card, or -1 for the largest. */
  private battlePick = -1;
  /** The lens as last drawn, and the pushes drawn in it into its battle's district. */
  private lens: Lens | null = null;
  private lensPushes: ReturnType<Fronts['draw']>['pushes'] = [];
  /** The view easing from where it was to where the lens was clicked: log scale and the world point at the open map's centre. */
  private flight: { from: [number, number, number]; to: [number, number, number]; t: number } | null = null;
  /** Hill shading and sea depth from ETOPO1, multiplied over the map (data-build/scripts/relief.py). */
  private readonly relief = new Image();
  private readonly anchors: Anchors;
  private readonly commands: Commands;
  private readonly shapes: Shapes;
  private readonly dots: Dots;
  private readonly urban: Urban;
  /** Per district: its largest city, which its refugee streams are named for. */
  private readonly towns = new Map<number, string>();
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
  /** The hover line of the place under the pointer as last drawn, or ''. */
  private hoverLine = '';
  /** The built-up layer as last drawn: how much of it shows, the districts drawn dark, and the milliseconds it took. */
  private cityDrawn: { share: number; dark: number[]; ms: number } = { share: 0, dark: [], ms: 0 };
  /** Where the pointer last let go: what an act did is said there. */
  private point = { x: 0, y: 0 };
  /** What the player's last act did, held on the drag tag where it was let go. */
  private said: { text: string; x: number; y: number; until: number } | null = null;
  /** Everything the player was told this session, in order: what acts did and the chronicle's lines (a recipe hook). */
  private heard: string[] = [];
  /** The newest chronicle line already told, the line whose why-chain is open, and whether every line shows. */
  private lastLine: Line | undefined;
  private openLine: Line | null = null;
  private headShown: Line | null = null;
  private allLines = false;
  private chronicleShown = '';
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
  /** The month of the last autosave check: a new month saves the game. */
  private month: number;

  constructor(private readonly sim: Sim, geometry: Geometry, private readonly raw: RawWorld, private readonly sites: RawSites, pop: PopGrid, private readonly autosaved: Opened | null) {
    const g = sim.world.geo;
    this.relief.onload = () => { this.dirty = true; };
    this.relief.src = reliefUrl;
    this.shapes = buildShapes(g, geometry, [...project(...RELIEF_NW), ...project(...RELIEF_SE)]);
    this.places = this.basePlaces = buildPlaces([...sites.sites, ...fabSites(raw.goods.places)], g);
    const biggest = new Map<number, number>();
    for (const s of sites.sites) if (s.kind === 'city' && s.population > (biggest.get(s.region) ?? 0)) { biggest.set(s.region, s.population); this.towns.set(s.region, s.name); }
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
    this.urban = buildUrban(pop);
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
    const [x0, y0] = project(116.4, 28.4), [x1, y1] = project(122.6, 21.8), open = mapRight();
    this.k = Math.min(open / (x1 - x0), h / (y1 - y0));
    this.tx = (open - (x1 - x0) * this.k) / 2 - x0 * this.k;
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
    addEventListener('pointerup', (e) => { this.point = { x: e.clientX, y: e.clientY }; }, true);
    const c = this.canvas;
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.flight = null;
      const f = Math.max(Math.exp(-e.deltaY * 0.0015), minZoom() / this.k);
      this.tx = e.clientX - (e.clientX - this.tx) * f;
      this.ty = e.clientY - (e.clientY - this.ty) * f;
      this.k *= f;
      this.bound();
      this.dirty = true;
    }, { passive: false });
    c.addEventListener('pointerdown', (e) => {
      this.flight = null;
      const onLens = inLens(this.lens, e.clientX, e.clientY);
      const from = onLens ? null : this.ownGroupAt(e.clientX, e.clientY);
      this.drag = { from, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, pan: !from && !onLens, share: 1 };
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
        this.hoverSite = d.from && this.flies(d.from) ? this.airSiteAt(e.clientX, e.clientY) : null;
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
      if (!d.moved && inLens(this.lens, e.clientX, e.clientY)) {
        this.flyTo(lensTarget(this.lens!, mapRight(), innerHeight));
      } else if (!d.moved) {
        this.pickAt(e.clientX, e.clientY);
      } else if (d.from) {
        const site = this.flies(d.from) ? this.airSiteAt(e.clientX, e.clientY) : null;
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
      this.buildDrag = { what: 'aim', sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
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
      const at = d.moved && document.elementFromPoint(d.x, d.y) === c ? this.regionAt(d.x, d.y) : -1;
      if (at >= 0) this.craftDrop(at, d.what).run();
    });
    addEventListener('keydown', (e) => {
      if (e.key === ' ') { e.preventDefault(); this.setSpeed(this.speed ? 0 : 7); }
      if (this.drag?.from && /^[0-9]$/.test(e.key)) this.drag.share = e.key === '0' ? 1 : Number(e.key) / 10;
      if (this.buildDrag?.what === 'treasury' && /^[1-7]$/.test(e.key)) this.buildKind = Number(e.key) - 1;
      if (e.key === 'Escape') { this.select(-1); this.hideRing(); document.getElementById('help')!.hidden = true; }
    });
    const who = document.getElementById('who') as HTMLSelectElement;
    const g = this.sim.world.geo;
    who.innerHTML = `<option value="-1">Watch the world</option>` +
      g.owners.filter((o) => g.books[o.id]).map((o) => `<option value="${o.id}">Play ${o.name}</option>`).join('');
    who.value = String(this.sim.player);
    who.addEventListener('change', () => {
      this.sim.player = Number(who.value);
      // Another nation was told other things: its chronicle starts here.
      const told = this.sim.world.state.chronicle;
      told.lines.length = 0;
      told.made.fill(0);
      this.lastLine = undefined;
      this.openLine = null;
      this.handBefore = null;
      this.battlePick = -1;
      this.pickNation = false;
      this.memory = new Memory(this.sim);
      this.seen = sight(this.sim.world, this.sim.tally, this.sim.player);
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
      const note = document.getElementById('help-note')!;
      note.textContent = `Your last game was not continued. ${saved.reason}`;
      note.hidden = false;
    }
    document.getElementById('save')!.addEventListener('click', () => {
      const day = new Date(Date.UTC(2025, 0, 1 + this.sim.world.state.day)).toISOString().slice(0, 10);
      downloadSave(this.sim.save(), `world-${day}.json`);
    });
    document.getElementById('open')!.addEventListener('click', async () => {
      const opened = this.sim.open(await pickSave());
      if (!opened.ok) return this.say(opened.reason);
      this.resume(opened);
      this.say(`Continued from ${dateOf(opened.day)}.`);
    });
    this.setSpeed(0);
  }

  /** An order of the player's own; a war it starts is told at once. */
  private will(act: Act): Issued {
    const res = this.sim.order({ owner: this.sim.player, origin: 'will', act });
    this.hear();
    this.renderChronicle();
    return res;
  }

  private setSpeed(days: number) {
    if (days === 0 && this.speed > 0) writeAutosave(this.sim.save());
    this.speed = days;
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
    const lines = this.sim.world.state.chronicle.lines;
    this.lastLine = lines[lines.length - 1];
    this.openLine = null;
    this.handBefore = null;
    this.battlePick = -1;
    this.dirty = true;
  }

  private resetMotion() {
    const g = this.sim.world.geo;
    this.flashes = new Flashes();
    this.memory = new Memory(this.sim);
    this.fronts = new Fronts(this.shapes);
    this.flows = new Flows(g, this.shipping);
    // A group sets off from, and arrives at, the point its badge sits on there.
    this.trips = new Trips(g, (r, arm) => this.anchors[arm]?.[r] ?? this.shapes.centre[r]);
  }

  /** Days have passed: the first day of a new month saves the game. */
  private advanced() {
    const m = monthOf(this.sim.world.state.day);
    if (m !== this.month) writeAutosave(this.sim.save());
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
    this.say(res.ok ? `${who} on ${next}: ${POSTURE_SAYS[next]}.` : `Cannot change posture: ${res.reason}.`);
    this.renderPanel();
  }

  /** The region a raid mark or a cover's orbit under the pointer flies at, or -1: clicking one opens that place, with the missions over it. */
  private missionAt(px: number, py: number): number {
    const toScreen = (x: number, y: number) => [x * this.k + this.tx, y * this.k + this.ty] as const;
    for (const o of this.orbits) {
      const [x, y] = toScreen(o.at[0], o.at[1]);
      if (Math.abs(px - x) <= 14 && Math.abs(py - y) <= 7) return o.target;
    }
    for (const m of this.raidMarks) {
      const [x, y] = toScreen(m.x, m.y), b = markBox(x, y);
      if (px >= b.x0 && px <= b.x0 + 22 && py >= b.y0 && py <= b.y1) return m.targets[0];
    }
    return -1;
  }

  /** The chronicle line told of the mark whose words or voice are under the pointer: of its place, nearest the day it happened, a momentous one first. */
  private markLineAt(px: number, py: number): Line | null {
    const inside = (b: Box) => px >= b.x0 && px <= b.x1 && py >= b.y0 && py <= b.y1;
    const word = this.wordsDrawn.find((w) => w.day !== undefined && inside(w.box));
    const voice = word ? undefined : this.voicesDrawn.find((v) => inside(v.box));
    const hit = word ? { region: word.seed, day: word.day ?? 0 } : voice ? { region: voice.region, day: voice.day } : null;
    if (!hit) return null;
    const { region, day } = hit;
    let best: Line | null = null;
    // guess: a momentous line counts as three days nearer, so a stamp opens the capture, not the skirmish after it.
    const far = (l: Line) => Math.abs(l.day - day) + (l.big ? 0 : 3);
    for (const l of this.sim.world.state.chronicle.lines) if (l.at === region && (!best || far(l) < far(best))) best = l;
    return best;
  }

  /** A click picks, in order, a token's posture mark, a raid mark or orbit, a formation, a mark's words or voice (opening its chronicle line), a real place, or the district under the pointer. */
  private pickAt(px: number, py: number) {
    const marked = this.postureAt(px, py);
    if (marked) return this.switchPosture(marked);
    const flown = this.missionAt(px, py);
    if (flown >= 0) return this.select(flown);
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
    const told = this.markLineAt(px, py);
    if (told) {
      const lines = this.sim.world.state.chronicle.lines;
      this.openLine = told;
      this.allLines ||= lines.indexOf(told) < lines.length - CHRONICLE_LINES;
      this.renderChronicle();
      document.querySelector('#chronicle .open')?.scrollIntoView({ block: 'nearest' });
      return;
    }
    const place = this.placeAt(px, py);
    if (place) return this.selectPlace(place);
    this.select(this.regionAt(px, py));
  }

  /**
   * An engine site under the pointer that a dragged air wing acts on: one held by a nation that is not
   * the player's or an ally's, which it strikes, or an air base on its own side's ground, where it rebases.
   */
  private airSiteAt(px: number, py: number): Place | null {
    const place = this.placeAt(px, py);
    if (!place || place.siteId < 0) return null;
    const s = this.sim.world.state, p = this.sim.player, O = this.sim.world.geo.owners.length;
    const holder = s.holder[place.site.region];
    if (holder < 0) return null;
    return holder !== p && s.stance[p * O + holder] !== STANCE.ally ? place : place.kind === 'airbase' ? place : null;
  }

  /** Air wings, or rocket forces alone: what a drag onto a site acts on. */
  private flies(group: Group): boolean {
    return group.arm === 'air' || this.rockets(group) > 0;
  }

  /** The missiles a day a group made only of rocket forces fires on a salvo of its own, or 0 for any other group. */
  private rockets(group: Group, share = 1): number {
    const s = this.sim.world.state;
    if (group.arm !== 'army' || !group.forms.length || !group.forms.every((i) => firesSalvos(s, i))) return 0;
    return share * this.sim.params.salvoShare * fullMissiles(s, group.forms);
  }

  /**
   * What letting a dragged group go here would do: the tag beside the pointer, in the words it keeps
   * after the drop, and the act itself, so the two never disagree. Onto your own ground or the sea the forces
   * move. An army onto enemy ground takes it, a fleet onto an enemy coast blockades it, and an air wing
   * onto anything hostile strikes it, as do rocket forces alone, with their own salvo. Onto a nation at peace the verb ring asks first, because the act
   * starts a war; it leads with the gift when that nation is a friend of a friend, else with the war.
   * Onto an ally's ground the ring asks whether to station the forces there or give them away. An army
   * that must sail and has no ships where it stands is refused before it is ordered.
   */
  private dropAt(group: Group, to: number, site: Place | null, share: number): Drop | null {
    const w = this.sim.world, g = w.geo, s = w.state, p = this.sim.player, O = g.owners.length;
    const size = ` · ${share < 1 ? `${Math.round(share * 100)}%, ` : 'all '}${fmt(share * group.total)} ${ARM_WORD[group.arm]}`;
    const cancel: RingItem = { label: 'Cancel', run: () => undefined };
    const asks = (items: RingItem[]) => (px: number, py: number) => this.showRing(px, py, items);
    const rockets = this.rockets(group, share), salvo = ` · ${fmt(rockets)} missiles a day`;
    if (site) {
      const holder = s.holder[site.site.region], atWar = s.stance[p * O + holder] === STANCE.war;
      // Rocket forces and a carrier's wing never rebase: onto a friendly base they act on its region.
      const based = rockets > 0 || (group.arm === 'air' && group.forms.length > 0 && group.forms.every((i) => s.forms.arm[i] === FORCE.ships));
      if (based && (holder === p || s.stance[p * O + holder] === STANCE.ally)) return this.dropAt(group, site.site.region, null, share);
      if (holder === p || s.stance[p * O + holder] === STANCE.ally) {
        const at = site.site.region, from = group.regions.filter((r) => r !== at);
        if (!from.length) return null;
        const lift = this.planFor(group, from, at, share);
        if (!lift.ok) return { tag: cap(lift.refusal), war: false, drop: () => this.say(`Cannot rebase to ${site.site.name}: ${lift.refusal}.`) };
        return { tag: `Rebase to ${site.site.name}${size}${lift.text}`, war: false, drop: () => this.send('move', group, from, at, 'air', share) };
      }
      const strike = () => this.strikeSite(group, site, share);
      return {
        tag: `${rockets > 0 ? 'Fire on' : 'Strike'} ${site.site.name}${rockets > 0 ? salvo : size}${atWar ? '' : ' · means war'}`, war: !atWar,
        drop: atWar ? strike : asks([{ label: `${rockets > 0 ? 'Fire on' : 'Strike'} ${site.site.name} (war with ${g.owners[holder].the})`, danger: true, run: strike }, cancel]),
      };
    }
    if (to < 0 || group.regions.every((r) => r === to)) return null;
    const from = group.regions.filter((r) => r !== to);
    const holder = s.holder[to], name = g.regions[to].name;
    const stance = holder >= 0 ? s.stance[p * O + holder] : STANCE.peace;
    const nation = g.owners[holder]?.the ?? '', whose = g.owners[holder]?.whose ?? '';
    const part = share < 1 ? `${Math.round(share * 100)}% of ` : '';
    const give: RingItem = { label: `Give ${part}these forces to ${nation}`, run: () => this.send('give', group, from, to, group.arm, share) };
    const foreign = holder >= 0 && holder !== p;
    const ally = foreign && stance === STANCE.ally;
    // Rocket forces fire on hostile ground, and on enemies seen anywhere else.
    if (rockets > 0 && ((foreign && !ally) || strikesAt(w, this.sim.tally, p, to))) {
      const fire = () => this.fly(group, from, to, share);
      return !foreign || ally || stance === STANCE.war ? { tag: `Fire on ${name}${salvo}`, war: false, drop: fire }
        : { tag: `Fire on ${name}${salvo} · means war`, war: true, drop: asks([{ label: `Fire on ${name} (war with ${nation})`, danger: true, run: fire }, cancel]) };
    }
    // Onto ships of a nation at peace seen at sea, the ring offers the attack, which means war.
    const rival = holder < 0 && (group.arm === 'air' || group.arm === 'fleet') ? this.shipsAt(to) : -1;
    if (rival >= 0) {
      const them = g.owners[rival].the, theirs = g.owners[rival].whose, verb = group.arm === 'air' ? 'Cover' : 'Move to';
      const stay: RingItem = { label: `${verb} ${name}`, run: () => (group.arm === 'air' ? this.fly(group, from, to, share) : this.send('move', group, from, to, group.arm, share)) };
      const attack: RingItem = { label: `Attack ${theirs} ships (war with ${them})`, danger: true, run: () => this.attack(group, from, to, share, rival) };
      return { tag: `${verb} ${name} or attack ${theirs} ships${size}`, war: false, drop: asks([stay, attack, cancel]) };
    }
    // A wing onto its own side's ground or the sea covers the sky there, unless it has seen enemies there to strike.
    if (group.arm === 'air' && (!foreign || ally) && !strikesAt(w, this.sim.tally, p, to)) {
      return { tag: `Cover ${name}${size}`, war: false, drop: () => this.fly(group, from, to, share) };
    }
    const hostileAtSea = holder < 0 && group.arm === 'air';
    // A fleet onto a foreign coast blockades and a wing onto hostile ground strikes: neither travels a plan.
    const lift = ally || (!foreign && !hostileAtSea) || group.arm === 'army' ? this.planFor(group, from, to, share) : null;
    const lifted = lift?.ok ? lift.text : '';
    if (ally) {
      return { tag: `Station at ${name} or give${size}${lifted}`, war: false, drop: asks([{ label: `Move to ${name}`, run: () => this.send('move', group, from, to, group.arm, share) }, give, cancel]) };
    }
    if (!foreign && !hostileAtSea) {
      if (lift && !lift.ok) return { tag: cap(lift.refusal), war: false, drop: () => this.say(`Cannot move to ${name}: ${lift.refusal}.`) };
      const move = () => this.send('move', group, from, to, group.arm, share);
      // A worn force onto quiet ground of its side may rest there instead, and come back once ready. A
      // force a step under REST_BACK from drift is not worn, and its march stays one drop.
      const ready = this.readinessOf(group);
      if (ready < REST_BACK - 0.1 && !restRefusal(w, this.sim.tally, p, to)) {
        const rest: RingItem = { label: `Rest at ${name} until ${Math.round(REST_BACK * 100)}% ready, then back`, run: () => this.send('move', group, from, to, group.arm, share, true) };
        return { tag: `Move to or rest at ${name} · ${Math.round(ready * 100)}% ready${size}${lifted}`, war: false, drop: asks([{ label: `Move to ${name}`, run: move }, rest, cancel]) };
      }
      return { tag: `Move to ${name}${size}${lifted}`, war: false, drop: move };
    }
    const act: RingItem = group.arm === 'fleet' ? { label: `Blockade ${whose} coast`, run: () => this.blockade(group, from, to, share) }
      : group.arm === 'air' ? { label: `Strike ${name}`, run: () => this.fly(group, from, to, share) }
        : { label: `Take ${name}`, run: () => this.send('take', group, from, to, 'army', share) };
    const friend = !hostileAtSea && stance !== STANCE.war && this.friendOf(holder);
    if (lift && !lift.ok) return { tag: cap(lift.refusal), war: false, drop: () => this.say(`Cannot ${friend ? 'give' : 'take'} ${name}: ${lift.refusal}.`) };
    if (hostileAtSea || stance === STANCE.war) return { tag: `${act.label}${size}${lifted}`, war: false, drop: act.run };
    const war: RingItem = { label: `${act.label} (war with ${nation}${group.arm === 'fleet' ? this.escortsIn(holder) : ''})`, danger: true, run: act.run };
    // A wing onto a nation at peace may only look: a pair of its aircraft over the place for a day, under its air defence.
    if (group.arm === 'air' && !friend) {
      const look: RingItem = { label: `Look over ${name} (not war)`, run: () => this.look(group, from, to) };
      return { tag: `Look over or strike ${name}${size} · ${this.lookWords(to)}`, war: false, drop: asks([look, war, cancel]) };
    }
    if (group.arm === 'fleet' && !friend) {
      const quarantine: RingItem = { label: `Quarantine ${whose} energy (not war)`, run: () => this.blockade(group, from, to, share, true) };
      return { tag: `Quarantine or blockade ${whose} coast${size}`, war: false, drop: asks([quarantine, war, cancel]) };
    }
    return friend
      ? { tag: `Give to ${nation}${size}${lifted}`, war: false, drop: asks([give, war, cancel]) }
      : { tag: `${act.label}${size}${lifted} · means war`, war: true, drop: asks([war, give, cancel]) };
  }

  /** The nation at peace with the player's, neither an ally nor itself, whose ships the player sees most of at sea zone z, or -1. */
  private shipsAt(z: number): number {
    const w = this.sim.world, g = w.geo, s = w.state, p = this.sim.player, O = g.owners.length;
    let best = -1, most = 0;
    for (let x = 0; x < O; x++) {
      if (x === p || s.stance[p * O + x] !== STANCE.peace) continue;
      const n = believed(w, this.sim.tally, p, z, x, TALLY.sailors);
      if (n >= 1 && n > most) { most = n; best = x; }
    }
    return best;
  }

  /** The readiness of a group's own formations, weighed by their people; 1 for a group with none named. */
  private readinessOf(group: Group): number {
    const g = this.sim.world.geo, s = this.sim.world.state;
    let people = 0, ready = 0;
    for (const i of group.forms) { const n = peopleOf(g, s, i); people += n; ready += n * s.forms.readiness[i]; }
    return people > 0 ? ready / people : 1;
  }

  /** How the player's nation last saw a place, for a look's tag: when, how close the count. */
  private lookWords(r: number): string {
    const s = this.sim.world.state, look = lastLook(this.sim.world, this.sim.player, r);
    if (look.how === LOOK.none) return 'never seen';
    const age = s.day - look.day;
    return `${age <= 1 ? 'seen today' : `last seen ${age} days ago`}, counts within ${Math.round(ERROR[look.how] * 100)}%`;
  }

  private look(group: Group, from: number[], to: number) {
    const name = this.sim.world.geo.regions[to].name;
    const { sent, reason, note } = this.orders(from.slice(0, 1).map((r) => ({ verb: 'fly', forms: this.refsAt(group, r, 'flying', 1), to, look: true })));
    this.say(sent ? `Looking over ${name}: ${note}.` : `Cannot look over ${name}: ${reason}.`);
    this.dirty = true;
  }

  private attack(group: Group, from: number[], zone: number, share: number, x: number) {
    const g = this.sim.world.geo, arm = group.arm === 'air' ? 'flying' : 'fleet';
    const { sent, reason, note } = this.orders(from.map((r): Act => (arm === 'flying' ? { verb: 'fly', forms: this.refsAt(group, r, arm, share), to: zone, attack: x } : { verb: 'move', forms: this.refsAt(group, r, arm, share), to: zone, attack: x })));
    this.say(sent ? `Attacking ${g.owners[x].whose} ships at ${g.regions[zone].name}: ${note}.` : `Cannot attack: ${reason}.`);
    this.seen = sight(this.sim.world, this.sim.tally, this.sim.player);
    this.dirty = true;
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
    let first = Infinity, last = -Infinity, beach = -1, port = -1, berths = 0, perDay = 0, refusal = '', bound = '', stuck = 0;
    const screened: number[] = [], taken = new Set<number>();
    let screen = 0;
    for (const r of this.liftFirst(from)) {
      const pl = plan(w, P, this.sim.intents, p, this.refsAt(group, r, group.arm, share), to, taken);
      if ('refusal' in pl) { refusal ||= pl.refusal; stuck++; continue; }
      for (const x of pl.lift) taken.add(x.slot);
      if (pl.arrival.last > last) bound = pl.arrival.bound;
      first = Math.min(first, pl.arrival.first);
      last = Math.max(last, pl.arrival.last);
      if (beach < 0) beach = pl.beach;
      if (port < 0 && pl.port !== pl.from) port = pl.port;
      berths += pl.berths;
      perDay += pl.liftPerDay;
      for (const x of pl.screens) { screened.push(x.region); screen += x.people; }
    }
    if (!Number.isFinite(first)) return { ok: false, refusal };
    const day = (d: number) => dateOf(d).replace(/ \d{4}$/, '');
    const when = first === last ? day(first) : `first ${day(first)}, last ${day(last)}`;
    const pace = { march: '', road: ', the roads set the pace', beach: ', the beach sets the pace', lift: ', the lift sets the pace', season: ', the seas set the pace' }[bound as Bound] ?? '';
    const where = beach < 0 ? ` · arrives ${when}${pace}` : beach === to ? ` · ashore ${when}${pace}` : ` · lands at ${g.regions[beach].name}, in ${g.regions[to].name} ${when}${pace}`;
    const short = berths > 0 ? ` · ${port >= 0 ? `sails from ${g.regions[port].name}, ` : ''}${fmt(berths)} berths land ${fmt(perDay)} a day` : '';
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
    const s = this.sim.world.state, f = s.forms, own = group.forms.filter((i) => f.region[i] === r && armSends(s, arm, i));
    if (!own.length) return this.sim.pick(this.sim.player, r, arm, share);
    return share >= 1 ? own.map((i) => ({ slot: i, gen: f.gen[i] })) : pickForms(this.sim.world, this.sim.intents, this.sim.player, r, arm, share, own);
  }

  private strikeSite(group: Group, place: Place, share: number) {
    const arm = group.arm === 'air' ? 'flying' : 'army', who = arm === 'flying' ? 'Air wings striking' : 'Rocket forces firing on';
    const { sent, reason, note } = this.orders(group.regions.map((r) => ({ verb: 'fly', forms: this.refsAt(group, r, arm, share), to: place.site.region, site: place.siteId })));
    this.say(sent ? `${who} ${place.site.name} every day${note ? `: ${note}` : ''}.` : `Cannot strike ${place.site.name}: ${reason}.`);
    this.dirty = true;
  }

  /** Issues one drag's orders, one per region of the dragged group. Returns how many were taken, the first refusal and the first note. */
  private orders(acts: readonly Act[]): { sent: number; reason: string; note: string } {
    let sent = 0, reason = '', note = '';
    for (const act of acts) {
      const res = this.will(act);
      if (res.ok) { sent++; note ||= res.note; } else reason ||= res.reason;
    }
    return { sent, reason, note };
  }

  /** The wings fly to a place every day: over hostile ground or enemies they strike it, anywhere else they cover its sky. */
  private fly(group: Group, from: number[], to: number, share: number) {
    const name = this.sim.world.geo.regions[to].name, covers = !this.foreignTo(to) && !strikesAt(this.sim.world, this.sim.tally, this.sim.player, to);
    const arm = group.arm === 'air' ? 'flying' : 'army', who = arm === 'flying' ? `Air wings ${covers ? 'covering' : 'striking'}` : 'Rocket forces firing on';
    const { sent, reason, note } = this.orders(from.map((r) => ({ verb: 'fly', forms: this.refsAt(group, r, arm, share), to })));
    const said = note.replace(/^covering [^,]*(, )?/, '');
    this.say(sent ? `${who} ${name} every day${said ? `: ${said}` : ''}.` : `Cannot ${covers ? 'cover' : 'strike'} ${name}: ${reason}.`);
    this.dirty = true;
  }

  /** Held by a nation that is neither the player's nor an ally. */
  private foreignTo(r: number): boolean {
    const s = this.sim.world.state, p = this.sim.player, h = s.holder[r];
    return h >= 0 && h !== p && s.stance[p * this.sim.world.geo.owners.length + h] !== STANCE.ally;
  }

  /** The nations whose ships the player sees standing in b's waters, b's own aside, as the ring's fact: a blockade would fight them there. */
  private escortsIn(b: number): string {
    const w = this.sim.world, g = w.geo, p = this.sim.player;
    const there = g.owners.map((_, x) => x).filter((x) => x !== b && x !== p && watersOf(g)[b].some((z) => believed(w, this.sim.tally, p, z, x, TALLY.sailors) >= 1));
    return there.length ? `; ${there.map((x) => g.owners[x].the).join(' and ')} ${there.length > 1 ? 'have' : 'has'} ships in ${g.owners[b].whose} waters` : '';
  }

  private blockade(group: Group, from: number[], coast: number, share: number, quarantine = false) {
    const g = this.sim.world.geo, verb = quarantine ? 'quarantine' : 'blockade';
    const { sent, reason, note } = this.orders([{ verb: 'blockade', forms: from.flatMap((r) => this.refsAt(group, r, 'fleet', share)), coast, ...(quarantine && { quarantine }) }]);
    this.say(sent ? `Fleet sailing to ${verb} ${g.owners[this.sim.world.state.holder[coast]].the}: ${note}.` : `Cannot ${verb}: ${reason}.`);
    this.dirty = true;
  }

  /** One order per region of the dragged group, naming its formations there; what it says names how many set off. */
  /** A drag's places, those standing with the most troop berths first: they sail on their own ships, and the rest march to the ships still free. */
  private liftFirst(from: readonly number[]): number[] {
    const lift = (r: number) => berthsAt(this.sim.world.geo, this.sim.world.state, this.sim.tally, this.sim.player, r);
    return [...from].sort((a, b) => lift(b) - lift(a));
  }

  private send(verb: 'move' | 'take' | 'give', group: Group, from: number[], to: number, arm: Arm = 'all', share = 1, rest = false) {
    const g = this.sim.world.geo;
    const acts = this.liftFirst(from).map((r): Act => ({ verb, forms: this.refsAt(group, r, arm, share), to, ...(rest && { rest: true as const }) }));
    const { sent, reason, note } = this.orders(acts);
    const left = sent < from.length ? ` ${from.length - sent} of ${from.length} places could not go: ${reason}.` : '';
    const doing = rest ? 'Resting at' : { move: 'Moving to', take: 'Taking', give: 'Sending a gift to' }[verb];
    this.say(sent ? `${doing} ${g.regions[to].name}${note ? `: ${note}` : ''}.${left}` : `Cannot ${verb} ${g.regions[to].name}: ${reason}.`);
    this.seen = sight(this.sim.world, this.sim.tally, this.sim.player);
    this.dirty = true;
  }

  /**
   * What letting a chip or a hand row go over a region does: the flag sets the aim; the treasury builds
   * on the player's own district (the kind picked by keys 1 to 7) or is a gift to another nation; the
   * reservists raise a battalion in a town of the player's own; a statecraft chip threatens, or bans one
   * good (or boycotts) toggled. The tag says it before the drop and after.
   */
  private craftDrop(at: number, what: Craft | HandDrag): { tag: string; ok: boolean; run: () => void } {
    const g = this.sim.world.geo, s = this.sim.world.state, p = this.sim.player, O = g.owners.length, b = s.holder[at];
    const place = g.regions[at].name;
    if (what === 'reservists') {
      const refusal = raiseRefusal(g, s, this.sim.params, p, at, BATTALION);
      if (refusal) return { tag: `Cannot raise a battalion here: ${refusal}`, ok: false, run: () => {} };
      const P = this.sim.params;
      return {
        tag: `Raise a battalion of ${fmt(BATTALION)} reservists at ${place} · ${P.raiseDays} days · $${fmt(BATTALION * P.reservistCostUsd)} from the treasury`, ok: true,
        run: () => { const res = this.will({ verb: 'raise', at, people: BATTALION }); this.say(res.ok ? `Raising the ${place} Reserve Battalion: ${res.note}.` : `Cannot raise a battalion at ${place}: ${res.reason}.`); this.dirty = true; },
      };
    }
    if (what === 'treasury' && b === p) {
      const kind = BUILD_KINDS[this.buildKind], refusal = buildRefusal(g, s, p, at, kind), keys = 'keys 1 to 7 pick what';
      if (refusal) return { tag: `Cannot build ${aBuild(kind)} here: ${refusal} · ${keys}`, ok: false, run: () => {} };
      const { cost, time } = buildTerms(kind);
      return { tag: `Build ${aBuild(kind)} at ${place} · ${cost}, ${time} · ${keys}`, ok: true, run: () => this.build(at, kind) };
    }
    if (what === 'aim') {
      const verb = b === p ? 'protect' : 'take', place = g.regions[at].name;
      const refusal = aimRefusal(this.sim.world, p, verb, at);
      const aim = () => { const res = this.will({ verb: 'aim', aim: verb, at }); if (!res.ok) this.say(`Cannot aim at ${place}: ${res.reason}.`); this.dirty = true; };
      // Onto a district of its own the flag can also send its people away, ahead of a battle.
      if (b === p && g.regions[at].kind === 'land') {
        const on = s.evacuating[at] !== p, n = fmt(peopleIn(s, at));
        const evac = () => { const res = this.will({ verb: 'evacuate', at, on }); this.say(res.ok ? `${on ? 'Evacuating' : 'No longer evacuating'} ${place}: ${res.note}.` : `Cannot evacuate ${place}: ${res.reason}.`); this.renderPanel(); this.dirty = true; };
        const items: { label: string; danger?: boolean; run: () => void }[] = [{ label: on ? `Evacuate ${place} (${n} people)` : `Let ${place}'s people stay`, run: evac }, { label: 'Cancel', run: () => undefined }];
        if (!refusal) items.unshift({ label: `Aim to protect ${place}`, run: aim });
        return { tag: `${refusal ? (on ? 'Evacuate' : 'Stop evacuating') : `Aim to protect or ${on ? 'evacuate' : 'stop evacuating'}`} ${place}`, ok: true, run: () => this.showRing(this.point.x, this.point.y, items) };
      }
      if (refusal) return { tag: `No aim here: ${refusal}`, ok: false, run: () => {} };
      return { tag: `Aim to ${verb} ${place}`, ok: true, run: aim };
    }
    if (b < 0 || b === p) return { tag: what === 'treasury' ? 'Drop on your own land to build, or on another nation to give' : 'Drop on another nation', ok: false, run: () => {} };
    const name = g.owners[b].the;
    if (what === 'threat') {
      const on = s.footing[p * O + b] !== FOOTING.threat, footing = on ? FOOTING.threat : g.floor[p * O + b] as Footing;
      const act = () => { const res = this.will({ verb: 'footing', toward: b, footing, why: WHY.nuclear }); this.say(res.ok ? `You ${res.note.replace(/^threatens/, 'threaten').replace(/^withdraws its/, 'withdraw your')}.` : `Cannot threaten ${name}: ${res.reason}.`); this.renderPanel(); this.dirty = true; };
      if (!on) return { tag: `Withdraw your nuclear threat against ${name}`, ok: true, run: act };
      return {
        tag: `Threaten ${name} with nuclear use · its people and its backers back the war less · every people thinks less of you · no bomb falls`, ok: true,
        run: () => this.showRing(this.point.x, this.point.y, [{ label: `Threaten ${name} with nuclear use`, danger: true, run: act }, { label: 'Cancel', run: () => undefined }]),
      };
    }
    if (what === 'treasury') {
      const usd = STATECRAFT.giftShare.value * gdp0(g, p);
      return {
        tag: `Give ${name} $${fmt(usd)} from your treasury`, ok: true,
        run: () => { const res = this.will({ verb: 'aid', to: b, usd }); this.say(res.ok ? `Gave ${name} $${fmt(usd)}: ${res.note}.` : `Cannot give ${name} money: ${res.reason}.`); this.renderPanel(); },
      };
    }
    const k = Number(what.slice(4)), on = !s.ban[banAt(O, p, b, k)];
    const thing = k === BOYCOTT ? g.owners[b].whose + ' goods' : GOOD_DEFS[k].name.toLowerCase();
    const tag = k === BOYCOTT ? `${on ? 'Boycott' : 'Buy again'} ${thing}` : on ? `Stop selling ${name} ${thing}` : `Sell ${name} ${thing} again`;
    return {
      tag, ok: true,
      run: () => { const res = this.will({ verb: 'ban', with: b, good: k, on }); this.say(res.ok ? `${tag}: ${res.note}.` : `Cannot change trade with ${name}: ${res.reason}.`); this.renderPanel(); },
    };
  }

  private build(at: number, what: BuildKind) {
    const name = this.sim.world.geo.regions[at].name;
    const res = this.will({ verb: 'build', at, what });
    this.say(res.ok ? `Building ${aBuild(what)} at ${name}: ${res.note}.` : `Cannot build ${aBuild(what)} at ${name}: ${res.reason}.`);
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

  /** What an act did, held for 3 seconds on the drag tag where the pointer let go. */
  private say(text: string) {
    this.said = { text, x: this.point.x, y: this.point.y, until: performance.now() + SAID_MS };
    this.heard.push(text);
  }

  // ------------------------------------------------------------ clock

  private frame = (now: number) => {
    const t0 = performance.now();
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    this.t += dt * motionRate(this.speed);
    if (this.speed > 0) {
      // Days run one at a time while they fit the frame's budget, so a slow day lowers the clock's
      // pace instead of the frame rate. Days left over wait for the next frame, a quarter second at most.
      const speed = this.speed;
      this.carry = Math.min(this.carry + dt * speed, Math.max(1, speed * 0.25));
      let ran = 0;
      while (this.carry >= 1 && this.speed === speed && (ran === 0 || performance.now() - t0 < SIM_BUDGET_MS)) {
        this.carry -= 1;
        ran++;
        this.advanceDay();
      }
      if (this.speed !== speed) this.carry %= 1;
      if (ran > 0) {
        this.advanced();
        this.seen = sight(this.sim.world, this.sim.tally, this.sim.player);
        this.dirty = true;
        this.renderPanel();
      }
    }
    this.flying(dt);
    if (this.dirty) this.renderBase();
    this.fronts.update(this.sim, this.sim.report(), this.seen, dt);
    this.flows.update(this.sim, this.sim.report(), this.seen, this.shapes.centre);
    this.renderOverlay();
    if (this.work.push(performance.now() - t0) > 2000) this.work.shift();
    requestAnimationFrame(this.frame);
  };

  private advanceDay() {
    this.handBefore = this.sim.player >= 0 ? handOf(this.sim) : null;
    for (const rep of this.sim.advance(1)) this.notice(rep);
  }

  /** The day's flashes and fronts; new chronicle lines are heard, and a momentous one slows the clock to a day a second. */
  private notice(rep: DayReport) {
    this.memory.record(this.sim, rep, this.seen);
    this.fronts.record(this.sim, rep, this.seen);
    this.flashes.record(rep, this.seen, this.sim.player, (to, site) => (site >= 0 ? project(this.sim.world.geo.sites[site].lon, this.sim.world.geo.sites[site].lat) : this.shapes.centre[to]), this.t);
    this.hear();
  }

  /** Chronicle lines written since the last told one: each is heard, and a momentous one slows a fast clock. */
  private hear() {
    const lines = this.sim.world.state.chronicle.lines;
    const fresh = lines.slice(this.lastLine ? lines.lastIndexOf(this.lastLine) + 1 : 0);
    if (!fresh.length) return;
    this.lastLine = lines[lines.length - 1];
    this.heard.push(...fresh.map((l) => l.text));
    if (fresh.some((l) => l.big) && this.speed > 1) this.setSpeed(1);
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
    document.getElementById('window')!.textContent = season.window;
    const backs = document.getElementById('backs')!, p = this.sim.player;
    const share = p >= 0 ? national(g, s, p, KIND.backing) : 0;
    backs.textContent = p >= 0 ? `${Math.round(share * 100)}% back you` : '';
    backs.className = p >= 0 && share < this.sim.params.protestLine ? 'bad' : '';
    this.renderAim();
    this.renderHand();
    this.renderOffers();
    this.renderBattles();
    this.renderChronicle();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.coastLayer(), 0, 0);
    ctx.setTransform(this.k * dpr, 0, 0, this.k * dpr, this.tx * dpr, this.ty * dpr);
    const px = 1 / this.k;
    this.skyDrawn = skyHeld(this.sim);
    drawSky(ctx, this.wash, this.sim, this.shapes, this.skyDrawn);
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
    const t0 = performance.now(), dark = this.drawBuilt(ctx, this.k, this.viewBox());
    this.cityDrawn = { share: cityShare(this.k), dark, ms: performance.now() - t0 };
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

  /**
   * Built-up land at scale k inside `box` (world x0, y0, x1, y1), clipped to the land there rather than
   * to every outline, which costs more than the layer. Returns the districts drawn dark.
   */
  private drawBuilt(ctx: CanvasRenderingContext2D, k: number, box: readonly [number, number, number, number]): number[] {
    if (cityShare(k) <= 0) return [];
    const g = this.sim.world.geo, land = new Path2D(), inBox = new Set<number>();
    for (const r of g.regions) {
      const [x0, y0, x1, y1] = this.shapes.bounds[r.id];
      if (r.kind === 'sea' || x1 < box[0] || x0 > box[2] || y1 < box[1] || y0 > box[3]) continue;
      land.addPath(this.shapes.paths[r.id]);
      inBox.add(r.id);
    }
    const dark = this.marksToday().filter((m) => m.kind === 'blackout' && inBox.has(m.region)).map((m) => m.region);
    drawUrban(ctx, this.urban, k, box, land, dark.map((r) => this.shapes.paths[r]));
    return dark;
  }

  /** The day's marks as the player's nation knows them, gathered once a day. */
  private marksToday(): Mark[] {
    const key = `${this.sim.world.state.day}|${this.sim.player}`;
    if (key !== this.dayMarks.key) this.dayMarks = { key, marks: gatherMarks(this.sim, this.seen, this.memory, (r) => this.towns.get(r) ?? this.sim.world.geo.regions[r].name) };
    return this.dayMarks.marks;
  }

  /** A district's lights and people leaving it, as today's marks show them. */
  private newsAt(r: number): PlaceNews {
    const marks = this.marksToday();
    const leaving = marks.find((m) => m.kind === 'flight' && m.region === r)?.text ?? '';
    return { dark: marks.some((m) => m.kind === 'blackout' && m.region === r), leaving };
  }

  /** The largest city shown in each district: where its marks stand. */
  private citiesShown(): Map<number, Place> {
    const out = new Map<number, Place>();
    for (const p of this.shown) {
      if (p.kind !== 'city') continue;
      const had = out.get(p.site.region);
      if (!had || (p.site.kind === 'city' && had.site.kind === 'city' && p.site.population > had.site.population)) out.set(p.site.region, p);
    }
    return out;
  }

  /** What an air or rocket token of the player's side is flying today, in words: "covering the Taiwan Strait off Xiamen", "striking Taipei", "firing on Hsinchu Air Base", or ''. */
  private mission(b: Group): string {
    if (!this.flies(b)) return '';
    const w = this.sim.world, g = w.geo, it = this.sim.intents.find((x) => x.verb === 'fly' && x.status === 'flying' && x.owner === b.owner && x.forms.some((i) => b.forms.includes(i)));
    if (!it) return '';
    const at = it.site >= 0 ? g.sites[it.site].name : `${g.regions[it.path[1]].kind === 'sea' ? 'the ' : ''}${g.regions[it.path[1]].name}`;
    return `${isSalvo(w.state, it) ? 'firing on' : it.site >= 0 || strikesAt(w, this.sim.tally, it.owner, it.path[1]) ? 'striking' : 'covering'} ${at}`;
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
    const key = `${w.state.day}|${this.sim.player}`;
    if (key !== this.intel.key) this.intel = { key, brackets: intelBrackets(this.sim), footing: footingWords(this.sim) };
    this.bracketsDrawn = this.intel.brackets;
    const bracketed = drawBrackets(ctx, this.bracketsDrawn, this.shapes, g.owners.map((o) => o.iso), px);
    this.cordonsDrawn = cordons(this.sim, this.shapes);
    drawCordons(ctx, this.cordonsDrawn, g.owners.map((o) => o.iso), px);
    this.frontsDrawn = this.fronts.draw(ctx, this.k, this.t);
    this.flows.draw(ctx, this.t, this.k, { x0, y0, x1, y1 });
    ({ sailing: this.shipsDrawn, waiting: this.shipsWaiting } = drawShipping(ctx, this.shipping, this.flows.sailing, this.flows.block, this.t, px, { x0, y0, x1, y1 }, lit));
    const lanes = drawWar(ctx, this.sim, rep, this.seen, this.shipping, this.flows.block, px);
    this.pencilDrawn = pencilOf(this.sim, this.shapes.centre, new Map(this.convoys.map((c) => [c.id, [c.x, c.y] as const])));
    const orders = drawRoutes(ctx, this.pencilDrawn, px);
    const building = (p: Place) => p.siteId >= 0 && workSeen(w, this.sim.player, p.siteId) < DONE;
    // Cities lie under the tokens; ports, plants and bases sit on top of them, so a base under its own
    // air wing still shows and can be pressed.
    const condition = (id: number) => siteSeen(w, this.sim.player, id);
    const standing = this.shown.filter((p) => !building(p));
    drawPlaces(ctx, standing.filter((p) => p.kind === 'city'), px, condition, pl?.kind === 'city' ? pl : null);
    this.drawWorks(ctx, this.shown.filter(building), px);
    const view = { k: this.k, tx: this.tx, ty: this.ty }, cities = this.citiesShown();
    this.marksDrawn = placeMarks(g, this.marksToday(), this.k, (r) => { const c = cities.get(r); return c ? [c.x, c.y] : null; }, this.shapes.centre);
    const marked = drawUnder(ctx, this.marksDrawn, view, (r) => cities.get(r)?.radius ?? 3, this.t);
    const voices = this.voicesDrawn = layoutVoices(ctx, this.marksDrawn, view, mapRight());
    const stamped = this.marksDrawn.filter((m) => m.kind === 'stamp' || m.kind === 'order').map((m) => ({ kind: 'stamp' as const, text: m.text, x: m.x * this.k + this.tx, y: m.y * this.k + this.ty, seed: m.region, day: m.day }));
    const pencilled = this.k < PENCIL_WORDS_K ? [] : this.pencilDrawn.written.map((w) => {
      const [x, y] = this.shapes.centre[w.region];
      return { kind: w.kind, text: w.text, x: x * this.k + this.tx, y: y * this.k + this.ty, seed: w.region };
    });
    this.wordsDrawn = layoutWords(ctx, [...stamped, ...pencilled, ...markWords(this.marksDrawn, view)], this.groups.map(tokenBox));
    // A raid's arcs show for its selected target, or for a selected formation it flies from or strikes.
    const sel = this.selected, raids = gatherRaids(this.sim, this.seen, this.shapes.centre);
    const picked = (r: Raid) => r.target === sel || (!!u && (u.regions.includes(r.target) || (u.arm === 'air' && r.byOwner.has(u.owner) && u.regions.some((x) => r.from.has(x)))));
    const flown = drawRaids(ctx, this.sim, raids, this.shapes.centre, this.k, this.t, picked);
    this.linesDrawn = { raids: flown.arcs, lanes, routes: [...lit].filter((id) => this.shipping.lanes[id]).length, orders };
    this.orbits = raids.filter((r) => r.cover).map((r) => ({ at: orbitAt(r, px), target: r.target, owner: [...r.byOwner.keys()][0], planes: r.planes }));
    this.flashesDrawn = this.flashes.draw(ctx, this.t, px);
    this.raidMarks = markRaids(raids, this.k, picked);
    const hovered = this.pointer && !this.drag ? this.groupAt(...this.pointer) : null;
    const named = namedGroups(this.groups, { player: this.sim.player, k: this.k, aim: this.aimPoint(), selected: selGroup ?? null, hovered, fighting: this.fighting() });
    const notes = new Map(this.intel.footing.map((f) => [g.capital[f.owner], { text: f.word, colour: OWNER_INK[g.owners[f.owner].iso] ?? INK.ink2 }]));
    ({ named: this.named, noted: this.footingDrawn } = drawLabels(ctx, g, this.shapes.centre, this.k, this.groups, named, hovered, this.shown, [...marked, ...bracketed, ...this.wordsDrawn.map((w) => w.box), ...voices.map((v) => v.box), ...this.raidMarks.map((m) => markBox(m.x * this.k + this.tx, m.y * this.k + this.ty))], (b) => this.mission(b), notes));
    drawBadges(ctx, w, this.groups, px, selGroup);
    drawPlaces(ctx, standing.filter((p) => p.kind !== 'city'), px, condition, pl?.kind === 'city' ? null : pl);
    drawRaidMarks(ctx, this.raidMarks);
    drawWords(ctx, this.wordsDrawn);
    drawVoices(ctx, voices);
    this.renderLens();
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
      pencilStroke(ctx, [[fx, fy], [hx, hy]], px * 1.4);
      const key = `${this.hover}|${site?.siteId ?? -1}|${this.drag.share}|${this.sim.world.state.day}|${this.drag.from.regions.join()}`;
      if (key !== this.tag.key) this.tag = { key, drop: this.dropAt(this.drag.from, this.hover, site, this.drag.share) };
      const drop = this.tag.drop;
      if (drop) this.pill(drop.tag, this.drag.x, this.drag.y, drop.war ? '#b23a26' : '#1d2933');
    }
    this.hoverLine = '';
    if (this.buildDrag?.moved) this.drawBuildDrag(ctx, px, this.buildDrag);
    else if (this.said && !this.drag?.moved && performance.now() < this.said.until) this.pill(this.said.text, this.said.x, this.said.y, '#1d2933');
    else if (this.pointer && !this.drag && !hovered && !inLens(this.lens, ...this.pointer)) {
      const place = this.placeAt(...this.pointer);
      if (place) {
        this.hoverLine = placeLine(this.sim, place, place.siteId >= 0 ? this.memory.struck.get(place.siteId) : undefined, this.newsAt(place.site.region));
        this.pill(this.hoverLine, place.x * this.k + this.tx, place.y * this.k + this.ty + place.radius + 6, '#1d2933');
      }
    }
  }

  /** The battle the margin's card shows, drawn close in at the map's bottom-left: land, coast, people, the front, pencil, places and tokens at the lens's scale. */
  private renderLens() {
    const w = this.sim.world, g = w.geo, p = this.sim.player;
    const lens = this.lens = lensFor(p >= 0 ? cardBattle(this.sim, this.battlePick) : null, this.shapes, { k: this.k, tx: this.tx, ty: this.ty }, mapRight(), innerHeight);
    this.lensPushes = [];
    if (!lens) return;
    const px = 1 / lens.k, view = { k: lens.k, tx: lens.tx, ty: lens.ty };
    const box: [number, number, number, number] = [(lens.cx - lens.r - lens.tx) * px, (lens.cy - lens.r - lens.ty) * px, (lens.cx + lens.r - lens.tx) * px, (lens.cy + lens.r - lens.ty) * px];
    const land = g.regions.filter((r) => {
      const [x0, y0, x1, y1] = this.shapes.bounds[r.id];
      return r.kind !== 'sea' && x1 >= box[0] && x0 <= box[2] && y1 >= box[1] && y0 <= box[3];
    });
    drawLens(this.ctx, lens, g.regions[lens.battle.region].name, (ctx) => {
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5 * px;
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      for (const r of land) ctx.stroke(this.shapes.paths[r.id]);
      for (const r of land) {
        ctx.fillStyle = regionFill(w, r.id);
        ctx.fill(this.shapes.paths[r.id]);
      }
      if (this.relief.naturalWidth) {
        const [x0, y0] = project(...RELIEF_NW), [x1, y1] = project(...RELIEF_SE);
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(this.relief, x0, y0, x1 - x0, y1 - y0);
        ctx.globalCompositeOperation = 'source-over';
      }
      this.drawBuilt(ctx, lens.k, box);
      ctx.lineWidth = 1.5 * px;
      ctx.strokeStyle = COAST;
      for (const r of land) ctx.stroke(this.shapes.paths[r.id]);
      ctx.lineWidth = 0.6 * px;
      ctx.strokeStyle = 'rgba(72,88,102,0.42)';
      ctx.setLineDash([2 * px, 1.6 * px]);
      for (const r of land) if (r.kind === 'land') ctx.stroke(this.shapes.paths[r.id]);
      ctx.setLineDash([]);
      drawDots(ctx, w, this.dots, 1.6 * px, 0, box);
      this.lensPushes = this.fronts.draw(ctx, lens.k, this.t).pushes.filter((x) => x.region === lens.battle.region);
      drawRoutes(ctx, this.pencilDrawn, px);
      const shown = placesShown(this.places, { ...view, w: innerWidth, h: innerHeight }).filter((pl) => Math.hypot(pl.x * lens.k + lens.tx - lens.cx, pl.y * lens.k + lens.ty - lens.cy) < lens.r);
      drawPlaces(ctx, shown, px, (id) => siteSeen(w, p, id));
      const tokens = groupForces(w, this.sim.tally, p, this.seen, this.shapes.centre, view, this.commands, this.anchors, this.convoys).filter((gr) => Math.hypot(gr.sx - lens.cx, gr.sy - lens.cy) < lens.r - gr.radius / 2);
      for (const gr of tokens) gr.radius *= LENS_TOKEN;
      drawBadges(ctx, w, tokens, px);
    });
  }

  /** Eases the view toward `to` over FLY_S: the map flies there rather than jumping. */
  private flyTo(to: { k: number; tx: number; ty: number }) {
    const at = (v: { k: number; tx: number; ty: number }): [number, number, number] => [Math.log(v.k), (mapRight() / 2 - v.tx) / v.k, (innerHeight / 2 - v.ty) / v.k];
    this.flight = { from: at({ k: this.k, tx: this.tx, ty: this.ty }), to: at(to), t: 0 };
  }

  private flying(dt: number) {
    const f = this.flight;
    if (!f) return;
    f.t = Math.min(1, f.t + dt / FLY_S);
    const e = f.t * f.t * (3 - 2 * f.t), [lk, x, y] = f.from.map((v, i) => v + (f.to[i] - v) * e);
    this.k = Math.exp(lk);
    this.tx = mapRight() / 2 - x * this.k;
    this.ty = innerHeight / 2 - y * this.k;
    this.bound();
    this.dirty = true;
    if (f.t >= 1) this.flight = null;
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

  /** A chip or a hand row on its way to the map: the district it would go to, what the treasury would build there, and what letting go does. */
  private drawBuildDrag(ctx: CanvasRenderingContext2D, px: number, d: NonNullable<Game['buildDrag']>) {
    const r = this.buildHover, drop = r >= 0 ? this.craftDrop(r, d.what) : null;
    if (drop?.ok) {
      ctx.fillStyle = 'rgba(29,41,51,0.12)';
      ctx.fill(this.shapes.paths[r]);
      ctx.strokeStyle = 'rgba(29,41,51,0.9)';
      ctx.lineWidth = 2 * px;
      ctx.stroke(this.shapes.paths[r]);
    }
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    if (d.what === 'treasury' && r >= 0 && this.sim.world.state.holder[r] === this.sim.player) {
      const st = BUILD_STYLE[BUILD_KINDS[this.buildKind]];
      ctx.fillStyle = st.colour;
      ctx.beginPath();
      ctx.arc(d.x, d.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ctx.strokeStyle = '#fff';
      drawGlyph(ctx, st.glyph, d.x, d.y, 6.5);
    }
    if (drop) this.pill(drop.tag, d.x, d.y, drop.ok ? '#1d2933' : '#6b7280');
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
    const fought = r >= 0 && this.sim.player >= 0 ? liveBattles(this.sim.world.state, this.sim.world.geo.owners.length, this.sim.player).find((b) => b.region === r) : undefined;
    if (fought) this.battlePick = fought.id;
    this.pickPlace = null;
    this.pickUnit = null;
    this.pickNation = false;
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

  /** The player's battles in the margin: one card with the two calls a commander makes during one, the rest a line each. */
  private renderBattles() {
    const el = document.getElementById('battles')!;
    const html = this.sim.player >= 0 ? battlesHtml(this.sim, this.battlePick) : '';
    if (html === this.battlesShown) return;
    this.battlesShown = html;
    el.hidden = !html;
    el.innerHTML = html;
    const g = this.sim.world.geo, s = this.sim.world.state, p = this.sim.player;
    const battle = (id: string | undefined) => s.battles.find((b) => b.id === Number(id))!;
    for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-zoom]')) b.addEventListener('click', () => this.centreOn(Number(b.dataset.zoom)));
    for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-pick]')) b.addEventListener('click', () => { this.battlePick = Number(b.dataset.pick); this.renderBattles(); });
    for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-commit]')) b.addEventListener('click', () => {
      const r = battle(b.dataset.commit).region, from = reservesFor(g, s, this.sim.tally, p, r);
      const verb = s.holder[r] === p ? 'move' : 'take';
      const sent = from.filter((v) => this.will({ verb, forms: this.sim.pick(p, v, 'army'), to: r }).ok);
      this.say(sent.length ? `Reserves from ${sent.map((v) => g.regions[v].name).join(', ')} march on ${g.regions[r].name}.` : `No reserves could set off for ${g.regions[r].name}.`);
      this.dirty = true;
    });
    for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-pullback]')) b.addEventListener('click', () => {
      const r = battle(b.dataset.pullback).region, out = wayOut(g, s, this.sim.tally, this.sim.params, r, p);
      const to = !out ? -1 : out.fleet < 0 ? out.to : homePort(this.sim.world, this.sim.intents, p, out.fleet);
      // Everyone of the player's in the fight goes, whatever order brought them there.
      const forms = formationsAt(s.forms, r, p, out && out.fleet >= 0 ? [FORCE.troops] : undefined).map((i) => ({ slot: i, gen: s.forms.gen[i] }));
      const res = to >= 0 ? this.will({ verb: 'move', forms, to }) : null;
      const doing = out && out.fleet >= 0 ? `Re-embarking at ${g.regions[r].name} onto ${formationName(g, s.forms, out.fleet)}, home to ${g.regions[to].name}` : `Falling back from ${g.regions[r].name} to ${g.regions[to]?.name}`;
      this.say(res?.ok ? `${doing}.` : `Cannot pull back from ${g.regions[r].name}${res && !res.ok ? `: ${res.reason}` : ''}.`);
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

  /** Keeps the mapped world, the relief's extent, covering the open map, so no edge of it shows and its east edge can be brought out from under the margin. */
  private bound() {
    const [x0, y0] = project(...RELIEF_NW), [x1, y1] = project(...RELIEF_SE);
    this.tx = Math.min(-x0 * this.k, Math.max(mapRight() - x1 * this.k, this.tx));
    this.ty = Math.min(-y0 * this.k, Math.max(innerHeight - y1 * this.k, this.ty));
  }

  /**
   * The chronicle under the clock: the first momentous line of the newest day that had one, in the
   * last few days, inked in as the headline, then the three newest lines, or every line once asked. A line clicked opens its
   * why-chain under it and brings its place to the middle of the map.
   */
  private renderChronicle() {
    const el = document.getElementById('chronicle')!, s = this.sim.world.state, lines = s.chronicle.lines;
    let head = -1;
    for (let i = lines.length - 1; i >= 0 && s.day - lines[i].day <= HEADLINE_DAYS; i--) if (lines[i].big) { head = i; break; }
    // Of one day's momentous lines the first leads: the day's words (a war, an entry, a threat) are told before what follows from them.
    for (let i = head - 1; i >= 0 && head >= 0 && lines[i].day === lines[head].day; i--) if (lines[i].big) head = i;
    const rest: number[] = [];
    for (let i = lines.length - 1; i >= 0 && (this.allLines || rest.length < CHRONICLE_LINES + 1); i--) if (i !== head) rest.push(i);
    const more = lines.length - (head >= 0 ? 1 : 0) - CHRONICLE_LINES;
    const shown = this.allLines ? rest : rest.slice(0, CHRONICLE_LINES);
    const line = (i: number, cls: string) => {
      const l = lines[i], open = l === this.openLine;
      const steps = open && l.why.length ? whyHtml(l.why.map((text) => ({ text }))) : '';
      return `<div class="${cls}${open ? ' open' : ''}" data-line="${i}"><span class="d">${shortDate(l.day)}</span> ${l.text}</div>${steps}`;
    };
    // The headline inks in once, when it first shows.
    const fresh = head >= 0 && lines[head] !== this.headShown;
    this.headShown = head >= 0 ? lines[head] : null;
    const html = (head >= 0 ? line(head, fresh ? 'headline fresh' : 'headline') : '') + shown.map((i) => line(i, 'line')).join('')
      + (more > 0 ? `<button class="more">${this.allLines ? 'Fewer' : `${more} more`}</button>` : '');
    if (html === this.chronicleShown) return;
    this.chronicleShown = html;
    el.innerHTML = html;
    el.hidden = !html;
    for (const row of el.querySelectorAll<HTMLElement>('[data-line]')) row.addEventListener('click', () => {
      const l = lines[Number(row.dataset.line)];
      this.openLine = this.openLine === l ? null : l;
      if (this.openLine && l.at >= 0) this.centreOn(l.at);
      this.renderChronicle();
    });
    el.querySelector('.more')?.addEventListener('click', () => { this.allLines = !this.allLines; this.renderChronicle(); });
  }

  /** The aim block at the margin's top: the flag in its nation's ink beside the aim and what stands in its way, or "No aim". */
  private renderAim() {
    const el = document.getElementById('aim')!, p = this.sim.player, g = this.sim.world.geo;
    const aim = p >= 0 ? aimOf(this.sim.world, p) : null;
    const html = p < 0 ? '' : aim ? aimHtml(this.sim, aim) : '<span class="none">No aim</span>';
    if (html === this.aimShown) return;
    this.aimShown = html;
    el.hidden = p < 0;
    document.getElementById('flag')!.innerHTML = p < 0 ? '' : flagSvg(OWNER_INK[g.owners[p].iso] ?? '#485866');
    const body = document.getElementById('aim-body')!;
    body.innerHTML = html;
    body.querySelector('.close')?.addEventListener('click', () => { this.will({ verb: 'aim', aim: null, at: -1 }); this.dirty = true; });
  }

  /** Each step of a national setting is a change order at its value, told on the tag. */
  private wireSteps(root: HTMLElement) {
    for (const el of root.querySelectorAll<HTMLButtonElement>('button[data-step]')) {
      el.addEventListener('click', () => {
        const k = Number(el.dataset.step), v = Number(el.dataset.value);
        this.will({ verb: 'change', setting: k, value: v });
        this.say(`${settingLabel(k, k === SETTING.militaryBudget ? v / (baseMilitary(this.sim, this.sim.player) || 1) : v)} from now on.`);
        this.renderPanel();
        this.renderHand();
      });
    }
  }

  /** What the nation holds, with the day's change; its name opens the nation card, and the treasury and reservists are picked up and dragged onto the map. */
  private renderHand() {
    const el = document.getElementById('hand')!;
    const html = this.sim.player >= 0 ? handHtml(this.sim, this.handBefore) : '';
    if (html === this.handShown) return;
    this.handShown = html;
    el.hidden = !html;
    el.innerHTML = html;
    el.querySelector('[data-nation]')?.addEventListener('click', () => {
      const open = !this.pickNation;
      this.select(-1);
      this.pickNation = open;
      this.renderPanel();
    });
    for (const row of el.querySelectorAll<HTMLElement>('[data-hand]')) {
      row.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.buildDrag = { what: row.dataset.hand as HandDrag, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
        document.body.classList.add('ordering');
      });
    }
    this.wireSteps(el);
  }

  /** Peace offered to the player, answered here. */
  private renderOffers() {
    const el = document.getElementById('offers')!;
    const html = this.sim.player >= 0 ? offersHtml(this.sim) : '';
    if (html === this.offersShown) return;
    this.offersShown = html;
    el.hidden = !html;
    el.innerHTML = html;
    for (const b of el.querySelectorAll<HTMLButtonElement>('button[data-peace]')) b.addEventListener('click', () => this.makePeace(Number(b.dataset.peace)));
  }

  private makePeace(b: number) {
    const res = this.will({ verb: 'peace', with: b });
    this.say(res.ok ? `${cap(res.note)}.` : `Cannot make peace: ${res.reason}.`);
    this.renderPanel();
    this.dirty = true;
  }

  private renderPanel() {
    const panel = document.getElementById('panel')!;
    const r = this.selected, u = this.pickUnit, shown = !panel.hidden;
    if (r < 0 && !u && !(this.pickNation && this.sim.player >= 0)) { panel.hidden = true; return; }
    panel.innerHTML = this.pickNation ? nationHtml(this.sim, this.whyFor) : u ? unitHtml(this.sim, u, OWNER_INK[this.sim.world.geo.owners[u.owner].iso] ?? '#6b7280')
      : this.pickPlace ? placeHtml(this.sim, this.pickPlace, this.sites.sources[this.pickPlace.site.src], lanesAt(this.sim.world.geo, this.pickPlace.site), this.whyFor)
        : panelHtml(this.sim, r, this.whyFor);
    panel.hidden = false;
    if (!shown) panel.scrollIntoView({ block: 'nearest' });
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
    panel.querySelector<HTMLButtonElement>('button[data-peace]')?.addEventListener('click', (e) => this.makePeace(Number((e.currentTarget as HTMLButtonElement).dataset.peace)));
    panel.querySelector<HTMLButtonElement>('button[data-lift]')?.addEventListener('click', (e) => {
      const b = Number((e.currentTarget as HTMLButtonElement).dataset.lift), g = this.sim.world.geo, p = this.sim.player, O = g.owners.length;
      const res = this.will({ verb: 'footing', toward: b, footing: g.floor[p * O + b] as Footing, why: WHY.none });
      this.say(res.ok ? `Quarantine of ${g.owners[b].the} lifted: ${res.note}. The fleets stay where they are until moved.` : `Cannot lift the quarantine: ${res.reason}.`);
      this.renderPanel();
      this.dirty = true;
    });
    panel.querySelector<HTMLButtonElement>('button[data-trade]')?.addEventListener('click', (e) => {
      const el = e.currentTarget as HTMLButtonElement, b = Number(el.dataset.trade), open = el.dataset.open === '1';
      const res = this.will({ verb: 'trade', with: b, open });
      const name = this.sim.world.geo.owners[b].the;
      this.say(res.ok ? `${open ? 'Trading again with' : 'Stopped trading with'} ${name}: ${res.note}.` : `Cannot change trade with ${name}: ${res.reason}.`);
      this.renderPanel();
      this.dirty = true;
    });
    for (const el of panel.querySelectorAll<HTMLButtonElement>('button[data-craft]')) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.buildDrag = { what: el.dataset.craft as Craft, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
        document.body.classList.add('ordering');
      });
    }
    for (const el of panel.querySelectorAll<HTMLButtonElement>('button[data-crackdown]')) {
      el.addEventListener('click', () => {
        const on = Number(el.dataset.crackdown);
        this.will({ verb: 'change', setting: SETTING.crackdown, value: on });
        this.say(on ? 'Police and troops break up protests and strikes from now on.' : 'Protesters may march again.');
        this.renderPanel();
      });
    }
    for (const el of panel.querySelectorAll<HTMLButtonElement>('button[data-standdown]')) {
      el.addEventListener('click', () => {
        const it = this.sim.intents.find((x) => x.id === Number(el.dataset.standdown));
        if (!it) return;
        const f = this.sim.world.state.forms, place = this.sim.world.geo.regions[it.path[1]].name;
        const res = this.will({ verb: 'hold', forms: it.forms.map((i) => ({ slot: i, gen: f.gen[i] })) });
        this.say(res.ok ? `The wings over ${place} stand down.` : `Cannot stand down: ${res.reason}.`);
        this.renderPanel();
        this.dirty = true;
      });
    }
    for (const el of panel.querySelectorAll<HTMLButtonElement>('button[data-make]')) {
      el.addEventListener('click', () => {
        const res = this.will({ verb: 'produce', kind: Number(el.dataset.make) as EquipKind | -1 });
        this.say(res.ok ? `${cap(res.note)}.` : `Cannot change what the arms works make: ${res.reason}.`);
        this.renderPanel();
      });
    }
    this.wireSteps(panel);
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
      /** The hover line of the place under the pointer as last drawn, or ''. */
      card: () => this.hoverLine,
      /** The built-up layer as last drawn: `share` 0 at the strait view to 1 close in, the districts whose built-up land is dark, and the milliseconds the layer took. */
      city: () => ({ share: this.cityDrawn.share, dark: this.cityDrawn.dark.map((r) => g.regions[r].name), ms: this.cityDrawn.ms }),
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
        this.tx = mapRight() / 2 - x * k;
        this.ty = innerHeight / 2 - y * k;
        this.bound();
        this.dirty = true;
      },
      panelText: () => document.getElementById('panel')!.innerText,
      /** The chronicle's lines, oldest first, with where each happened. */
      chronicle: () => this.sim.world.state.chronicle.lines.map((l) => ({ day: l.day, text: l.text, big: l.big, at: l.at >= 0 ? g.regions[l.at].name : '', why: l.why })),
      /** Everything the player was told this session, in order: what each act did, then the chronicle's lines as they came. */
      heard: () => [...this.heard],
      /** What the last act did while it still shows on the drag tag, or ''. */
      said: () => (this.said && performance.now() < this.said.until ? this.said.text : ''),
      /** The drag tag beside the pointer as last drawn, or '' when none shows. */
      tag: () => {
        const d = this.buildDrag;
        if (d?.moved) return this.buildHover >= 0 ? this.craftDrop(this.buildHover, d.what).tag : '';
        return this.drag?.from && this.drag.moved ? this.tag.drop?.tag ?? '' : '';
      },
      /** The drag tag's box as last drawn, `{ x, y, w, h, lines }` in screen pixels, and the map's right edge, or null when no tag shows. */
      tagBox: () => (this.tagDrawn && ((this.drag?.from && this.drag.moved) || this.buildDrag?.moved) ? { ...this.tagDrawn, right: mapRight() } : null),
      setSpeed: (d: number) => this.setSpeed(d),
      advance: (days: number) => { for (let d = 0; d < days; d++) this.advanceDay(); this.advanced(); this.seen = sight(this.sim.world, this.sim.tally, this.sim.player); this.dirty = true; this.renderPanel(); },
      order: (verb: 'move' | 'take' | 'give', from: string, to: string, arm: Arm = 'all') => {
        const r = byName(from), forms = formationsAt(this.sim.world.state.forms, r, this.sim.player, ARM_KINDS[arm]);
        this.send(verb, { ...NO_GROUP, owner: this.sim.player, forms }, [r], byName(to), arm);
      },
      badges: () => this.groups.map((gr) => ({ owner: g.owners[gr.owner].iso, arm: gr.arm, total: gr.total, age: gr.age, regions: gr.regions.map((r) => g.regions[r].name), x: gr.sx, y: gr.sy, moving: gr.moving ? gr.moving.id : -1, command: gr.command >= 0 ? this.commands.name[gr.command] : '', name: gr.name, kit: gr.kit, box: tokenBox(gr), forms: gr.forms.length, posture: gr.posture, mark: gr.posture ? [postureMark(gr).x, postureMark(gr).y] : null, mission: this.mission(gr) })),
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
      /** The player's nation's latest look at a region: days ago, and how (LOOK: 1 open sources, 2 strike, 3 patrols and radar, 4 a reconnaissance flight, 5 own ground). */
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
      /** The lens as last drawn: its battle's district, the pushes drawn into it, where it stands on screen and its scale; null when closed. */
      lens: () => {
        const l = this.lens;
        return l && { region: g.regions[l.battle.region].name, battle: l.battle.id, x: l.cx, y: l.cy, r: l.r, k: l.k, pushes: this.lensPushes.map((x) => ({ region: g.regions[x.region].name, by: g.owners[x.owner].iso, share: x.share })) };
      },
      /** The view's scale and the world point at the open map's centre, as longitude and latitude. */
      view: () => ({ k: this.k, at: unproject((mapRight() / 2 - this.tx) / this.k, (innerHeight / 2 - this.ty) / this.k) }),
      fronts: () => ({
        fronts: this.frontsDrawn.fronts,
        contested: this.frontsDrawn.contested.map((r) => g.regions[r].name),
        pushes: this.frontsDrawn.pushes.map((x) => ({ region: g.regions[x.region].name, by: g.owners[x.owner].iso, share: x.share, km: this.sim.world.state.push[x.region * g.owners.length + x.owner] })),
      }),
      /** Intel brackets drawn in the last frame: whose, round which regions (a gathering's place or sea zones), and their words. */
      brackets: () => this.bracketsDrawn.map((b) => ({ owner: g.owners[b.owner].iso, regions: b.regions.map((z) => g.regions[z].name), lines: [...b.lines] })),
      /** Footing words drawn under capitals in the last frame: whose, the word, and its screen point. */
      footings: () => this.footingDrawn.map((f) => ({ owner: g.owners[g.capital.indexOf(f.region)].iso, capital: g.regions[f.region].name, word: f.text, x: f.x, y: f.y })),
      /** Quarantine cordons drawn in the last frame: whose, on whom, through which sea zones, and their words. */
      cordons: () => this.cordonsDrawn.map((c) => ({ owner: g.owners[c.owner].iso, toward: g.owners[c.toward].iso, zones: c.zones.map((z) => g.regions[z].name), closed: c.closed, words: c.words })),
      /** Strike flashes drawn in the last frame. */
      flashes: () => this.flashesDrawn,
      /** The hand's counts as the margin shows them: treasury, reservists, missiles, interceptors (null for a row the nation does not keep). */
      hand: () => handOf(this.sim).counts,
      /** The formation names drawn in the last frame, in priority order, and the budget they are held to. */
      labels: () => ({ budget: LABEL_BUDGET, names: this.named.map((gr) => ({ name: gr.name, note: formationNote(gr, (b) => this.mission(b)), owner: g.owners[gr.owner].iso, arm: gr.arm, x: gr.sx, y: gr.sy, regions: gr.regions.map((r) => g.regions[r].name) })) }),
      /** The tint a region's land should carry: its holder's, whatever its condition. */
      holderTint: (name: string) => { const h = this.sim.world.state.holder[byName(name)]; return h >= 0 ? OWNER_COLOURS[g.owners[h].iso] ?? NEUTRAL : NEUTRAL; },
      /** Lines drawn in the last frame: raid arcs, denied-lane stubs, the selected port's lane routes and order segments. */
      lines: () => ({ ...this.linesDrawn }),
      weather: () => this.weatherDrawn,
      /** Raid marks as last drawn: each target's screen point, the strike orders and planes it bundles, its targets, and whether it is selected. */
      raids: () => this.raidMarks.map((m) => ({ x: m.x * this.k + this.tx, y: m.y * this.k + this.ty, wings: m.wings, planes: Math.round(m.planes), targets: m.targets.map((r) => g.regions[r].name), lit: m.lit, lost: Math.round(m.lost) })),
      /** The pencil as last drawn: the player's live roads, the words it writes (arrivals and stalls, by place), and every stamp and note set over the tokens with its screen box. */
      pencil: () => ({
        routes: this.pencilDrawn.routes.map((r) => ({ intent: r.intent, to: g.regions[r.to].name, posture: r.posture, beach: !!r.beach, points: r.pts.length })),
        written: this.pencilDrawn.written.map((x) => ({ kind: x.kind, region: g.regions[x.region].name, text: x.text })),
        words: this.wordsDrawn.map((x) => ({ kind: x.kind, text: x.text, box: x.box })),
      }),
      /** Marks as last drawn (marks.ts), with each shown site's damage or works: kind, place, words, the day it happened, screen point. */
      marks: () => {
        const at = (x: number, y: number) => ({ x: x * this.k + this.tx, y: y * this.k + this.ty });
        const site = (id: number) => (id >= 0 ? g.sites[id].name : '');
        const own = this.marksDrawn.map((m) => ({ kind: m.kind, region: g.regions[m.region].name, site: site(m.site), text: m.text, day: m.day, ...at(m.x, m.y) }));
        const sites = this.shown.filter((p) => p.siteId >= 0 && p.kind !== 'city').flatMap((p) => {
          const kind = workSeen(this.sim.world, this.sim.player, p.siteId) < DONE ? 'scaffold' : siteSeen(this.sim.world, this.sim.player, p.siteId) < SITE_WHOLE ? 'scar' : '';
          return kind ? [{ kind, region: g.regions[p.site.region].name, site: site(p.siteId), text: '', day: this.sim.world.state.day, ...at(p.x, p.y) }] : [];
        });
        return [...own, ...sites];
      },
      /** Sea zones washed as held in the last frame: the zone, whose ink, whether the player's side, and the holding share. */
      sky: () => this.skyDrawn.map((h) => ({ region: g.regions[h.region].name, owner: g.owners[h.owner].iso, ours: h.ours, share: Math.round(h.share * 100) / 100 })),
      /** Cover orbits as last drawn: the region covered, whose, the aircraft, and the orbit's screen point. */
      covers: () => this.orbits.map((o) => ({ region: g.regions[o.target].name, owner: g.owners[o.owner].iso, planes: Math.round(o.planes), x: o.at[0] * this.k + this.tx, y: o.at[1] * this.k + this.ty })),
      /** Groups on the move as last drawn, at their screen points along their paths. */
      convoys: () => this.convoys.map((c) => ({
        id: c.id, owner: g.owners[c.owner].iso, arm: c.arm, afloat: c.afloat, here: g.regions[c.here].name, next: g.regions[c.next].name,
        pos: c.pos, x: c.x * this.k + this.tx, y: c.y * this.k + this.ty,
      })),
      /** A longitude and latitude's point on screen. */
      screenPointAt: (lon: number, lat: number) => {
        const [x, y] = project(lon, lat);
        return [x * this.k + this.tx, y * this.k + this.ty];
      },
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
        this.tx = mapRight() / 2 - x * k;
        this.ty = innerHeight / 2 - y * k;
        this.bound();
        this.dirty = true;
      },
      world: (): World => this.sim.world,
      raw: this.raw,
    };
  }
}


boot();

/** A chip being dragged: the flag, the warheads, or a good (BOYCOTT: the other nation's goods) to withhold. */
type Craft = 'aim' | 'threat' | `ban:${number}`;
