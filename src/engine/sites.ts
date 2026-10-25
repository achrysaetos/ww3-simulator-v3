// Infrastructure as things in the world. Each site carries a share of something the engine already
// models, by its size among the sites of its kind that serve the same place, and its condition (its
// cell, 1 whole to 0 wrecked) scales that share:
//
//   port       the port capacity of its region (landings, sea supply, the sea lanes that end there)
//   power      the generating capacity of its region's supply network, which output needs, as far
//              as its fuel (gas, coal or oil) reaches it
//   refinery   the crude its region refines into fuel
//   terminal   the LNG its region's sea lanes can land
//   airbase    the sorties its region's air wings can fly
//   navalbase  the readiness its nation's fleets recover to
//
// Where a region or nation has no site of a kind, nothing it does depends on that kind.

import type { RawSite } from './snapshot';
import { BUILD, GOODS, SITE_BUILDS, buildCell, siteCell, type Fact, type Geography, type Site, type SiteBuildKind, type SiteKind, type State } from './world';
import { BUILD_DEFS } from './build';

const fact = (value: number, unit: string, label: Fact['label'], source: string): Fact => ({ value, unit, label, source });

export interface SiteKindDef {
  readonly label: string;
  /** What a site's size counts. */
  readonly size: string;
  /** Treasury money to restore one unit of size from wrecked to whole. */
  readonly repairUsd: Fact;
}

export const SITE_KINDS: Record<SiteKind, SiteKindDef> = {
  port: { label: 'Port', size: 'harbour class (large 3, medium 2, small 1)', repairUsd: fact(150e6, 'US$ per harbour class', 'guess', 'half the cost of new quays, cranes and channels; a large container terminal costs near US$1bn') },
  power: { label: 'Power plant', size: 'MW installed', repairUsd: fact(0.7e6, 'US$ per MW', 'guess', 'about half the cost of a new coal or gas plant (IEA puts new plants at US$1-2M per MW)') },
  refinery: { label: 'Refinery', size: 'barrels of crude a day', repairUsd: fact(10_000, 'US$ per barrel a day', 'guess', 'about half the US$20-30k per barrel a day a new refinery costs') },
  terminal: { label: 'LNG terminal', size: 'tonnes of LNG received a year', repairUsd: fact(100, 'US$ per tonne a year', 'guess', 'about half the US$150-250 per tonne a year a new import terminal with its tanks costs') },
  airbase: { label: 'Air base', size: 'airfield class (large 3, medium or base 2, small 1)', repairUsd: fact(100e6, 'US$ per airfield class', 'guess', 'runway repair is fast and cheap; hangars, fuel farms and shelters are not') },
  navalbase: { label: 'Naval base', size: 'role (fleet headquarters 3, main base 2, base 1)', repairUsd: fact(300e6, 'US$ per role weight', 'guess', 'dry docks, piers, fuel and munitions stores') },
};

/** A kind of site as a word inside a sentence: lower case, except an acronym such as LNG. */
export const siteWord = (kind: SiteKind) => (/^[A-Z]{2}/.test(SITE_KINDS[kind].label) ? SITE_KINDS[kind].label : SITE_KINDS[kind].label.toLowerCase());

/** guess: a refinery whose capacity no source records counts as this many barrels a day. */
const UNKNOWN_BPD = 100_000;
const CLASS_WEIGHT = { large: 3, medium: 2, base: 2, small: 1 } as const;

/** The engine's kind and size for a real place, or null for what it does not model one by one. */
export function siteOf(raw: RawSite): { kind: SiteKind; size: number } | null {
  switch (raw.kind) {
    case 'port': return { kind: 'port', size: CLASS_WEIGHT[raw.harbour] };
    case 'power': return raw.mw > 0 ? { kind: 'power', size: raw.mw } : null;
    case 'refinery': return { kind: 'refinery', size: raw.bpd ?? UNKNOWN_BPD };
    case 'airport': return raw.military ? { kind: 'airbase', size: CLASS_WEIGHT[raw.class] } : null;
    case 'naval_base': return { kind: 'navalbase', size: raw.weight ?? 1 };
    case 'lng_terminal': return { kind: 'terminal', size: raw.tonnes };
    case 'city': return null;
  }
}

export const condition = (g: Geography, s: State, site: number) => s.amount[siteCell(g, site)];

/** A site a nation can build rather than one in the snapshot (Geography.slots). */
export const isSlot = (site: Site) => site.index < 0;

/** How far the work on a buildable site has got, 0 to 1; 1 for a real site. */
export const progress = (g: Geography, s: State, site: Site) => (isSlot(site) ? s.amount[buildCell(g, site.region, BUILD[site.kind as SiteBuildKind])] : 1);

/** Construction counts as done at this share of the work, so rounding cannot leave it a hair short. */
export const DONE = 1 - 1e-9;

/** Whether a site stands: every real site does, a buildable one once its construction is done. */
export const isBuilt = (g: Geography, s: State, site: Site) => !isSlot(site) || progress(g, s, site) >= DONE;

/** A site's size now: its snapshot size, or for a buildable site its built size once finished and 0 before. */
export function siteSize(g: Geography, s: State, site: Site): number {
  if (!isSlot(site)) return site.size;
  return progress(g, s, site) >= DONE ? BUILD_DEFS[site.kind as SiteBuildKind].size : 0;
}

/** The buildable site of a kind in region r, or -1. */
export const slotOf = (g: Geography, r: number, kind: SiteBuildKind) => g.slots[r * SITE_BUILDS + BUILD[kind]];

/** Size lost to damage, the measure of which site matters most when several are hit. */
const lost = (g: Geography, s: State, site: Site) => siteSize(g, s, site) * (1 - condition(g, s, site.id));

/** Calls `f` with each site of a kind in region r, real ones first, then the one a nation can build there. */
function eachIn(g: Geography, r: number, kind: SiteKind, f: (site: Site) => void) {
  for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) if (g.sites[i].kind === kind) f(g.sites[i]);
  const b = kind === 'navalbase' ? -1 : g.slots[r * SITE_BUILDS + BUILD[kind]];
  if (b >= 0) f(g.sites[b]);
}

/** The share of region r's capacity of a kind its sites still give: 1 where it has none of that kind. */
export function regionShare(g: Geography, s: State, r: number, kind: SiteKind): number {
  let whole = 0, now = 0;
  eachIn(g, r, kind, (site) => {
    const size = siteSize(g, s, site);
    whole += size;
    now += size * condition(g, s, site.id);
  });
  return whole > 0 ? now / whole : 1;
}

/** The size of all standing sites of a kind in region r, damaged or not. */
export function sizeIn(g: Geography, s: State, r: number, kind: SiteKind): number {
  let size = 0;
  eachIn(g, r, kind, (site) => { size += siteSize(g, s, site); });
  return size;
}

/** Whether region r has a standing site of a kind, damaged or not. */
export function hasSite(g: Geography, s: State, r: number, kind: SiteKind): boolean {
  let any = false;
  eachIn(g, r, kind, (site) => { if (isBuilt(g, s, site)) any = true; });
  return any;
}

/** The site of a kind in region r that has lost the most, or -1. */
export function worstIn(g: Geography, s: State, r: number, kind: SiteKind): number {
  let best = -1, most = 0;
  eachIn(g, r, kind, (site) => {
    const l = lost(g, s, site);
    if (l > most) { most = l; best = site.id; }
  });
  return best;
}

/** Region r's ports, a built port among them, scaled by the condition of the port sites that make them up. */
export function effectivePorts(g: Geography, s: State, r: number): number {
  const b = g.slots[r * SITE_BUILDS + BUILD.port];
  return (g.regions[r].ports + (b >= 0 && isBuilt(g, s, g.sites[b]) ? 1 : 0)) * regionShare(g, s, r, 'port');
}

/** How much of a power plant is working: its condition, times the share of its fuel its region's plants got (burnMet, per region x good). */
export const plantShare = (g: Geography, s: State, burnMet: Float32Array, site: Site) =>
  condition(g, s, site.id) * (site.good >= 0 ? burnMet[site.region * GOODS + site.good] : 1);

/**
 * Per supply network (indexed by its lowest region id, as DayReport.network labels it): the share
 * of its generating capacity working, wrecked plants and plants short of fuel both counting as
 * lost, and the plant that has lost the most. A region outside every network counts its own
 * plants. Fills `share` (1 where there are no plants) and `worst` (-1). Plants built since the
 * snapshot make up for lost ones but add nothing above whole; `load`, when given, gets the share of
 * its capacity each standing plant runs at, below 1 where built plants share the snapshot's demand.
 */
export function gridShares(g: Geography, s: State, network: Int32Array, burnMet: Float32Array, share: Float64Array, worst: Int32Array, load?: Float64Array) {
  const R = g.regions.length;
  const whole = new Float64Array(R), most = new Float64Array(R);
  share.fill(0);
  worst.fill(-1);
  load?.fill(0);
  for (const site of g.sites) {
    if (site.kind !== 'power') continue;
    const size = siteSize(g, s, site);
    if (size <= 0) continue;
    const net = network[site.region] >= 0 ? network[site.region] : site.region;
    const working = plantShare(g, s, burnMet, site);
    whole[net] += site.size;
    share[net] += size * working;
    const l = size * (1 - working);
    if (l > most[net]) { most[net] = l; worst[net] = site.id; }
    if (load) load[net] += size * condition(g, s, site.id);
  }
  // Demand on a grid is what its snapshot plants carried; plants built since are spare until others fail.
  for (let r = 0; r < R; r++) {
    if (load) load[r] = load[r] > whole[r] && whole[r] > 0 ? whole[r] / load[r] : 1;
    share[r] = whole[r] > 0 ? Math.min(1, share[r] / whole[r]) : 1;
  }
}

/**
 * Per owner: the share of its home capacity of a kind it still has, counting sites in the regions
 * it holds (captured ones too, up to its own home capacity), and its most damaged site. Fills
 * `share` (1 for a nation with none) and `worst` (-1).
 */
export function nationShares(g: Geography, s: State, kind: SiteKind, share: Float64Array, worst: Int32Array) {
  const O = g.owners.length;
  const home = new Float64Array(O), most = new Float64Array(O);
  share.fill(0);
  worst.fill(-1);
  for (const site of g.sites) {
    if (site.kind !== kind) continue;
    const size = siteSize(g, s, site);
    if (size <= 0) continue;
    const h = g.homeOwner[site.region], o = s.holder[site.region];
    if (o >= 0) share[o] += size * condition(g, s, site.id);
    if (h < 0) continue;
    home[h] += size;
    // A site lost to an enemy is lost whole to its home nation.
    const l = h === o ? lost(g, s, site) : size;
    if (l > most[h]) { most[h] = l; worst[h] = site.id; }
  }
  for (let o = 0; o < O; o++) share[o] = home[o] > 0 ? Math.min(1, share[o] / home[o]) : 1;
}

/** Straight-line km from a region's centre to a point, on the same measure as laws/shared distanceKm. */
export function kmToPoint(g: Geography, r: number, lon: number, lat: number): number {
  const a = g.regions[r];
  return Math.hypot((a.lon - lon) * Math.cos((((a.lat + lat) / 2) * Math.PI) / 180), a.lat - lat) * 111;
}
