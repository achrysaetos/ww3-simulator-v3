// The one gate: types, unit tests, the believable year, personas, fuzz and the sanity checks, run one
// after another so no step's timing competes with another's. Prints a summary line per step, and a
// failing step's whole output. Exits non-zero when any step fails.
//
//   npm run check

import { spawnSync } from 'node:child_process';

/** Each step: its name, its command, and the line of its output that summarises it (default: the last). */
const STEPS: [string, string[], RegExp?][] = [
  ['types', ['tsc', '--noEmit']],
  ['unit tests', ['vitest', 'run'], /^\s*Tests\s/],
  ['believable year', ['tsx', 'tools/year.ts']],
  ['personas', ['tsx', 'tools/personas.ts']],
  ['fuzz', ['tsx', 'tools/fuzz.ts', '20', '120']],
  ['sanity', ['tsx', 'tools/sanity.ts']],
];

let failed = 0;
for (const [name, [bin, ...args], summary] of STEPS) {
  const t0 = performance.now();
  const run = spawnSync('npx', ['--no-install', bin, ...args], { encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, NO_COLOR: '1' } });
  const out = `${run.stdout}${run.stderr}`.trimEnd(), ok = run.status === 0;
  if (!ok) { failed++; console.log(out); }
  const lines = out.split('\n').filter((l) => l.trim());
  const last = (summary ? lines.filter((l) => summary.test(l)).at(-1) : lines.at(-1))?.trim().replace(/\s+/g, ' ') ?? 'no output';
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name.padEnd(16)} ${((performance.now() - t0) / 1000).toFixed(0).padStart(4)} s  ${last}`);
}
console.log(failed ? `\n${failed} of ${STEPS.length} steps failed` : `\nall ${STEPS.length} steps pass`);
process.exit(failed ? 1 : 0);
