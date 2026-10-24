// What a nation can see. Its own regions and forces exactly; foreign forces only where its land,
// forces or watchers reach; and even then as estimates. The map and the AI read through this.

import { FORCE_KINDS, forceBase, type World } from './world';

/** Per region: 2 = own, 1 = watched (adjacent to own land or forces, or within reach at sea), 0 = unseen. */
export function sight(w: World, owner: number): Uint8Array {
  const g = w.geo, s = w.state, R = g.regions.length, O = g.owners.length;
  const out = new Uint8Array(R);
  if (owner < 0) return out.fill(2);
  const fb = forceBase(g);
  const hasForces = (r: number) => {
    const base = fb + (r * O + owner) * FORCE_KINDS;
    return s.amount[base] + s.amount[base + 1] + s.amount[base + 2] > 0;
  };
  for (let r = 0; r < R; r++) if (s.holder[r] === owner) out[r] = 2;
  const eyes: number[] = [];
  for (let r = 0; r < R; r++) if (out[r] === 2 || hasForces(r)) eyes.push(r);
  // Each eye sees its neighbours; ships and coasts see two zones out to sea.
  for (const r of eyes) {
    if (out[r] === 0) out[r] = 1;
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]];
      const v = l.a === r ? l.b : l.a;
      if (out[v] === 0) out[v] = 1;
      if (g.regions[v].kind === 'sea') {
        for (let k2 = g.adjStart[v]; k2 < g.adjStart[v + 1]; k2++) {
          const l2 = g.links[g.adjLink[k2]];
          const u = l2.a === v ? l2.b : l2.a;
          if (out[u] === 0 && g.regions[u].kind === 'sea') out[u] = 1;
        }
      }
    }
  }
  return out;
}

/** A foreign force total as a watcher would estimate it: rounded to two significant figures. */
export function estimate(x: number): number {
  if (x <= 0) return 0;
  const mag = Math.pow(10, Math.floor(Math.log10(x)) - 1);
  return Math.round(x / mag) * mag;
}
