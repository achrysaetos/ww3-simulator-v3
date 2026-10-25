// Real places for drawing: data-build/out/sites.json (cities, ports, power plants, refineries,
// airports, naval bases, rail lines).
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

export function parseSites(raw: unknown): RawSites {
  const r = raw as RawSites;
  if (!r || !Array.isArray(r.sites) || !Array.isArray(r.rails) || typeof r.sources !== 'object') {
    throw new Error('sites.json: sites, rails and sources are required');
  }
  const unknown = r.sites.find((s) => !(s.src in r.sources));
  if (unknown) throw new Error(`sites.json: ${unknown.name} names unknown source ${unknown.src}`);
  return r;
}

export async function loadSites(url: string): Promise<RawSites> {
  return parseSites(await fetch(url).then((r) => r.json()));
}
