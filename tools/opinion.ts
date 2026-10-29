// Watch what each deep nation's people believe through one of the scenarios in tools/scenario.ts:
// backing for the government and for the war, casualties per million, and every political turn.
//
//   npx tsx tools/opinion.ts [scenario] [days] [every]

import { createSim } from '../src/engine/sim';
import { nationalShares } from '../src/engine/beliefs';
import { peopleIn } from '../src/engine/world';
import { raw, sites } from './data';
import { SCENARIOS } from './scenario';

const name = process.argv[2] ?? 'invade-taiwan';
const days = Number(process.argv[3] ?? 365);
const every = Number(process.argv[4] ?? 30);
const sc = SCENARIOS[name];
if (!sc) throw new Error(`unknown scenario ${name}; try ${Object.keys(SCENARIOS).join(', ')}`);
const sim = createSim(raw, sites);
const g = sim.world.geo, s = sim.world.state;
sim.player = g.owners.findIndex((o) => o.iso === sc.player);
sc.setup(sim);
const deep = g.owners.filter((o) => g.beliefSeed[o.id * 3] >= 0);
const home = deep.map((o) => g.regions.reduce((a, r) => a + (g.homeOwner[r.id] === o.id ? peopleIn(s, r.id) : 0), 0));
console.log(`${name}, the player is ${sc.player}. Per nation: % backing the government / % backing the war / casualties per million`);
console.log(['day', ...deep.map((o) => o.iso.padStart(16))].join(' '));
for (let d = 1; d <= days; d++) {
  sc.daily?.(sim, d);
  const [rep] = sim.advance(1);
  for (const e of rep.politics) console.log(`  day ${d}: ${g.owners[e.owner].iso} ${e.kind}`);
  if (d % every !== 0) continue;
  const sh = nationalShares(g, s);
  const cols = deep.map((o, i) => {
    const b = sh[o.id * 3], w = sh[o.id * 3 + 1];
    return `${(b * 100).toFixed(0)}/${(w * 100).toFixed(0)}/${((s.casualties[o.id] / home[i]) * 1e6).toFixed(0)}`.padStart(16);
  });
  console.log([String(d).padStart(3), ...cols].join(' '));
}
