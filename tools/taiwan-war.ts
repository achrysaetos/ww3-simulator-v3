// The Taiwan war sweep. Three starts on each seed: invade-taiwan with the US entering beside Taiwan on
// day 0 in a limited or a full war, and 'will', where Taiwan strikes Quanzhou on day 0 and the US
// enters by its own will. Every nation then follows its will. Prints, per seed and start, when China's
// troops first stand ashore, when its landing first puts LANDED ashore, how many stand there 30 and 120
// days after that, the districts China holds
// at the end, each nation's aircraft at the start and end with those lost and those given or received,
// and Taiwan's reservists called. Runs four at a time in child processes.
//
//   npx tsx tools/taiwan-war.ts [seeds] [days] [--start limited|full|will] [--json out.json]

import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSim } from '../src/engine/sim';
import { COMMIT, FORCE, FORM, KIND, MAX_FORMATIONS, cell, formCell, seatHolder } from '../src/engine/world';
import { TALLY, peopleOf } from '../src/engine/formations';
import { raw, sites } from './data';
import { SCENARIOS } from './scenario';
import { forces } from './setup';

const NATIONS = ['CHN', 'TWN', 'USA', 'JPN'] as const;
type Iso = (typeof NATIONS)[number];
interface Air { readonly start: number; readonly end: number; readonly lost: number; readonly given: number; readonly received: number }
type Start = 'limited' | 'full' | 'will';
const START: readonly Start[] = ['limited', 'full', 'will'];
/** Troops ashore that count as China's landing, past the first waves a January sea beats off. */
const LANDED = 20_000;
interface Run {
  readonly seed: number;
  readonly us: Start;
  readonly first: number;
  readonly landing: number;
  readonly ashore30: number;
  readonly ashore120: number;
  readonly held: number;
  readonly districts: number;
  readonly air: Record<Iso, Air>;
  readonly reservists: number;
  readonly usAtEnd: number;
}

function run(seed: number, days: number, us: Start): Run {
  const sim = createSim(raw, sites, { seed });
  const g = sim.world.geo, s = sim.world.state, f = s.forms, O = g.owners.length;
  const own = (iso: string) => g.owners.findIndex((o) => o.iso === iso);
  const chn = own('CHN'), twn = own('TWN'), usa = own('USA');
  if (us === 'will') {
    const base = g.regions.find((r) => s.holder[r.id] === twn && forces(sim, r.id, twn, TALLY.aircraft) > 0)!.id;
    sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: sim.pick(twn, base, 'air'), to: g.regions.find((r) => r.name === 'Quanzhou')!.id } });
  } else {
    sim.player = chn;
    SCENARIOS['invade-taiwan'].setup(sim);
    sim.player = -1;
    sim.order({ owner: usa, origin: 'will', act: { verb: 'enter', against: chn, level: us === 'full' ? COMMIT.full : COMMIT.limited, beside: twn, reasons: [] } });
  }
  const land = g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === twn).map((r) => r.id), onTaiwan = new Set(land);
  const pool = cell(seatHolder(g, twn), KIND.reservists), pool0 = s.amount[pool];
  const planes = (i: number) => s.amount[formCell(g, i, FORM.aircraft)];
  const ids = NATIONS.map(own);
  const start = ids.map((o) => { let x = 0; for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === o) x += planes(i); return x; });
  const given = ids.map(() => 0), received = ids.map(() => 0);
  const gen = new Int32Array(MAX_FORMATIONS), owner = new Int32Array(MAX_FORMATIONS), held0 = new Float64Array(MAX_FORMATIONS);
  const mark = () => { for (let i = 0; i < MAX_FORMATIONS; i++) { gen[i] = f.alive[i] ? f.gen[i] : -1; owner[i] = f.owner[i]; held0[i] = planes(i); } };
  mark();
  let first = -1, landing = -1, ashore30 = 0, ashore120 = 0;
  for (let d = 1; d <= days; d++) {
    sim.advance(1);
    for (let i = 0; i < MAX_FORMATIONS; i++) {
      if (gen[i] < 0 || !f.alive[i] || f.gen[i] !== gen[i] || f.owner[i] === owner[i]) continue;
      const a = ids.indexOf(owner[i]), b = ids.indexOf(f.owner[i]);
      if (a >= 0) given[a] += planes(i);
      if (b >= 0) received[b] += planes(i);
    }
    mark();
    let ashore = 0;
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === chn && f.arm[i] === FORCE.troops && onTaiwan.has(f.region[i])) ashore += peopleOf(g, s, i);
    if (first < 0 && ashore >= 1000) first = d;
    if (landing < 0 && ashore >= LANDED) landing = d;
    if (landing > 0 && d === landing + 30) ashore30 = ashore;
    if (landing > 0 && d === landing + 120) ashore120 = ashore;
  }
  const air = {} as Record<Iso, Air>;
  NATIONS.forEach((iso, n) => {
    let end = 0;
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === ids[n]) end += planes(i);
    air[iso] = { start: start[n], end, lost: start[n] + received[n] - given[n] - end, given: given[n], received: received[n] };
  });
  return {
    seed, us, first, landing, ashore30, ashore120, held: land.filter((r) => s.holder[r] === chn).length, districts: land.length,
    air, reservists: pool0 - s.amount[pool], usAtEnd: s.commit[usa * O + chn],
  };
}

const args = process.argv.slice(2);
if (args[0] === '--one') {
  process.stdout.write(JSON.stringify(run(Number(args[1]), Number(args[2]), args[3] as Start)));
} else {
  const seeds = Number(args[0] ?? 8), days = Number(args[1] ?? 365);
  const json = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
  const self = fileURLToPath(import.meta.url);
  const one = ([seed, us]: [number, Start]) => new Promise<Run>((done, fail) => {
    const child = spawn('npx', ['--no-install', 'tsx', self, '--one', String(seed), String(days), us], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.on('close', (code) => (code === 0 ? done(JSON.parse(out.slice(out.lastIndexOf('{"seed"')))) : fail(new Error(`seed ${seed} ${us} exited ${code}`))));
  });
  const queue: [number, Start][] = [];
  const starts = args.includes('--start') ? [args[args.indexOf('--start') + 1] as Start] : START;
  for (const us of starts) for (let k = 1; k <= seeds; k++) queue.push([k, us]);
  const all: Run[] = [];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let n = queue.shift(); n; n = queue.shift()) all.push(await one(n)); }));
  all.sort((a, b) => START.indexOf(a.us) - START.indexOf(b.us) || a.seed - b.seed);
  const k = (x: number) => `${(x / 1000).toFixed(1)}k`;
  const ac = (a: Air) => `${Math.round(a.start)}>${Math.round(a.end)} lost ${Math.round(a.lost)}${a.received >= 1 ? ` got ${Math.round(a.received)}` : ''}${a.given >= 1 ? ` gave ${Math.round(a.given)}` : ''}`;
  console.log(`Taiwan war, ${seeds} seeds x ${days} days (measured); limited and full: invade-taiwan with the US in on day 0; will: Taiwan strikes Quanzhou`);
  for (const r of all) {
    console.log(`${r.us.padEnd(7)} seed ${r.seed}  first ashore d${r.first}  landing d${r.landing}  ashore +30 ${k(r.ashore30)} +120 ${k(r.ashore120)}  held ${r.held}/${r.districts}  TWN reservists ${k(r.reservists)}  US at end ${['none', 'limited', 'full'][r.usAtEnd]}`);
    console.log(`    aircraft ${NATIONS.map((n) => `${n} ${ac(r.air[n])}`).join(' | ')}`);
  }
  if (json) writeFileSync(json, JSON.stringify(all, null, 1));
}
