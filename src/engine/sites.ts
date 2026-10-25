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
import { GOODS, siteCell, type Fact, type Geography, type Site, type SiteKind, type State } from './world';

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

/** Size lost to damage, the measure of which site matters most when several are hit. */
const lost = (g: Geography, s: State, site: Site) => site.size * (1 - condition(g, s, site.id));

/** The share of region r's capacity of a kind its sites still give: 1 where it has none of that kind. */
export function regionShare(g: Geography, s: State, r: number, kind: SiteKind): number {
  let whole = 0, now = 0;
  for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) {
    const site = g.sites[i];
    if (site.kind !== kind) continue;
    whole += site.size;
    now += site.size * condition(g, s, i);
  }
  return whole > 0 ? now / whole : 1;
}

/** The site of a kind in region r that has lost the most, or -1. */
export function worstIn(g: Geography, s: State, r: number, kind: SiteKind): number {
  let best = -1, most = 0;
  for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) {
    if (g.sites[i].kind !== kind) continue;
    const l = lost(g, s, g.sites[i]);
    if (l > most) { most = l; best = i; }
  }
  return best;
}

/** Region r's ports, scaled by the condition of the port sites that make them up. */
export const effectivePorts = (g: Geography, s: State, r: number) => g.regions[r].ports * regionShare(g, s, r, 'port');

/** How much of a power plant is working: its condition, times the share of its fuel its region's plants got (burnMet, per region x good). */
export const plantShare = (g: Geography, s: State, burnMet: Float32Array, site: Site) =>
  condition(g, s, site.id) * (site.good >= 0 ? burnMet[site.region * GOODS + site.good] : 1);

/**
 * Per supply network (indexed by its lowest region id, as DayReport.network labels it): the share
 * of its generating capacity working, wrecked plants and plants short of fuel both counting as
 * lost, and the plant that has lost the most. A region outside every network counts its own
 * plants. Fills `share` (1 where there are no plants) and `worst` (-1).
 */
export function gridShares(g: Geography, s: State, network: Int32Array, burnMet: Float32Array, share: Float64Array, worst: Int32Array) {
  const R = g.regions.length;
  const whole = new Float64Array(R), most = new Float64Array(R);
  share.fill(0);
  worst.fill(-1);
  for (const site of g.sites) {
    if (site.kind !== 'power') continue;
    const net = network[site.region] >= 0 ? network[site.region] : site.region;
    const working = plantShare(g, s, burnMet, site);
    whole[net] += site.size;
    share[net] += site.size * working;
    const l = site.size * (1 - working);
    if (l > most[net]) { most[net] = l; worst[net] = site.id; }
  }
  for (let r = 0; r < R; r++) share[r] = whole[r] > 0 ? share[r] / whole[r] : 1;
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
    const h = g.homeOwner[site.region], o = s.holder[site.region];
    if (o >= 0) share[o] += site.size * condition(g, s, site.id);
    if (h < 0) continue;
    home[h] += site.size;
    // A site lost to an enemy is lost whole to its home nation.
    const l = h === o ? lost(g, s, site) : site.size;
    if (l > most[h]) { most[h] = l; worst[h] = site.id; }
  }
  for (let o = 0; o < O; o++) share[o] = home[o] > 0 ? Math.min(1, share[o] / home[o]) : 1;
}

/** Straight-line km from a region's centre to a point, on the same measure as laws/shared distanceKm. */
export function kmToPoint(g: Geography, r: number, lon: number, lat: number): number {
  const a = g.regions[r];
  return Math.hypot((a.lon - lon) * Math.cos((((a.lat + lat) / 2) * Math.PI) / 180), a.lat - lat) * 111;
}
