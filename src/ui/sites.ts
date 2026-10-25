// Real places for drawing: data-build/out/sites.json (cities, ports, power plants, refineries,
// airports, naval bases, rail lines) and data-build/out/popgrid.json (people per ~10 km cell).
// The map only draws these; the engine never reads them.

import type { Label } from '../engine/world';

export interface SiteSource {
  readonly name: string;
  readonly url: string;
  readonly license: string;
  readonly vintage: string;
  readonly label: Label;
  /** What the site's size fields mean for this source. */
  readonly size: string;
}

interface SiteBase {
  readonly name: string;
  readonly lon: number;
  readonly lat: number;
  /** The nation whose land it stands on. */
  readonly owner: string;
  /** The world.json land region holding it. */
  readonly region: number;
  /** Key into RawSites.sources. */
  readonly src: string;
  /** Set to 'USA' on bases the United States runs inside Japan and South Korea. */
  readonly operator?: string;
}

export type Site =
  | (SiteBase & { readonly kind: 'city'; readonly population: number; readonly seat?: 'capital' | 'province' })
  | (SiteBase & { readonly kind: 'port'; readonly harbour: 'large' | 'medium' | 'small' })
  | (SiteBase & { readonly kind: 'power'; readonly mw: number; readonly fuel: string })
  | (SiteBase & { readonly kind: 'refinery'; readonly bpd?: number })
  | (SiteBase & { readonly kind: 'airport'; readonly class: 'large' | 'medium' | 'small' | 'base'; readonly military: boolean; readonly runwayM?: number; readonly iata?: string })
  | (SiteBase & { readonly kind: 'naval_base'; readonly weight?: number });

export type SiteKind = Site['kind'];

export interface RailLine {
  readonly owner: string;
  /** [lon, lat] pairs. */
  readonly points: readonly (readonly [number, number])[];
}

export interface RawSites {
  readonly date: string;
  readonly sources: Readonly<Record<string, SiteSource>>;
  readonly sites: readonly Site[];
  readonly rails: readonly RailLine[];
}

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

/** The centre of a population cell, as [lon, lat]. */
export function cellCentre(g: PopGrid, key: number): [number, number] {
  const col = key % g.columns, row = Math.floor(key / g.columns);
  return [g.originLon + (col + 0.5) * g.cellDeg, g.originLat + (row + 0.5) * g.cellDeg];
}

export async function loadSites(url: string): Promise<RawSites> {
  return parseSites(await fetch(url).then((r) => r.json()));
}

export async function loadPopGrid(url: string): Promise<PopGrid> {
  return parsePopGrid(await fetch(url).then((r) => r.json()));
}
