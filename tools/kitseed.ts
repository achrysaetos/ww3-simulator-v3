// Until the snapshot carries real inventories, tools can field equipment at each army's doctrine
// mix (KIT perThousand) wherever its troops stand, and give every region arms works worth half a
// percent of its output capacity (guess: the arms industries of the US and China turn over about
// that share of their output), to exercise the kit laws in whole games.

import type { Sim } from '../src/engine/sim';
import { FORCE, KIND, cell, equipCell, forceCell } from '../src/engine/world';
import { EQUIP_LIST, KIT } from '../src/engine/kit';

export function seedKit(sim: Sim) {
  const g = sim.world.geo, s = sim.world.state;
  for (const r of g.regions) s.amount[cell(r.id, KIND.arms)] = 0.005 * s.amount[cell(r.id, KIND.capacity)];
  for (const r of g.regions) for (let o = 0; o < g.owners.length; o++) {
    const troops = s.amount[forceCell(g, r.id, o, FORCE.troops)];
    if (troops <= 0) continue;
    for (const e of EQUIP_LIST) s.amount[equipCell(g, r.id, o, e)] = (troops / 1000) * KIT[e].perThousand.value;
  }
}
