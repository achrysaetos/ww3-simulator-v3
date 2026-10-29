// The believable-year gate: run the untouched world for a year with no player and check it against
// real figures. Prints a table and exits non-zero when any check fails.
//
//   npx tsx tools/year.ts [days] [--json out.json]

import { writeFileSync } from 'node:fs';
import { createSim } from '../src/engine/sim';
import { KIND, cell, shareOf, peopleIn } from '../src/engine/world';
import { checkYear, yearDay, type YearDay, type YearRun } from '../src/engine/harness';
import { raw, sites } from './data';

const days = Number(process.argv[2] ?? 365);
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;

// The year runs twice on one seed, for the determinism check, and the faster run's CPU time is the
// timing: unlike wall time it barely moves when other processes load the machine. A third run on
// another seed must pass every check too, and end somewhere else.
// Every world is made before any year runs. Building a second world from the same object literals
// widens the field types V8 recorded on the first, which throws away the code compiled for every law;
// the game makes one world, so a year timed after that would count a recompile no player pays.
const timed = <T>(f: () => T) => {
  const c = process.cpuUsage(), t = performance.now();
  const out = f(), cpu = process.cpuUsage(c);
  return { out, cpu: (cpu.user + cpu.system) / 1000, wall: performance.now() - t };
};
const made = [1, 1, 2].map((seed) => timed(() => createSim(raw, sites, { seed })));
const year = ({ out: sim, cpu, wall }: (typeof made)[number]) => {
  const run = timed((): YearRun => {
    const reports: YearDay[] = [];
    for (let d = 0; d < days; d++) reports.push(yearDay(sim.advance(1)[0]));
    return { sim, days, reports };
  });
  return { out: run.out, cpu: cpu + run.cpu, wall: wall + run.wall };
};
const one = year(made[0]), two = year(made[1]), other = year(made[2]).out;
const run = one.out, sim = run.sim, again = two.out.sim;
const ms = Math.min(one.wall, two.wall), cpu = Math.min(one.cpu, two.cpu);

const result = checkYear(run);
for (const c of checkYear(other).checks) result.checks.push({ ...c, name: `seed 2: ${c.name}` });
result.checks.push({
  owner: 'all', name: 'same result twice', got: again.fingerprint(), want: sim.fingerprint(),
  pass: again.fingerprint() === sim.fingerprint(),
});
result.checks.push({
  owner: 'all', name: 'another seed, another result', got: other.sim.fingerprint(), want: `not ${sim.fingerprint()}`,
  pass: other.sim.fingerprint() !== sim.fingerprint(),
});
result.checks.push({ owner: 'all', name: 'CPU ms per year, best of 2', got: (cpu / days) * 365, want: '< 4500', pass: (cpu / days) * 365 < 4500 });

const w = sim.world;
const pad = (x: unknown, n: number) => String(x).padEnd(n).slice(0, n);
console.log(`${pad('owner', 6)} ${pad('check', 44)} ${pad('got', 16)} ${pad('want', 22)} pass`);
for (const c of result.checks) {
  const got = typeof c.got === 'number' ? c.got.toFixed(3) : c.got;
  console.log(`${pad(c.owner, 6)} ${pad(c.name, 44)} ${pad(got, 16)} ${pad(c.want, 22)} ${c.pass ? 'yes' : 'NO'}`);
}
const failed = result.checks.filter((c) => !c.pass).length;
console.log(`\n${result.checks.length - failed}/${result.checks.length} checks pass, ${days} days in ${ms.toFixed(0)} ms wall, ${cpu.toFixed(0)} ms CPU (faster of 2 runs on seed 1), fingerprint ${sim.fingerprint()}`);
if (jsonOut) {
  const sample = w.geo.regions.filter((r) => r.kind === 'land').slice(0, 5).map((r) => ({
    name: r.name, people: peopleIn(w.state, r.id), mood: shareOf(w.state, r.id, KIND.backing),
    food: w.state.amount[cell(r.id, KIND.food)], fuel: w.state.amount[cell(r.id, KIND.fuel)],
  }));
  writeFileSync(jsonOut, JSON.stringify({ checks: result.checks, sample }, null, 1));
}
process.exit(failed ? 1 : 0);
