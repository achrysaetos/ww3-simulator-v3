import type { Sim } from '../src/engine/sim';
import { MAX_FORMATIONS } from '../src/engine/world';
import { POSTURES } from '../src/engine/postures';

/**
 * Every formation of these nations takes its arm's war posture (counter, patrol, support), as an AI
 * nation at war chooses by its footing (will.md section 4.9). Tests about what such a war does set it
 * here until the will gives those orders itself.
 */
export function warPostures(sim: Sim, ...isos: string[]) {
  const g = sim.world.geo, f = sim.world.state.forms;
  for (const iso of isos) {
    const owner = g.owners.findIndex((o) => o.iso === iso);
    for (let arm = 0; arm < POSTURES.length; arm++) {
      const forms = [];
      for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === owner && f.arm[i] === arm) forms.push({ slot: i, gen: f.gen[i] });
      if (forms.length) sim.order({ owner, origin: 'will', act: { verb: 'posture', forms, posture: POSTURES[arm][1] } });
    }
  }
}
