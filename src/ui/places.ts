// Real places on the map: each site from sites.json gets the zoom at which it first shows, from
// its kind and size, so the strait overview stays calm and detail arrives as you zoom in. Where
// marks would overlap on screen, the one that shows earlier wins.

import type { Site } from './sites';
import type { Geography, Site as EngineSite, SiteBuildKind } from '../engine/world';
import { BUILD_DEFS } from '../engine/build';
import { project } from './shapes';

export type PlaceKind = 'city' | 'port' | 'power' | 'refinery' | 'terminal' | 'airbase' | 'airport' | 'navalbase' | 'fab';

export interface Place {
  readonly site: Site;
  /** The engine's site for it (Geography.sites), or -1 for a city, civil airport or chip fab. Real sites the engine folds into their region are not drawn. */
  readonly siteId: number;
  readonly kind: PlaceKind;
  /** World position. */
  readonly x: number;
  readonly y: number;
  /** The map scale at and above which it shows. */
  readonly minK: number;
  /** Its mark's radius in screen pixels. */
  readonly radius: number;
}

/** The strait overview's scale at 1400x900, the yardstick for when places show. */
const STRAIT_K = 136;
export const INFRA_R = 7;
/** A site under this condition is drawn with its damage, a scar that stays until it is repaired. */
export const SITE_WHOLE = 0.98;
/** A site under half its condition is wrecked: its chip goes dark (guess, the same half the smoke over it uses). */
export const WRECKED = 0.5;
/** Below this scale only cities show. */
const INFRA_MIN_K = 80;

const kindOf = (s: Site): PlaceKind =>
  s.kind === 'airport' ? (s.military ? 'airbase' : 'airport') : s.kind === 'naval_base' ? 'navalbase' : s.kind === 'lng_terminal' ? 'terminal' : s.kind;

/** The scale at which a site first shows: bigger sites sooner. */
function minKOf(s: Site): number {
  switch (s.kind) {
    // Steeper above a million, so the whole-region view keeps only the great cities.
    case 'city': return STRAIT_K * (1.2e6 / Math.max(1, s.population)) ** (s.population > 1.2e6 ? 1.1 : 0.5);
    case 'power': return STRAIT_K * (4000 / Math.max(1, s.mw)) ** 0.7;
    case 'refinery': return s.bpd ? STRAIT_K * Math.sqrt(300_000 / s.bpd) : 400;
    case 'lng_terminal': return STRAIT_K * Math.sqrt(8e6 / Math.max(1, s.tonnes));
    case 'port': return { large: 110, medium: 220, small: 440 }[s.harbour];
    case 'naval_base': return s.weight === 3 ? 90 : s.weight === 2 ? 120 : s.weight === 1 ? 170 : 260;
    case 'fab': return STRAIT_K * Math.sqrt(0.3 / s.share);
    case 'airport':
      if (s.military) return { large: 110, medium: 140, base: 200, small: 320 }[s.class];
      return { large: 220, medium: 440, small: 900, base: 900 }[s.class];
  }
}

export const cityRadius = (pop: number) => 2.2 + 1.5 * Math.sqrt(Math.min(pop, 20e6) / 2e6);

/** The places to draw: cities, civil airports, chip fabs, and the real sites the engine names (the biggest of each kind in each province). */
export function buildPlaces(sites: readonly Site[], g: Geography): Place[] {
  const engineId = new Map(g.sites.filter((s) => s.index >= 0).map((s) => [s.index, s.id]));
  return sites
    .map((site, i) => {
      const kind = kindOf(site), [x, y] = project(site.lon, site.lat);
      const minK = kind === 'city' ? minKOf(site) : Math.max(INFRA_MIN_K, minKOf(site));
      return { site, siteId: engineId.get(i) ?? -1, kind, x, y, minK, radius: site.kind === 'city' ? cityRadius(site.population) : INFRA_R };
    })
    .filter((p) => p.siteId >= 0 || p.kind === 'city' || p.kind === 'airport' || p.kind === 'fab')
    .sort(byShowing);
}

/** Sites built in the game show from the scale where district names do, ahead of most real infrastructure, so new work is never hidden. */
const BUILT_MIN_K = 40;

/** A site a nation is building or has built, as a place drawn like the real ones of its kind. */
export function builtPlace(site: EngineSite, g: Geography): Place {
  const size = BUILD_DEFS[site.kind as SiteBuildKind].size;
  const base = { name: site.name, lon: site.lon, lat: site.lat, owner: g.owners[g.homeOwner[site.region]]?.iso ?? '', region: site.region, src: 'built' };
  const raw: Site = site.kind === 'power' ? { ...base, kind: 'power', mw: size, fuel: 'gas' }
    : site.kind === 'refinery' ? { ...base, kind: 'refinery', bpd: size }
      : site.kind === 'terminal' ? { ...base, kind: 'lng_terminal', tonnes: size }
        : site.kind === 'port' ? { ...base, kind: 'port', harbour: 'medium' }
          : { ...base, kind: 'airport', class: 'base', military: true };
  const [x, y] = project(site.lon, site.lat);
  return { site: raw, siteId: site.id, kind: kindOf(raw), x, y, minK: BUILT_MIN_K, radius: INFRA_R };
}

/** The order places show in as you zoom in. */
export const byShowing = (a: Place, b: Place) => a.minK - b.minK || a.site.lon - b.site.lon || a.site.lat - b.site.lat;

export interface View { k: number; tx: number; ty: number; w: number; h: number }

/** Places shown at this view, earliest first: on screen, due at this scale, and not covering an earlier mark. */
export function placesShown(places: readonly Place[], v: View): Place[] {
  const shown: Place[] = [], at: [number, number, number][] = [];
  for (const p of places) {
    if (p.minK > v.k) break;
    const sx = p.x * v.k + v.tx, sy = p.y * v.k + v.ty;
    if (sx < -20 || sy < -20 || sx > v.w + 20 || sy > v.h + 20) continue;
    if (at.some(([x, y, r]) => Math.hypot(x - sx, y - sy) < r + p.radius + 2)) continue;
    shown.push(p);
    at.push([sx, sy, p.radius]);
  }
  return shown;
}
