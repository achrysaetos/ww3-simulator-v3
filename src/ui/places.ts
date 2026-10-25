// Real places on the map: each site from sites.json gets the zoom at which it first shows, from
// its kind and size, so the strait overview stays calm and detail arrives as you zoom in. Where
// marks would overlap on screen, the one that shows earlier wins.

import type { Site } from './sites';
import type { Geography } from '../engine/world';
import { project } from './shapes';

export type PlaceKind = 'city' | 'port' | 'power' | 'refinery' | 'terminal' | 'airbase' | 'airport' | 'navalbase';

export interface Place {
  readonly site: Site;
  /** The engine's site for it (Geography.sites), or -1 for what the engine keeps as regional totals. */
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
    case 'airport':
      if (s.military) return { large: 110, medium: 140, base: 200, small: 320 }[s.class];
      return { large: 220, medium: 440, small: 900, base: 900 }[s.class];
  }
}

export const cityRadius = (pop: number) => 2.2 + 1.5 * Math.sqrt(Math.min(pop, 20e6) / 2e6);

export function buildPlaces(sites: readonly Site[], g: Geography): Place[] {
  const engineId = new Map(g.sites.filter((s) => s.index >= 0).map((s) => [s.index, s.id]));
  return sites
    .map((site, i) => {
      const kind = kindOf(site), [x, y] = project(site.lon, site.lat);
      const minK = kind === 'city' ? minKOf(site) : Math.max(INFRA_MIN_K, minKOf(site));
      return { site, siteId: engineId.get(i) ?? -1, kind, x, y, minK, radius: site.kind === 'city' ? cityRadius(site.population) : INFRA_R };
    })
    .sort((a, b) => a.minK - b.minK || a.site.lon - b.site.lon || a.site.lat - b.site.lat);
}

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
