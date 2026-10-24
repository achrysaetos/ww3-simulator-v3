// The believable-year gate: run the untouched world for a year with no player and check it against
// real figures. Prints a table and exits non-zero when any check fails.
//
//   npx tsx tools/year.ts [days] [--json out.json]

import { readFileSync, writeFileSync } from 'node:fs';
import { createSim } from '../src/engine/sim';
import type { RawWorld } from '../src/engine/snapshot';
import { KIND, cell, moodOf } from '../src/engine/world';
import { checkYear, type YearRun } from '../src/engine/harness';

const days = Number(process.argv[2] ?? 365);
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const raw = JSON.parse(readFileSync(new URL('../data-build/out/world.json', import.meta.url), 'utf8')) as RawWorld;

const t0 = performance.now();
const sim = createSim(raw);
const run: YearRun = { sim, days, reports: [] };
run.reports = sim.advance(days);
const ms = performance.now() - t0;
const again = createSim(raw);
again.advance(days);

const result = checkYear(run);
result.checks.push({
  owner: 'all', name: 'same result twice', got: again.fingerprint(), want: sim.fingerprint(),
  pass: again.fingerprint() === sim.fingerprint(),
});
result.checks.push({ owner: 'all', name: `ms per simulated year`, got: (ms / days) * 365, want: '< 3000', pass: (ms / days) * 365 < 3000 });

const w = sim.world;
const pad = (x: unknown, n: number) => String(x).padEnd(n).slice(0, n);
console.log(`${pad('owner', 6)} ${pad('check', 34)} ${pad('got', 16)} ${pad('want', 22)} pass`);
for (const c of result.checks) {
  const got = typeof c.got === 'number' ? c.got.toFixed(3) : c.got;
  console.log(`${pad(c.owner, 6)} ${pad(c.name, 34)} ${pad(got, 16)} ${pad(c.want, 22)} ${c.pass ? 'yes' : 'NO'}`);
}
const failed = result.checks.filter((c) => !c.pass).length;
console.log(`\n${result.checks.length - failed}/${result.checks.length} checks pass, ${days} days in ${ms.toFixed(0)} ms`);
if (jsonOut) {
  const sample = w.geo.regions.filter((r) => r.kind === 'land').slice(0, 5).map((r) => ({
    name: r.name, people: w.state.amount[cell(r.id, KIND.people)], mood: moodOf(w, r.id),
    food: w.state.amount[cell(r.id, KIND.food)], energy: w.state.amount[cell(r.id, KIND.energy)],
  }));
  writeFileSync(jsonOut, JSON.stringify({ checks: result.checks, sample }, null, 1));
}
process.exit(failed ? 1 : 0);
