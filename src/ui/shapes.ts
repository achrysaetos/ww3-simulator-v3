// The map's drawable shapes, built once from the geometry file: an outline per region, a centre
// per region, and the line between each pair of land neighbours for frontiers.

import type { Geography } from '../engine/world';

interface Feature { id: number; geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] } }
interface Border { link: number; geometry: { type: string; coordinates: unknown } }
export interface Geometry { features: Feature[]; borders: Border[] }

export interface Shapes {
  readonly paths: Path2D[];
  readonly centre: [number, number][];
  /** Per region: its bounding box in world coordinates, [x0, y0, x1, y1]. */
  readonly bounds: [number, number, number, number][];
  /** Per region: every vertex of its outline, flat [x, y, x, y, ...]. */
  readonly outline: Float32Array[];
  readonly borders: { link: number; path: Path2D }[];
}

const LON0 = 118, LAT0 = 32, COS0 = Math.cos((LAT0 * Math.PI) / 180);
export const project = (lon: number, lat: number): [number, number] => [(lon - LON0) * COS0, -(lat - LAT0)];
export const unproject = (x: number, y: number): [number, number] => [x / COS0 + LON0, LAT0 - y];

export function buildShapes(g: Geography, geometry: Geometry): Shapes {
  const paths: Path2D[] = [], centre: [number, number][] = [], borders: Shapes['borders'] = [];
  const bounds: Shapes['bounds'] = [];
  const vertices: number[][] = g.regions.map(() => []);
  for (const r of g.regions) {
    paths[r.id] = new Path2D();
    centre[r.id] = project(r.lon, r.lat);
    bounds[r.id] = [Infinity, Infinity, -Infinity, -Infinity];
  }
  const trace = (p: Path2D, line: number[][], box?: [number, number, number, number]) => line.forEach(([lon, lat], i) => {
    const [x, y] = project(lon, lat);
    if (box) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
    if (i === 0) p.moveTo(x, y); else p.lineTo(x, y);
  });
  for (const f of geometry.features) {
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][][];
    for (const poly of polys) for (const ring of poly) {
      trace(paths[f.id], ring, bounds[f.id]);
      for (const [lon, lat] of ring) vertices[f.id].push(...project(lon, lat));
      paths[f.id].closePath();
    }
  }
  for (const b of geometry.borders) {
    const p = new Path2D();
    for (const line of lineStrings(b.geometry)) trace(p, line);
    borders.push({ link: b.link, path: p });
  }
  return { paths, centre, bounds, outline: vertices.map((v) => Float32Array.from(v)), borders };
}

function lineStrings(geom: { type: string; coordinates: unknown }): number[][][] {
  if (geom.type === 'LineString') return [geom.coordinates as number[][]];
  if (geom.type === 'MultiLineString') return geom.coordinates as number[][][];
  if (geom.type === 'GeometryCollection') return ((geom as unknown as { geometries: { type: string; coordinates: unknown }[] }).geometries).flatMap(lineStrings);
  return [];
}
