// Setting up a world for a test or a check, never a player's path: forces put in place as if they
// had always stood there, with the tally recounted so every reader sees them at once.

import type { Sim } from '../src/engine/sim';
import { FORCE_KINDS, equipCell, forceCell, type EquipKind, type ForceKind } from '../src/engine/world';
import { EQUIP_LIST } from '../src/engine/kit';
import { forcesAt, kitAt, tallyOf, type TallyKind } from '../src/engine/formations';

/** After writing force or kit cells directly, many at once: count them into the tally again. */
export const recount = (sim: Sim) => tallyOf(sim.world.geo, sim.world.state, sim.tally);

export function setForce(sim: Sim, r: number, o: number, f: ForceKind, n: number) {
  sim.world.state.amount[forceCell(sim.world.geo, r, o, f)] = n;
  recount(sim);
}

export function setKit(sim: Sim, r: number, o: number, e: EquipKind, n: number) {
  sim.world.state.amount[equipCell(sim.world.geo, r, o, e)] = n;
  recount(sim);
}

/** Every nation's forces and kit in a region, gone. */
export function clearForces(sim: Sim, r: number) {
  const g = sim.world.geo, a = sim.world.state.amount;
  for (let o = 0; o < g.owners.length; o++) {
    for (let f = 0; f < FORCE_KINDS; f++) a[forceCell(g, r, o, f as ForceKind)] = 0;
    for (const e of EQUIP_LIST) a[equipCell(g, r, o, e)] = 0;
  }
  recount(sim);
}

export const forces = (sim: Sim, r: number, o: number, k: TallyKind) => forcesAt(sim.tally, sim.world.geo.owners.length, r, o, k);
export const kit = (sim: Sim, r: number, o: number, e: EquipKind) => kitAt(sim.tally, sim.world.geo.owners.length, r, o, e);
