// Kit silhouettes in the printed-atlas style: side views on a 24 by 12 grid, filled in a nation's ink.

export type Kit = 'tank' | 'ifv' | 'rocket' | 'gun' | 'sam' | 'ship' | 'amphib' | 'carrier' | 'jet';

export const KIT_PATH: Record<Kit, string> = {
  tank: 'M2.2 8.6 L4.2 6 H18.6 L21.4 8.6 Z M3.4 8.8 H20.2 A1.6 1.6 0 0 1 20.2 12 H3.4 A1.6 1.6 0 0 1 3.4 8.8 Z M7.6 6 L9 3.6 H14.4 L16 6 Z M14.6 4.2 H23.6 V5.1 H14.6 Z',
  ifv: 'M1.6 9 L3 5.6 H16.6 L21.4 8 V9.6 H1.6 Z M8.4 5.6 V4 H13 V5.6 Z M13 4.4 H18.6 V5.1 H13 Z M3.2 10.4 a1.4 1.4 0 1 0 2.8 0 a1.4 1.4 0 1 0 -2.8 0 Z M7.6 10.4 a1.4 1.4 0 1 0 2.8 0 a1.4 1.4 0 1 0 -2.8 0 Z M12 10.4 a1.4 1.4 0 1 0 2.8 0 a1.4 1.4 0 1 0 -2.8 0 Z M16.4 10.4 a1.4 1.4 0 1 0 2.8 0 a1.4 1.4 0 1 0 -2.8 0 Z',
  rocket: 'M0.6 9.4 V5.4 H4.2 L5.4 7.2 V9.4 Z M5.4 8 H23.4 V9.4 H5.4 Z M6 3.4 H21.4 L23.8 5 L21.4 6.6 H6 Z M7.2 6.6 V8 H8.4 V6.6 Z M17.6 6.6 V8 H18.8 V6.6 Z M2 10.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z M8.6 10.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z M12.2 10.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z M17.4 10.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z M20.8 10.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z',
  gun: 'M2.2 8.6 L4 6.2 H18.4 L20.6 8.6 Z M3.2 8.8 H19.6 A1.6 1.6 0 0 1 19.6 12 H3.2 A1.6 1.6 0 0 1 3.2 8.8 Z M6.4 6.2 V3.2 H14.8 L16.4 6.2 Z M14.6 3.6 L23.2 0.6 L23.6 1.5 L15.2 4.6 Z',
  sam: 'M0.8 9.2 V5.4 H4.4 L5.6 7.2 V9.2 Z M5.6 7.6 H22.8 V9.2 H5.6 Z M7.8 7.4 L17.6 2.2 L19.4 5.2 L9.8 7.6 Z M2.2 10.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z M10.6 10.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z M17.6 10.6 a1.3 1.3 0 1 0 2.6 0 a1.3 1.3 0 1 0 -2.6 0 Z',
  ship: 'M0.4 7 H23.6 L21.4 10.6 H3.2 Z M7.4 7 V4.6 H10.4 V2.6 H13.2 V4.6 H15.6 V7 Z M11.4 2.6 V0.4 H12.2 V2.6 Z M18.2 7 V6 H20 V7 Z M3.6 7 V6.2 H5.4 V7 Z',
  amphib: 'M0.4 4.6 H23.6 V6 L21.6 10.6 H3.4 L1.2 6 Z M14.6 4.6 V1.4 H17.6 V4.6 Z M16 1.4 V0.2 H16.6 V1.4 Z',
  carrier: 'M0.2 4.4 H23.8 L22.2 5.6 L20.6 9.8 H4 L1.2 5.6 Z M15.4 4.4 V1.2 H18 V4.4 Z',
  jet: 'M23.6 6 L20.2 5.1 L15.2 4.7 L10.2 0.6 H8.6 L10.6 4.5 L4.2 4.7 L1.6 1.8 H0.6 L1.3 6 L0.6 10.2 H1.6 L4.2 7.3 L10.6 7.5 L8.6 11.4 H10.2 L15.2 7.3 L20.2 6.9 Z',
};

const paths = new Map<Kit, Path2D>();

/** The silhouette as a path on the 24 by 12 grid, built once. */
export function kitPath(kit: Kit): Path2D {
  let p = paths.get(kit);
  if (!p) paths.set(kit, (p = new Path2D(KIT_PATH[kit])));
  return p;
}

/** The silhouette as inline SVG, for the panel. */
export const kitSvg = (kit: Kit, ink: string) => `<svg class="kit" viewBox="-1 -1 26 14" aria-hidden="true"><path d="${KIT_PATH[kit]}" fill="${ink}"/></svg>`;
