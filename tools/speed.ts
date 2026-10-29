// The speed lever: run the believable year N times alone, one process each, and print every run's
// CPU, the min and median, the load average, and the two fingerprints a speed change must not move
// (the untouched year on seed 1 and the invade-taiwan scenario).
//
//   npx tsx tools/speed.ts [runs=3] [taiwan days=120]      (runs 0: the fingerprints only)

import { spawnSync } from 'node:child_process';
import { loadavg } from 'node:os';
import { createSim } from '../src/engine/sim';
import { SCENARIOS } from './scenario';
import { raw, sites } from './data';

const runs = Number(process.argv[2] ?? 3), taiwanDays = Number(process.argv[3] ?? 120);
const load = () => loadavg().map((x) => x.toFixed(2)).join(' ');

const cpus: number[] = [], prints = new Set<string>();
for (let i = 0; i < runs; i++) {
  const before = load();
  const out = spawnSync('npx', ['--no-install', 'tsx', 'tools/year.ts'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } }).stdout;
  const m = /in (\d+) ms wall, (\d+) ms CPU .*fingerprint (\S+)/.exec(out);
  if (!m) throw new Error(`year.ts printed no timing line:\n${out}`);
  cpus.push(Number(m[2]));
  prints.add(m[3]);
  console.log(`run ${i + 1}: ${m[2]} ms CPU, ${m[1]} ms wall, load before ${before}`);
}
if (runs) {
  const sorted = [...cpus].sort((a, b) => a - b);
  console.log(`CPU min ${sorted[0]} ms, median ${sorted[Math.floor(sorted.length / 2)]} ms, ${cpus.filter((c) => c < 4500).length}/${runs} under 4500, load now ${load()}`);
}
const year = createSim(raw, sites, { seed: 1 });
year.advance(365);
prints.add(year.fingerprint());
console.log(`year fingerprint (seed 1): ${[...prints].join(' / ')}${prints.size > 1 ? ' DIFFER' : ''}`);

const sc = SCENARIOS['invade-taiwan'], sim = createSim(raw, sites);
sim.player = sim.world.geo.owners.findIndex((o) => o.iso === sc.player);
sc.setup(sim);
for (let d = 1; d <= taiwanDays; d++) { sc.daily?.(sim, d); sim.advance(1); }
console.log(`invade-taiwan fingerprint (${taiwanDays} days): ${sim.fingerprint()}`);
