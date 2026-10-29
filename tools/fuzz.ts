// Strange games by the thousand: random nations give random orders, sensible and absurd, and after
// every day the world is checked against rules that hold in any game. A broken rule prints the seed
// and the orders that led to it, so the game can be replayed. Exits non-zero on any broken rule.
//
//   npx tsx tools/fuzz.ts [games] [days] [--seed N] [--verbose]

import { createSim, type Sim } from '../src/engine/sim';
import type { Act, FormRef, Order } from '../src/engine/orders';
import { AIM } from '../src/engine/aims';
import { KIND, SETTINGS, STANCE, cell, seatHolder, peopleIn } from '../src/engine/world';
import { raw, sites } from './data';
import { forces } from './setup';
import { MAX_FORMATIONS, TALLY, forceTotal, type TallyKind } from '../src/engine/formations';


/** mulberry32: small, seedable, and the same on every machine. */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)] };
}
type Rng = ReturnType<typeof rng>;

/** guess: a nation losing more than this share of its people in 30 days is not believable outside a famine-scale catastrophe. */
const MONTHLY_PEOPLE_DROP = 0.05;

/** One random order: mostly the kind a player gives, sometimes nonsense. */
function randomOrder(sim: Sim, r: Rng, owner: number): Order {
  const g = sim.world.geo, s = sim.world.state, R = g.regions.length, O = g.owners.length;
  const junk = r.next() < 0.05;
  const mine = g.regions.filter((x) => [0, 1, 2].some((f) => forces(sim, x.id, owner, f as TallyKind) > 0)).map((x) => x.id);
  const from = mine.length && !junk ? r.pick(mine) : r.int(R + 4) - 2;
  const near = (a: number) => {
    const c = g.regions[a];
    if (!c) return r.int(R);
    const close = g.regions.filter((x) => Math.hypot(x.lon - c.lon, x.lat - c.lat) < 6).map((x) => x.id);
    return r.next() < 0.8 && close.length ? r.pick(close) : r.int(R);
  };
  const share = junk ? r.pick([NaN, -1, 0, 7, Infinity]) : r.pick([0.25, 0.5, 1]);
  const nation = junk ? r.pick([-1, O, owner]) : r.int(O);
  const arm = r.pick(['all', 'army', 'fleet', 'air', 'landing'] as const);
  const forms: FormRef[] = junk ? r.pick([[{ slot: -1, gen: 0 }], [{ slot: MAX_FORMATIONS, gen: 0 }], [{ slot: 0, gen: 0, people: NaN }], [{ slot: 0, gen: 1.5 }], []]) : sim.pick(owner, from, arm, share);
  const acts: Act[] = [
    { verb: 'take', forms, to: near(from) },
    { verb: 'move', forms, to: near(from) },
    { verb: 'give', forms, to: near(from) },
    { verb: 'fly', forms: junk ? forms : sim.pick(owner, from, 'air', share), to: near(from) },
    { verb: 'blockade', forms: junk ? forms : sim.pick(owner, from, 'fleet', share), coast: near(from) },
    { verb: 'hold', forms },
    { verb: 'peace', with: nation },
    { verb: 'trade', with: nation, open: r.next() < 0.5 },
    { verb: 'change', setting: junk ? r.pick([-1, SETTINGS, 1.5]) : r.int(SETTINGS), value: junk ? r.pick([NaN, -5, Infinity]) : s.setting[owner * SETTINGS] * (0.5 + r.next() * 1.5) },
  ];
  return { owner, origin: 'will', act: r.pick(acts) };
}

/** Rules that hold in any game, checked after each day. Returns what broke. */
function broken(sim: Sim, prev: { stance: Int8Array }, ordered: boolean, captures: { region: number; to: number }[]): string[] {
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length, out: string[] = [];
  const debt = new Set(g.owners.map((_, o) => cell(seatHolder(g, o), KIND.money)));
  for (let i = 0; i < s.amount.length; i++) {
    const x = s.amount[i];
    if (!Number.isFinite(x)) { out.push(`amount ${i} is ${x}`); break; }
    if (x < -1e-6 && !debt.has(i)) { out.push(`amount ${i} is negative (${x.toExponential(2)})`); break; }
  }
  for (let a = 0; a < O; a++) for (let b = 0; b < O; b++) {
    if (s.stance[a * O + b] !== s.stance[b * O + a]) out.push(`stance ${g.owners[a].iso}-${g.owners[b].iso} not mutual`);
    if (a === b && s.stance[a * O + b] !== STANCE.peace) out.push(`${g.owners[a].iso} at odds with itself`);
    // A new war needs an order on that day, a nation entering a war already under way (which neither
    // side started), or a nation starting one on the take it declared as its aim.
    const entered = !s.started[a * O + b] && !s.started[b * O + a] &&
      [...Array(O).keys()].some((c) => prev.stance[a * O + c] === STANCE.war || prev.stance[b * O + c] === STANCE.war);
    const chosen = (x: number, y: number) => s.started[x * O + y] === 1 && s.aim[x] === AIM.take;
    if (a < b && s.stance[a * O + b] === STANCE.war && prev.stance[a * O + b] !== STANCE.war && !ordered && !entered && !chosen(a, b) && !chosen(b, a)) out.push(`war ${g.owners[a].iso}-${g.owners[b].iso} began with no order`);
  }
  for (const c of captures) {
    if (g.regions[c.region].kind !== 'land') out.push(`${g.regions[c.region].name} (${g.regions[c.region].kind}) captured`);
    // An abandoned occupied district goes back to its home nation with nobody marching in (core.md, occupation).
    if (forces(sim, c.region, c.to, TALLY.troops) <= 0 && c.to !== g.homeOwner[c.region]) out.push(`${g.regions[c.region].name} taken by ${g.owners[c.to].iso} with no troops there`);
  }
  for (const it of sim.intents) if ([...it.carry, ...it.kit].some((x) => !Number.isFinite(x) || x < 0)) out.push(`intent ${it.id} carries ${it.carry} and kit ${it.kit}`);
  // Every move set going had a plan: when its first and last troops arrive, in that order.
  for (const it of sim.intents) if (it.verb !== 'fly' && !(Number.isFinite(it.eta.first) && Number.isFinite(it.eta.last) && it.issuedDay <= it.eta.first && it.eta.first <= it.eta.last)) out.push(`intent ${it.id} has no arrival estimate (${it.eta.first} to ${it.eta.last})`);
  return out;
}

function peopleOf(sim: Sim): Float64Array {
  const g = sim.world.geo, s = sim.world.state, p = new Float64Array(g.owners.length);
  for (const r of g.regions) {
    if (r.kind === 'land' && g.homeOwner[r.id] >= 0) p[g.homeOwner[r.id]] += peopleIn(s, r.id);
    // A whole nation's forces are its people too: a call-up moves them out of the civilians, not out of the nation.
    for (let o = 0; o < g.owners.length; o++) if (g.books[o]) p[o] += forceTotal(sim.tally, g.owners.length, r.id, o);
  }
  return p;
}

export interface GameResult { seed: number; player: string; failures: string[]; warnings: string[]; log: string[] }

export function playGame(seed: number, days: number): GameResult {
  const r = rng(seed);
  const sim = createSim(raw, sites);
  const g = sim.world.geo;
  sim.player = r.int(g.owners.length);
  const log: string[] = [], failures: string[] = [], warnings: string[] = [];
  let monthAgo = peopleOf(sim);
  for (let d = 1; d <= days && !failures.length; d++) {
    const prev = { stance: sim.world.state.stance.slice() };
    let ordered = false;
    const n = r.next() < 0.3 ? 1 + r.int(4) : 0;
    for (let k = 0; k < n; k++) {
      const order = randomOrder(sim, r, r.next() < 0.85 ? sim.player : r.int(g.owners.length));
      let res;
      try { res = sim.order(order); } catch (e) { failures.push(`order threw: ${(e as Error).message}`); }
      log.push(`day ${d}: ${g.owners[order.owner]?.iso ?? order.owner} ${JSON.stringify(order.act)} -> ${res ? (res.ok ? 'ok ' + res.note : res.reason) : 'threw'}`);
      ordered ||= !!res?.ok;
    }
    try {
      const [rep] = sim.advance(1);
      failures.push(...broken(sim, prev, ordered, rep.captures).map((f) => `day ${d}: ${f}`));
    } catch (e) {
      failures.push(`day ${d}: step threw: ${(e as Error).stack?.split('\n').slice(0, 2).join(' ')}`);
    }
    if (d % 30 === 0) {
      const now = peopleOf(sim);
      for (let o = 0; o < now.length; o++) {
        if (monthAgo[o] > 0 && now[o] < (1 - MONTHLY_PEOPLE_DROP) * monthAgo[o]) warnings.push(`day ${d}: ${g.owners[o].iso} lost ${((1 - now[o] / monthAgo[o]) * 100).toFixed(1)}% of its people in 30 days`);
      }
      monthAgo = now;
    }
  }
  return { seed, player: g.owners[sim.player].iso, failures, warnings, log };
}

function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : null);
  const [games, days] = args.filter((x, i) => /^\d+$/.test(x) && !args[i - 1]?.startsWith('--')).map(Number);
  const first = flag('--seed') ?? 1;
  const count = flag('--seed') !== null && games === undefined ? 1 : games ?? 40;
  const verbose = args.includes('--verbose');
  let bad = 0, warned = 0;
  const t0 = performance.now();
  for (let seed = first; seed < first + count; seed++) {
    const res = playGame(seed, days ?? 120);
    if (res.failures.length) {
      bad++;
      console.log(`seed ${seed} as ${res.player}: BROKEN`);
      for (const f of res.failures.slice(0, 5)) console.log(`  ${f}`);
      console.log(`  last orders:\n    ${res.log.slice(-8).join('\n    ')}`);
    }
    if (res.warnings.length) {
      warned++;
      console.log(`seed ${seed} as ${res.player}: unbelievable`);
      for (const w of res.warnings.slice(0, 3)) console.log(`  ${w}`);
    }
    if (verbose) for (const l of res.log) console.log(`  ${l}`);
  }
  console.log(`${count} games, ${bad} broken, ${warned} unbelievable, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(bad ? 1 : 0);
}

if (process.argv[1]?.endsWith('fuzz.ts')) main();
