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
import type { Params } from './rules';
import type { DayReport } from './report';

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

interface KindIndex {
  /** The real sites of the kind. */
  readonly real: Int32Array;
  /** The buildable sites of the kind and, beside each, its construction cell. */
  readonly slots: Int32Array;
  readonly cells: Int32Array;
}
const kindIndex = new WeakMap<Geography, Map<SiteKind | 'all', KindIndex>>();

function indexOf(g: Geography, kind: SiteKind | 'all'): KindIndex {
  let byKind = kindIndex.get(g);
  if (!byKind) kindIndex.set(g, (byKind = new Map()));
  let ix = byKind.get(kind);
  if (!ix) {
    const of = (x: Site) => kind === 'all' || x.kind === kind;
    const n = g.siteStart[g.regions.length], slots = g.sites.slice(n).filter(of);
    ix = {
      real: Int32Array.from(g.sites.slice(0, n).filter(of).map((x) => x.id)),
      slots: Int32Array.from(slots.map((x) => x.id)),
      cells: Int32Array.from(slots.map((x) => buildCell(g, x.region, BUILD[x.kind as SiteBuildKind]))),
    };
    byKind.set(kind, ix);
  }
  return ix;
}

/** Ids of the sites that stand, of one kind or of every kind: the real ones, then those built since. */
export function standing(g: Geography, s: State, kind: SiteKind | 'all'): Iterable<number> {
  const { real, slots, cells } = indexOf(g, kind);
  let built: number[] | null = null;
  for (let i = 0; i < slots.length; i++) if (s.amount[cells[i]] >= DONE) (built ??= []).push(slots[i]);
  return built ? [...real, ...built] : real;
}

/** The buildable site of a kind in region r as a site id, or -1 (none for naval bases). */
const slotIn = (g: Geography, r: number, kind: SiteKind) => (kind === 'navalbase' ? -1 : g.slots[r * SITE_BUILDS + BUILD[kind]]);

/** The share of region r's capacity of a kind its sites still give: 1 where it has none of that kind. */
export function regionShare(g: Geography, s: State, r: number, kind: SiteKind): number {
  let whole = 0, now = 0;
  for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) {
    const site = g.sites[i];
    if (site.kind !== kind) continue;
    whole += site.size;
    now += site.size * condition(g, s, i);
  }
  const b = slotIn(g, r, kind), size = b >= 0 ? siteSize(g, s, g.sites[b]) : 0;
  if (size > 0) { whole += size; now += size * condition(g, s, b); }
  return whole > 0 ? now / whole : 1;
}

/** The size of all standing sites of a kind in region r, damaged or not. */
export function sizeIn(g: Geography, s: State, r: number, kind: SiteKind): number {
  let size = 0;
  for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) if (g.sites[i].kind === kind) size += g.sites[i].size;
  const b = slotIn(g, r, kind);
  return b >= 0 ? size + siteSize(g, s, g.sites[b]) : size;
}

/** The site of a kind in region r that has lost the most, or -1. */
export function worstIn(g: Geography, s: State, r: number, kind: SiteKind): number {
  let best = -1, most = 0;
  const b = slotIn(g, r, kind);
  for (let i = g.siteStart[r]; i < g.siteStart[r + 1]; i++) {
    if (g.sites[i].kind !== kind) continue;
    const l = lost(g, s, g.sites[i]);
    if (l > most) { most = l; best = i; }
  }
  if (b >= 0 && lost(g, s, g.sites[b]) > most) best = b;
  return best;
}

/** Region r's ports, a built port among them, scaled by the condition of the port sites that make them up. */
export function effectivePorts(g: Geography, s: State, r: number): number {
  const b = slotOf(g, r, 'port');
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
  for (const id of standing(g, s, 'power')) {
    const site = g.sites[id], size = siteSize(g, s, site);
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
  for (const id of standing(g, s, kind)) {
    const site = g.sites[id], size = siteSize(g, s, site);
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

/** A kind of electricity user: its share of a nation's electricity and of its output, and whether it makes the exports a blockade or a lost market idles. */
interface PowerUser {
  readonly name: string;
  readonly power: Fact;
  readonly output: Fact;
  readonly exports: boolean;
}

/**
 * Electricity users in the order a rationed grid serves them, most output per kWh first; homes add
 * no output and go last. Taiwan's shares stand in for every nation's.
 */
export const POWER_USERS: readonly PowerUser[] = [
  { name: 'services', exports: false,
    power: fact(0.2, 'share of electricity', 'guess', 'Taiwan MOEA Energy Statistics put services near a fifth of electricity sold (recalled, not checked)'),
    output: fact(0.62, 'share of output', 'guess', 'Taiwan DGBAS national accounts put services near 62% of GDP (recalled, not checked)') },
  { name: 'fabs and electronics', exports: true,
    power: fact(0.2, 'share of electricity', 'guess', 'TSMC alone used about 8% of Taiwan\'s electricity in 2023, near 16% of industry\'s (sourced: S&P Global Ratings 2024, as reported); the rest of the electronic parts industry about as much again'),
    output: fact(0.16, 'share of output', 'guess', 'electronic parts and computers near half of manufacturing, which is about a third of Taiwan\'s GDP') },
  { name: 'farms, transport and the energy industry', exports: false,
    power: fact(0.07, 'share of electricity', 'guess', 'what MOEA lists besides industry, services and homes: power plants\' and refineries\' own use, rail, farms (recalled)'),
    output: fact(0.04, 'share of output', 'guess', 'farming about 1.5% of GDP, utilities and transport the rest') },
  { name: 'other industry', exports: true,
    power: fact(0.35, 'share of electricity', 'guess', 'industry near 55% of Taiwan\'s electricity (MOEA, recalled) less fabs and electronics: petrochemicals, steel, cement, paper'),
    output: fact(0.18, 'share of output', 'guess', 'the rest of industry and construction') },
  { name: 'homes', exports: false,
    power: fact(0.18, 'share of electricity', 'guess', 'households near 18% of electricity sold (MOEA, recalled)'),
    output: fact(0, 'share of output', 'guess', 'homes add no output; going without power is hardship, which people feel through the energy they get') },
];

const EXPORTERS_OUTPUT = POWER_USERS.reduce((a, u) => a + (u.exports ? u.output.value : 0), 0);

/**
 * The share of the output still made (after lost exports) that a grid at `supply` of its
 * generating capacity can power. `exportsLost` is the share of output lost with exports, which
 * idles exporters and their power use. `rationed` is how far the nation has moved from rolling
 * blackouts, which cut every user by the capacity lost, to a scheme that serves users by output per
 * kWh out of what the idled exporters no longer draw.
 */
export function gridOutput(supply: number, exportsLost: number, rationed: number): number {
  if (supply >= 1) return 1;
  const blackouts = supply;
  if (rationed <= 0) return blackouts;
  const exporting = Math.max(0, 1 - exportsLost / EXPORTERS_OUTPUT);
  let need = 0, made = 0;
  for (const u of POWER_USERS) {
    const k = u.exports ? exporting : 1;
    need += u.power.value * k;
    made += u.output.value * k;
  }
  let left = supply, served = 0;
  if (supply >= need) served = made;
  else {
    for (const u of POWER_USERS) {
      const k = u.exports ? exporting : 1, p = u.power.value * k;
      const take = Math.min(left, p);
      served += p > 0 ? (u.output.value * k * take) / p : 0;
      left -= take;
      if (left <= 0) break;
    }
  }
  const priority = made > 0 ? served / made : 1;
  return blackouts + rationed * (priority - blackouts);
}

/** Share of a region's output its holder loses with its exports: their value added, less what it sells at home instead. */
export function exportOutputLost(g: Geography, P: Params, report: DayReport, o: number): number {
  return g.exportShare[o] * (1 - report.exportAccess[o]) * (1 - P.exportRedirect);
}

/** Share of output a grid at `supply` of its capacity costs, after rationing and standby generators. */
export function powerLoss(P: Params, supply: number, exportsLost: number, rationed: number): number {
  return P.powerDependence * (1 - gridOutput(supply, exportsLost, rationed));
}
