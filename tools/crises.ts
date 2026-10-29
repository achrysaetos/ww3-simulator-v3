// The crisis sweep: untouched games over many seeds, and what every AI nation did on the ladder below
// war in each: claims pressed, quarantines, who escorted, how each crisis ended and why, and wars, with
// their days. Prints one row per seed and a summary against designs/ladder.md section 3's targets.
// Seeds run four at a time in child processes.
//
//   npx tsx tools/crises.ts [seeds] [days] [--json out.json]

import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSim } from '../src/engine/sim';
import { AIM } from '../src/engine/aims';
import { FOOTING, STANCE } from '../src/engine/world';
import { raw, sites } from './data';

interface Event { readonly day: number; readonly what: string }
interface Seed {
  readonly seed: number;
  readonly presses: number;
  readonly quarantines: number;
  readonly escorted: number;
  readonly wars: number;
  /** Wars begun fewer than 60 days after the starter set its aim. */
  readonly rushed: number;
  /** Zone-days of Chinese forces in Taiwan's waters, and the share of weeks with any. */
  readonly presence: number;
  readonly weeks: number;
  /** Least share of its people's power need Taiwan's grid met in a quarantine's weekly line, or 1. */
  readonly dark: number;
  readonly events: readonly Event[];
}

/** One untouched game: what the ladder did in it. */
function sweep(seed: number, days: number): Seed {
  const sim = createSim(raw, sites, { seed });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const iso = (o: number) => g.owners[o].iso, chn = g.owners.findIndex((o) => o.iso === 'CHN'), twn = g.owners.findIndex((o) => o.iso === 'TWN');
  const events: Event[] = [], aimed = new Map<number, number>(), escorts = new Map<string, Set<number>>();
  let presses = 0, quarantines = 0, wars = 0, rushed = 0, presence = 0, dark = 1;
  const weeks = new Set<number>();
  const aim = Int8Array.from(s.aim), footing = Uint8Array.from(s.footing), stance = Uint8Array.from(s.stance);
  for (let d = 0; d < days; d++) {
    const r = sim.advance(1)[0], day = s.day;
    for (const p of r.presence) if (p.by === chn && p.on === twn) { presence++; weeks.add(Math.floor((day - 1) / 7)); }
    for (const w of r.words) {
      if (w.kind === 'step') {
        const by = w.backers.map((x) => `${iso(x.b)}${x.level ? `:${x.level}` : ''}`).join(',');
        events.push({ day, what: `${iso(w.owner)} ${w.to === 'quarantine' ? 'quarantines' : 'stands down from'} ${iso(w.toward)}${w.rung === 'quarantine' && w.to !== 'quarantine' ? ' (quarantine)' : ''}: ${w.why}${by ? ` [${by}]` : ''}` });
      }
      if (w.kind === 'quarantine') {
        if (w.toward === twn) dark = Math.min(dark, w.power);
        const key = `${w.owner}:${w.toward}:${s.footingDay[w.owner * O + w.toward]}`, by = escorts.get(key) ?? escorts.set(key, new Set()).get(key)!;
        for (const e of w.escorts) {
          if (by.has(e)) continue;
          by.add(e);
          events.push({ day, what: `${iso(e)} escorts ${iso(w.toward)}'s tankers (${Math.round(w.inspected * 100)}% turned back)` });
        }
      }
    }
    for (let o = 0; o < O; o++) {
      if (s.aim[o] !== aim[o] && s.aim[o] === AIM.take && !g.owners.some((_, b) => s.stance[o * O + b] === STANCE.war)) {
        presses++;
        aimed.set(o, day);
        events.push({ day, what: `${iso(o)} presses its claim on ${iso(s.holder[s.aimAt[o]])} at ${g.regions[s.aimAt[o]].name}` });
      }
      for (let b = 0; b < O; b++) {
        const i = o * O + b;
        if (s.footing[i] === FOOTING.quarantine && footing[i] !== FOOTING.quarantine) quarantines++;
        if (s.stance[i] === STANCE.war && stance[i] !== STANCE.war && s.started[i]) {
          wars++;
          const since = aimed.has(o) ? day - aimed.get(o)! : Infinity;
          if (since < 60) rushed++;
          events.push({ day, what: `${iso(o)} starts a war on ${iso(b)}${Number.isFinite(since) ? `, ${since} days after its aim` : ', with no aim'}` });
        }
      }
    }
    aim.set(s.aim); footing.set(s.footing); stance.set(s.stance);
  }
  const escorted = [...escorts.values()].filter((x) => x.size > 0).length;
  return { seed, presses, quarantines, escorted, wars, rushed, presence, weeks: weeks.size / Math.floor(days / 7), dark, events };
}

const args = process.argv.slice(2);
if (args[0] === '--one') {
  process.stdout.write(JSON.stringify(sweep(Number(args[1]), Number(args[2]))));
} else {
  const seeds = Number(args[0] ?? 20), days = Number(args[1] ?? 730);
  const json = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
  const self = fileURLToPath(import.meta.url);
  const one = (seed: number) => new Promise<Seed>((done, fail) => {
    const child = spawn('npx', ['--no-install', 'tsx', self, '--one', String(seed), String(days)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.on('close', (code) => (code === 0 ? done(JSON.parse(out)) : fail(new Error(`seed ${seed} exited ${code}`))));
  });
  const all: Seed[] = [];
  const queue = Array.from({ length: seeds }, (_, k) => k + 1);
  await Promise.all(Array.from({ length: 4 }, async () => { for (let n = queue.shift(); n !== undefined; n = queue.shift()) all.push(await one(n)); }));
  all.sort((a, b) => a.seed - b.seed);
  for (const r of all) {
    console.log(`seed ${String(r.seed).padStart(2)}  presses ${r.presses}  quarantines ${r.quarantines}  escorted ${r.escorted}  wars ${r.wars}  presence ${r.presence} zone-days, ${Math.round(r.weeks * 100)}% of weeks  grid ${Math.round(r.dark * 100)}%`);
    for (const e of r.events) console.log(`    day ${String(e.day).padStart(3)}  ${e.what}`);
  }
  const n = (f: (r: Seed) => boolean) => all.filter(f).length;
  const range = (xs: number[]) => `${Math.min(...xs)} to ${Math.max(...xs)}`;
  const broken = all.reduce((a, r) => a + r.events.filter((e) => / \(quarantine\): escorted/.test(e.what)).length, 0);
  console.log(`\n${seeds} seeds x ${days} days (measured), against designs/ladder.md section 3 (targets are guesses):`);
  console.log(`  presence near Taiwan every week   ${n((r) => r.weeks >= 0.99)} of ${seeds} seeds            target 20 of 20`);
  console.log(`  presence zone-days per seed       ${range(all.map((r) => r.presence))}             target 100 to 300`);
  console.log(`  seeds with a press                ${n((r) => r.presses > 0)} (${all.reduce((a, r) => a + r.presses, 0)} presses)           target 5 to 8`);
  console.log(`  seeds with a quarantine           ${n((r) => r.quarantines > 0)} (${all.reduce((a, r) => a + r.quarantines, 0)} quarantines)       target 2 to 5`);
  console.log(`  quarantines lifted for escorts    ${broken}                          target most of them`);
  console.log(`  seeds with a war of choice        ${n((r) => r.wars > 0)}                          target 0 to 2`);
  console.log(`  wars under 60 days after an aim   ${all.reduce((a, r) => a + r.rushed, 0)}                          must be 0`);
  console.log(`  least Taiwan grid in a quarantine ${Math.round(Math.min(...all.map((r) => r.dark)) * 100)}%`);
  if (json) writeFileSync(json, JSON.stringify(all, null, 1));
}
