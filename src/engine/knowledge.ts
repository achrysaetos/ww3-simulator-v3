// What a nation can see. Its own regions and forces exactly, and foreign forces on its own ground;
// foreign forces where its land or forces reach, as close estimates; and, for a nation whose own or an ally's imaging satellites
// look down, everywhere else as rough ones. The map and the AI read through this.

import { FORCE_KINDS, STANCE, forceBase, type World } from './world';

export const SIGHT = { unseen: 0, orbit: 1, watched: 2, own: 3 } as const;

/** Per region: own, watched (next to own land or forces, or within reach at sea), seen from orbit, or unseen. */
export function sight(w: World, owner: number): Uint8Array {
  const g = w.geo, s = w.state, R = g.regions.length, O = g.owners.length;
  const out = new Uint8Array(R);
  if (owner < 0) return out.fill(SIGHT.own);
  const fb = forceBase(g);
  const hasForces = (r: number) => {
    const base = fb + (r * O + owner) * FORCE_KINDS;
    return s.amount[base] + s.amount[base + 1] + s.amount[base + 2] > 0;
  };
  for (let r = 0; r < R; r++) if (s.holder[r] === owner) out[r] = SIGHT.own;
  const eyes: number[] = [];
  for (let r = 0; r < R; r++) if (out[r] === SIGHT.own || hasForces(r)) eyes.push(r);
  // Each eye sees its neighbours; ships and coasts see two zones out to sea.
  for (const r of eyes) {
    if (out[r] === SIGHT.unseen) out[r] = SIGHT.watched;
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]];
      const v = l.a === r ? l.b : l.a;
      if (out[v] === SIGHT.unseen) out[v] = SIGHT.watched;
      if (g.regions[v].kind === 'sea') {
        for (let k2 = g.adjStart[v]; k2 < g.adjStart[v + 1]; k2++) {
          const l2 = g.links[g.adjLink[k2]];
          const u = l2.a === v ? l2.b : l2.a;
          if (out[u] === SIGHT.unseen && g.regions[u].kind === 'sea') out[u] = SIGHT.watched;
        }
      }
    }
  }
  let orbit = g.satellites[owner];
  for (let b = 0; b < O && !orbit; b++) if (s.stance[owner * O + b] === STANCE.ally) orbit = g.satellites[b];
  if (orbit) for (let r = 0; r < R; r++) if (out[r] === SIGHT.unseen) out[r] = SIGHT.orbit;
  return out;
}

/**
 * A foreign force total as a watcher would estimate it: two significant figures up close, one from
 * orbit, and exact on the nation's own ground, where it counts every foreign soldier.
 */
export function estimate(x: number, seen: number): number {
  if (x <= 0 || seen === SIGHT.unseen) return 0;
  if (seen === SIGHT.own) return x;
  const mag = Math.pow(10, Math.floor(Math.log10(x)) - (seen === SIGHT.orbit ? 0 : 1));
  return Math.round(x / mag) * mag;
}
