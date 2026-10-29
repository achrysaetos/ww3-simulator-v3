// Shock tests: give a few orders to the untouched world and print how it answers.
//
//   npx tsx tools/scenario.ts <name> [days] [--events]
//
// Names: blockade-taiwan, invade-taiwan, strike-taiwan, invade-korea-north.

import { createSim, type Sim } from '../src/engine/sim';
import { FORCE, GOOD, GOODS, KIND, MAX_FORMATIONS, cell, goodKind, shareOf, peopleIn, type Belief } from '../src/engine/world';
import { distanceKm } from '../src/engine/laws/shared';
import type { DayReport } from '../src/engine/report';
import { raw, sites } from './data';
import { forces } from './setup';
import { TALLY, berthsAt } from '../src/engine/formations';


export interface Scenario {
  readonly watch: string;
  /** The nation whose will the scenario plays; its habits never make peace for it. */
  readonly player: string;
  setup(sim: Sim): void;
  /** Called every day before the step, for orders that depend on how things went. */
  daily?(sim: Sim, day: number): void;
}

const owner = (sim: Sim, iso: string) => sim.world.geo.owners.findIndex((o) => o.iso === iso);

/** Sea zones that touch any coastal region of a nation. */
function zonesAround(sim: Sim, iso: string): number[] {
  const g = sim.world.geo, o = owner(sim, iso);
  const out = new Set<number>();
  for (const l of g.links) {
    if (l.kind !== 'coast') continue;
    const [land, sea] = g.regions[l.a].kind === 'sea' ? [l.b, l.a] : [l.a, l.b];
    if (sim.world.state.holder[land] === o) out.add(sea);
  }
  return [...out];
}

function portsWithShips(sim: Sim, iso: string): number[] {
  const g = sim.world.geo, o = owner(sim, iso);
  return g.regions.filter((r) => forces(sim, r.id, o, TALLY.sailors) > 0).map((r) => r.id);
}

export const SCENARIOS: Record<string, Scenario> = {
  'blockade-taiwan': {
    watch: 'TWN',
    player: 'CHN',
    setup(sim) {
      blockade(sim, () => true);
    },
    daily: keepStation,
  },
  'invade-taiwan': {
    watch: 'TWN',
    player: 'CHN',
    setup(sim) {
      const g = sim.world.geo, s = sim.world.state, chn = owner(sim, 'CHN');
      const isFujian = (r: number) => g.regions[r].lon > 117 && g.regions[r].lon < 120.5 && g.regions[r].lat > 23.5 && g.regions[r].lat < 27;
      blockade(sim, (r) => !isFujian(r));
      const taipei = g.regions.find((r) => r.name === 'Taipei')!;
      const taichung = g.regions.find((r) => r.name === 'Taichung') ?? taipei;
      // Ports standing with ships go first, as the map's drag sends them, so each sails on its own ships.
      const fujian = g.regions.filter((r) => s.holder[r.id] === chn && isFujian(r.id) && r.ports > 0).map((r, i) => ({ r, to: i % 2 ? taichung : taipei }))
        .sort((a, b) => berthsAt(g, s, sim.tally, chn, b.r.id) - berthsAt(g, s, sim.tally, chn, a.r.id));
      for (const { r, to } of fujian) {
        const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, r.id, 'landing'), to: to.id } });
        console.log(`take from ${r.name}: ${res.ok ? 'ok ' + (res.intent?.path.length ?? 0) + ' steps' : res.reason}`);
      }
    },
  },
  'strike-taiwan': {
    watch: 'TWN',
    player: 'CHN',
    setup(sim) {
      const g = sim.world.geo, s = sim.world.state, chn = owner(sim, 'CHN');
      const bases = g.regions.filter((r) => s.holder[r.id] === chn && forces(sim, r.id, chn, TALLY.aircraft) > 0 && r.lon > 110 && r.lat < 32);
      const targets = ['Taipei', 'New Taipei', 'Taichung', 'Kaohsiung'].map((n) => g.regions.find((r) => r.name === n)!.id);
      bases.forEach((b, i) => {
        const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, b.id, 'air'), to: targets[i % targets.length] } });
        console.log(`strike from ${b.name}: ${res.ok ? 'ok' : res.reason}`);
      });
    },
  },
  'invade-korea-north': {
    watch: 'KOR',
    player: 'PRK',
    setup(sim) {
      const g = sim.world.geo, s = sim.world.state, prk = owner(sim, 'PRK');
      const seoul = g.regions.find((r) => r.name === 'Seoul')!;
      const border = g.regions.filter((r) => s.holder[r.id] === prk && r.lat < 39.2);
      border.forEach((r) => sim.order({ owner: prk, origin: 'will', act: { verb: 'take', forms: sim.pick(prk, r.id, 'landing'), to: seoul.id } }));
    },
  },
};

/** The fleets of China's eastern and southern ports blockade Taiwan in one order, as a drag of them onto its coast does. */
function blockade(sim: Sim, usePort: (r: number) => boolean) {
  const chn = owner(sim, 'CHN'), twn = owner(sim, 'TWN'), g = sim.world.geo;
  const ports = portsWithShips(sim, 'CHN')
    .sort((a, b) => g.regions[a].lat - g.regions[b].lat)
    .filter((r) => g.regions[r].lon > 115 && g.regions[r].lat < 32 && usePort(r));
  const coast = g.regions.find((r) => r.name === 'Kaohsiung')!.id;
  sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: ports.flatMap((r) => sim.pick(chn, r, 'fleet')), coast } });
  coverSeas(sim, chn, zonesAround(sim, 'TWN'));
  airCover(sim, chn, sim.world.geo.capital[twn]);
}

/**
 * Every air wing of `owner` within air range of the zones flies to cover one of them, as a player drags
 * them: the biggest base first, each onto the zone in range with the least cover sent so far.
 */
export function coverSeas(sim: Sim, owner: number, zones: readonly number[]) {
  const g = sim.world.geo, s = sim.world.state, sent = new Map(zones.map((z) => [z, 0]));
  const bases = g.regions.filter((r) => s.holder[r.id] === owner && forces(sim, r.id, owner, TALLY.aircraft) > 0)
    .sort((a, b) => forces(sim, b.id, owner, TALLY.aircraft) - forces(sim, a.id, owner, TALLY.aircraft) || a.id - b.id);
  for (const b of bases) {
    const reach = zones.filter((z) => distanceKm(g, b.id, z) <= sim.params.airRangeKm);
    if (!reach.length) continue;
    const z = reach.reduce((x, y) => (sent.get(y)! < sent.get(x)! || (sent.get(y) === sent.get(x) && distanceKm(g, b.id, y) < distanceKm(g, b.id, x)) ? y : x));
    if (sim.order({ owner, origin: 'will', act: { verb: 'fly', forms: sim.pick(owner, b.id, 'air'), to: z } }).ok) sent.set(z, sent.get(z)! + forces(sim, b.id, owner, TALLY.aircraft));
  }
}

/**
 * China keeps its blockade on station, as a player would: a sea zone off Taiwan whose squadron is gone
 * or broken (under a quarter of the median squadron on station), with none on its way, gets a quarter
 * of the fleet in China's port with the most ships.
 */
export function keepStation(sim: Sim) {
  const g = sim.world.geo, chn = owner(sim, 'CHN');
  const bound = new Set(sim.intents.filter((it) => it.owner === chn && it.status === 'moving').map((it) => it.path[it.path.length - 1]));
  const zones = zonesAround(sim, 'TWN'), held = zones.map((z) => forces(sim, z, chn, TALLY.sailors)).sort((a, b) => a - b);
  const broken = Math.max(1, held[held.length >> 1] / 4);
  const gone = zones.find((z) => !bound.has(z) && forces(sim, z, chn, TALLY.sailors) < broken);
  if (gone === undefined) return;
  const ports = portsWithShips(sim, 'CHN').filter((r) => g.regions[r].kind === 'land');
  if (!ports.length) return;
  const port = ports.reduce((a, b) => (forces(sim, b, chn, TALLY.sailors) > forces(sim, a, chn, TALLY.sailors) ? b : a));
  sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, port, 'fleet', 0.25), to: gone } });
}

/**
 * Every air wing of `owner` within air range of `target` goes on support, so it strikes the enemy in
 * the battles its side fights there: a blockade the enemy's navy and air force contest needs cover.
 */
export function airCover(sim: Sim, owner: number, target: number) {
  const g = sim.world.geo, f = sim.world.state.forms, forms = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (f.alive[i] && f.owner[i] === owner && f.arm[i] === FORCE.planes && distanceKm(g, f.region[i], target) <= sim.params.airRangeKm) forms.push({ slot: i, gen: f.gen[i] });
  }
  sim.order({ owner, origin: 'will', act: { verb: 'posture', forms, posture: 'support' } });
}

function summary(sim: Sim, iso: string, rep: DayReport, day: number) {
  const g = sim.world.geo, s = sim.world.state, o = owner(sim, iso);
  const regions = g.regions.filter((r) => r.kind === 'land' && r.people0 > 0 && (s.holder[r.id] === o || g.owners[o].iso === iso && false));
  const mine = g.regions.filter((r) => r.kind === 'land' && r.people0 > 0).filter((r) => {
    const orig = raw.regions[r.id].owner;
    return orig === iso;
  });
  const out0 = mine.reduce((a, r) => a + r.output0, 0);
  const out = mine.reduce((a, r) => a + rep.output[r.id], 0);
  const people = mine.reduce((a, r) => a + peopleIn(s, r.id), 0);
  const p0 = mine.reduce((a, r) => a + r.people0, 0);
  const held_ = mine.filter((r) => s.holder[r.id] === o), heldPeople = held_.reduce((a, r) => a + peopleIn(s, r.id), 0);
  const belief = (b: Belief) => held_.reduce((a, r) => a + shareOf(s, r.id, b) * peopleIn(s, r.id), 0) / heldPeople;
  const foodMet = mine.reduce((a, r) => a + rep.foodMet[r.id] * r.people0, 0) / p0;
  const energyMet = mine.reduce((a, r) => a + rep.energyMet[r.id] * r.output0, 0) / out0;
  const held = mine.filter((r) => s.holder[r.id] === o).length;
  // Days of stock at today's needs.
  const days = (k: number) => mine.reduce((a, r) => a + s.amount[cell(r.id, goodKind(k))], 0) / mine.reduce((a, r) => a + rep.need[r.id * GOODS + k], 0);
  const pad = (x: string | number, n = 9) => String(x).padStart(n);
  return [day, (out / out0).toFixed(2), rep.exportAccess[o].toFixed(2), days(GOOD.fuel).toFixed(1), days(GOOD.gas).toFixed(1), days(GOOD.food).toFixed(1),
    energyMet.toFixed(2), foodMet.toFixed(2), belief(KIND.backing).toFixed(3), belief(KIND.war).toFixed(3), ((people / p0 - 1) * 100).toFixed(2) + '%', `${held}/${mine.length}`,
    rep.battles.length, rep.captures.length].map((x) => pad(x)).join(' ') + void regions;
}

function main() {
  const name = process.argv[2] ?? 'blockade-taiwan';
  const days = Number(process.argv.slice(3).find((x) => /^\d+$/.test(x)) ?? 120);
  const sc = SCENARIOS[name];
  if (!sc) throw new Error(`unknown scenario ${name}; try ${Object.keys(SCENARIOS).join(', ')}`);
  const sim = createSim(raw, sites);
  sim.player = owner(sim, sc.player);
  sc.setup(sim);
  const cols = ['day', 'output', 'exports', 'fuelD', 'gasD', 'foodD', 'energyMet', 'foodMet', 'backing', 'war', 'people', 'held', 'battles', 'captures'];
  console.log(`${name}: watching ${sc.watch} (output as share of normal; fuel, gas and food in days of national use)`);
  console.log(cols.map((c) => c.padStart(9)).join(' '));
  const events = process.argv.includes('--events');
  const g = sim.world.geo;
  const place = (r: number) => g.regions[r].name;
  let seenIntents = 0;
  const offered = new Set<number>();
  const warAt = sim.world.state.stance.slice();
  for (let d = 1; d <= days; d++) {
    sc.daily?.(sim, d);
    const [rep] = sim.advance(1);
    if (events) {
      for (const it of sim.intents.filter((i) => i.id >= seenIntents)) {
        console.log(`  day ${d}: ${g.owners[it.owner].iso} ${it.origin} ${it.verb} ${place(it.path[0])} -> ${place(it.path[it.path.length - 1])} carrying ${it.carry.map(Math.round).join('/')}`);
      }
      seenIntents = Math.max(seenIntents, ...sim.intents.map((i) => i.id + 1));
      for (const c of rep.captures) console.log(`  day ${d}: ${place(c.region)} taken by ${g.owners[c.to].iso}`);
      for (const e of rep.politics) console.log(`  day ${d}: ${g.owners[e.owner].iso} ${e.kind === 'toppled' ? 'government toppled' : e.kind === 'coup' ? 'coup' : e.kind === 'capital' ? 'capital fell' : e.kind === 'protests' || e.kind === 'calm' ? e.kind : `election ${e.kind}`}`);
      const O = g.owners.length, st = sim.world.state;
      for (let a = 0; a < O; a++) for (let b = 0; b < O; b++) {
        if (st.offers[a * O + b] && !offered.has(a * O + b)) console.log(`  day ${d}: ${g.owners[a].iso} offers ${g.owners[b].iso} peace`);
        if (st.offers[a * O + b]) offered.add(a * O + b);
        if (a < b && st.stance[a * O + b] !== warAt[a * O + b]) console.log(`  day ${d}: ${g.owners[a].iso}-${g.owners[b].iso} now ${['peace', 'war', 'allies'][st.stance[a * O + b]]}`);
      }
      warAt.set(st.stance);
    }
    if (d <= 3 || d % 10 === 0) console.log(summary(sim, sc.watch, rep, d).replace(/undefined$/, ''));
  }
}

if (process.argv[1]?.endsWith('scenario.ts')) main();
