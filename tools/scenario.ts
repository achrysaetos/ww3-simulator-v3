// Shock tests: give a few orders to the untouched world and print how it answers.
//
//   npx tsx tools/scenario.ts <name> [days] [--events]
//
// Names: blockade-taiwan, invade-taiwan, strike-taiwan, invade-korea-north.

import { createSim, type Sim } from '../src/engine/sim';
import { FORCE, KIND, cell, forceCell, shareOf, peopleIn, type Belief } from '../src/engine/world';
import { declareWar } from '../src/engine/orders';
import type { DayReport } from '../src/engine/report';
import { raw, sites } from './data';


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
  return g.regions.filter((r) => sim.world.state.amount[forceCell(g, r.id, o, FORCE.ships)] > 0).map((r) => r.id);
}

export const SCENARIOS: Record<string, Scenario> = {
  'blockade-taiwan': {
    watch: 'TWN',
    player: 'CHN',
    setup(sim) {
      blockade(sim, () => true);
    },
  },
  'invade-taiwan': {
    watch: 'TWN',
    player: 'CHN',
    setup(sim) {
      const g = sim.world.geo, s = sim.world.state, chn = owner(sim, 'CHN');
      const isFujian = (r: number) => g.regions[r].lon > 117 && g.regions[r].lon < 120.5 && g.regions[r].lat > 23.5 && g.regions[r].lat < 27;
      blockade(sim, (r) => !isFujian(r));
      const fujian = g.regions.filter((r) => s.holder[r.id] === chn && isFujian(r.id) && r.ports > 0);
      const taipei = g.regions.find((r) => r.name === 'Taipei')!;
      const taichung = g.regions.find((r) => r.name === 'Taichung') ?? taipei;
      for (const [i, r] of fujian.entries()) {
        const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', from: r.id, to: (i % 2 ? taichung : taipei).id, share: 1 } });
        console.log(`take from ${r.name}: ${res.ok ? 'ok ' + (res.intent?.path.length ?? 0) + ' steps' : res.reason}`);
      }
    },
  },
  'strike-taiwan': {
    watch: 'TWN',
    player: 'CHN',
    setup(sim) {
      const g = sim.world.geo, s = sim.world.state, chn = owner(sim, 'CHN');
      const bases = g.regions.filter((r) => s.holder[r.id] === chn && s.amount[forceCell(g, r.id, chn, FORCE.planes)] > 0 && r.lon > 110 && r.lat < 32);
      const targets = ['Taipei', 'New Taipei', 'Taichung', 'Kaohsiung'].map((n) => g.regions.find((r) => r.name === n)!.id);
      bases.forEach((b, i) => {
        const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', from: b.id, to: targets[i % targets.length] } });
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
      border.forEach((r) => sim.order({ owner: prk, origin: 'will', act: { verb: 'take', from: r.id, to: seoul.id, share: 1 } }));
    },
  },
};

function blockade(sim: Sim, usePort: (r: number) => boolean) {
  const chn = owner(sim, 'CHN'), twn = owner(sim, 'TWN');
  declareWar(sim.world.state, sim.world.geo.owners.length, chn, twn);
  const zones = zonesAround(sim, 'TWN');
  const ports = portsWithShips(sim, 'CHN')
    .sort((a, b) => sim.world.geo.regions[a].lat - sim.world.geo.regions[b].lat)
    .filter((r) => sim.world.geo.regions[r].lon > 115 && sim.world.geo.regions[r].lat < 32 && usePort(r));
  // Every zone touching Taiwan gets an equal part of the fleets of China's eastern and southern ports.
  const served = new Map<number, number>();
  zones.forEach((_, i) => served.set(ports[i % ports.length], (served.get(ports[i % ports.length]) ?? 0) + 1));
  zones.forEach((to, i) => {
    const from = ports[i % ports.length];
    sim.order({ owner: chn, origin: 'will', act: { verb: 'move', from, to, share: 1 / served.get(from)! } });
  });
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
  const energy = mine.reduce((a, r) => a + s.amount[cell(r.id, KIND.energy)], 0);
  const food = mine.reduce((a, r) => a + s.amount[cell(r.id, KIND.food)], 0);
  const held_ = mine.filter((r) => s.holder[r.id] === o), heldPeople = held_.reduce((a, r) => a + peopleIn(s, r.id), 0);
  const belief = (b: Belief) => held_.reduce((a, r) => a + shareOf(s, r.id, b) * peopleIn(s, r.id), 0) / heldPeople;
  const foodMet = mine.reduce((a, r) => a + rep.foodMet[r.id] * r.people0, 0) / p0;
  const energyMet = mine.reduce((a, r) => a + rep.energyMet[r.id] * r.output0, 0) / out0;
  const held = mine.filter((r) => s.holder[r.id] === o).length;
  // Days of stock at today's needs.
  const needE = mine.reduce((a, r) => a + s.amount[cell(r.id, KIND.capacity)] * g.energyPerDollar[o] + peopleIn(s, r.id) * g.energyPerPerson[o], 0), needF = people;
  const pad = (x: string | number, n = 9) => String(x).padStart(n);
  return [day, (out / out0).toFixed(2), rep.exportAccess[o].toFixed(2), (energy / needE).toFixed(1), (food / needF).toFixed(1),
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
  const cols = ['day', 'output', 'exports', 'energyD', 'foodD', 'energyMet', 'foodMet', 'backing', 'war', 'people', 'held', 'battles', 'captures'];
  console.log(`${name}: watching ${sc.watch} (output as share of normal; energy and food in days of national need)`);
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
