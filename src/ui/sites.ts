// Real places for drawing: data-build/out/sites.json (cities, ports, power plants, refineries,
// airports, naval bases, rail lines) and data-build/out/popgrid.json (people per ~10 km cell).
// The engine reads the infrastructure among them (snapshot.ts parses it into Geography.sites); the
// map draws them all.

import type { Label } from '../engine/world';
import type { RawSite, RawSites } from '../engine/snapshot';
import type { RawPlace } from '../engine/goods';

export type { RailLine, RawSites, RawSiteKind as SiteKind, SiteSource } from '../engine/snapshot';

/**
 * A chip fab from goods.json: not a site the engine can strike, but a real place the map names, whose
 * work stops when its grid fails. `share` is its guessed share of its nation's chips.
 */
export interface FabSite { readonly kind: 'fab'; readonly name: string; readonly lon: number; readonly lat: number; readonly owner: string; readonly region: number; readonly src: string; readonly share: number }

export type Site = RawSite | FabSite;

/** goods.json's fabs as places on the map. */
export const fabSites = (places: readonly RawPlace[]): FabSite[] =>
  places.filter((p) => p.role === 'fab').map((p) => ({ kind: 'fab', name: p.name, lon: p.lon, lat: p.lat, owner: p.owner, region: p.region, src: 'fabs', share: p.share.value }));

export interface PopGrid {
  readonly source: string;
  readonly vintage: string;
  readonly label: Label;
  readonly cellDeg: number;
  readonly originLon: number;
  readonly originLat: number;
  readonly columns: number;
  /** Cell keys, row * columns + column, counted from the south-west corner. */
  readonly cells: readonly number[];
  /** People in each cell, in the same order. */
  readonly people: readonly number[];
}

export function parseSites(raw: unknown): RawSites {
  const r = raw as RawSites;
  if (!r || !Array.isArray(r.sites) || !Array.isArray(r.rails) || typeof r.sources !== 'object') {
    throw new Error('sites.json: sites, rails and sources are required');
  }
  const unknown = r.sites.find((s) => !(s.src in r.sources));
  if (unknown) throw new Error(`sites.json: ${unknown.name} names unknown source ${unknown.src}`);
  return r;
}

export function parsePopGrid(raw: unknown): PopGrid {
  const g = raw as PopGrid;
  if (!g || !Array.isArray(g.cells) || !Array.isArray(g.people) || g.cells.length !== g.people.length) {
    throw new Error('popgrid.json: cells and people must be arrays of the same length');
  }
  return g;
}

export async function loadSites(url: string): Promise<RawSites> {
  return parseSites(await fetch(url).then((r) => r.json()));
}

export async function loadPopGrid(url: string): Promise<PopGrid> {
  return parsePopGrid(await fetch(url).then((r) => r.json()));
}
