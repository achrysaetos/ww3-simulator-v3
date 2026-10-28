import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createSim, cloneState, type Sim } from '../src/engine/sim';
import { decide } from '../src/engine/habits';
import { read } from '../src/engine/will/read';
import { TALLY, TALLY_KINDS, createTally, forcesAt, type Tally } from '../src/engine/formations';
import { STANCE, type World } from '../src/engine/world';
import type { Intent, Order } from '../src/engine/orders';
import { raw, sites } from '../tools/data';

const DAYS = 40;

const forceAt = (sim: Sim, r: number, o: number) => {
  const O = sim.world.geo.owners.length;
  return forcesAt(sim.tally, O, r, o, TALLY.troops) + forcesAt(sim.tally, O, r, o, TALLY.sailors) + forcesAt(sim.tally, O, r, o, TALLY.airmen);
};

function game() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  /** The given nation's will acts once; then every nation is left to itself. */
  const once = (iso: string, act: Order['act']) => {
    sim.player = o(iso);
    expect(sim.order({ owner: o(iso), origin: 'will', act }).ok).toBe(true);
    sim.player = -1;
  };
  /** The given nation's land next to a place with the most of its troops. */
  const nextTo = (iso: string, place: string) => {
    const at = r(place);
    let best = -1;
    for (let k = g.adjStart[at]; k < g.adjStart[at + 1]; k++) {
      const l = g.links[g.adjLink[k]], n = l.a === at ? l.b : l.a;
      if (s.holder[n] !== o(iso) || g.regions[n].kind !== 'land') continue;
      if (best < 0 || forcesAt(sim.tally, O, n, o(iso), TALLY.troops) > forcesAt(sim.tally, O, best, o(iso), TALLY.troops)) best = n;
    }
    return best;
  };
  return { sim, o, r, once, nextTo };
}

const WARS: Record<string, () => Sim> = {
  'Taiwan strikes Quanzhou': () => {
    const { sim, r, once, o } = game();
    const s = sim.world.state, O = sim.world.geo.owners.length;
    const from = sim.world.geo.regions.find((x) => s.holder[x.id] === o('TWN') && forcesAt(sim.tally, O, x.id, o('TWN'), TALLY.airmen) > 0)!.id;
    once('TWN', { verb: 'strike', forms: sim.pick(o('TWN'), from, 'air'), to: r('Quanzhou') });
    return sim;
  },
  'South Korea attacks Kaesong': () => {
    const { sim, r, once, nextTo, o } = game();
    once('KOR', { verb: 'take', forms: sim.pick(o('KOR'), nextTo('KOR', 'Kaesong'), 'army', 0.5), to: r('Kaesong') });
    return sim;
  },
  'China blockades Taiwan': () => {
    const { sim, r, once, o } = game();
    once('CHN', { verb: 'blockade', forms: sim.pick(o('CHN'), r('Quanzhou'), 'fleet'), coast: r('Kaohsiung') });
    return sim;
  },
};

/**
 * The world as `o` cannot tell it from the real one: every foreign force it does not count exactly
 * changed (gone from half the regions, tripled, swollen and worn down in the rest), and every other
 * nation's orders bound somewhere else. Its picture is left alone, so this holds even where it looked
 * today: what it saw is already in the picture.
 */
function unseenTwin(sim: Sim, o: number): { w: World; t: Tally; intents: Intent[] } {
  const g = sim.world.geo, s = sim.world.state, R = g.regions.length, O = g.owners.length;
  const state = cloneState(s);
  const t = createTally(g);
  t.amount.set(sim.tally.amount);
  t.readiness.set(sim.tally.readiness);
  t.head.set(sim.tally.head);
  t.next.set(sim.tally.next);
  for (let r = 0; r < R; r++) {
    if (s.holder[r] === o) continue;
    for (let b = 0; b < O; b++) {
      if (b === o || s.stance[o * O + b] === STANCE.ally) continue;
      const c = (r * O + b) * TALLY_KINDS;
      if (r % 2) {
        for (let k = 0; k < TALLY_KINDS; k++) t.amount[c + k] = 0;
        continue;
      }
      for (let k = 0; k < TALLY_KINDS; k++) t.amount[c + k] *= 3;
      t.amount[c + TALLY.troops] += 30_000;
      t.amount[c + TALLY.sailors] += 3_000;
      t.amount[c + TALLY.airmen] += 1_000;
      t.readiness[r * O + b] *= 0.5;
    }
  }
  // Half go for what o holds dear: its forces, and its own, its allies' and its partners' land. Half go nowhere that matters.
  const friend = (h: number) => h === o || (h >= 0 && (s.stance[o * O + h] === STANCE.ally || g.partners[o * O + h] === 1));
  const dear = g.regions.filter((x) => forceAt(sim, x.id, o) > 0 || (x.kind === 'land' && friend(s.holder[x.id]))).map((x) => x.id);
  const retarget = (it: Intent) => (it.id % 2 === 0 && dear.length ? dear[it.id % dear.length] : (it.path[it.path.length - 1] * 31 + 17) % R);
  const intents = sim.intents.map((it): Intent => {
    const copy = structuredClone(it);
    if (it.owner === o) return copy;
    return { ...copy, path: [...it.path.slice(0, -1), retarget(it)], site: -1 };
  });
  return { w: { geo: g, state }, t, intents };
}

describe('the will', () => {
  for (const [name, start] of Object.entries(WARS)) {
    it(`decides from what it has seen (${name})`, () => {
      const sim = start();
      sim.advance(DAYS);
      const g = sim.world.geo, O = g.owners.length;
      let compared = 0;
      for (let d = 0; d < 7; d++) {
        const real = decide(sim.world, sim.tally, sim.intents, sim.report(), sim.params, sim.player);
        for (let o = 0; o < O; o++) {
          const twin = unseenTwin(sim, o);
          const told = decide(twin.w, twin.t, twin.intents, sim.report(), sim.params, sim.player);
          expect(told.filter((x) => x.owner === o), `${g.owners[o].iso} on day ${sim.world.state.day}`).toEqual(real.filter((x) => x.owner === o));
          compared += real.filter((x) => x.owner === o).length;
        }
        sim.advance(1);
      }
      expect(compared).toBeGreaterThan(0);
    }, 240_000);
  }

  it('remembers a raid as the side it falls on saw it, and nobody else', () => {
    const sim = WARS['Taiwan strikes Quanzhou']();
    const g = sim.world.geo, o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
    const strike = sim.intents.find((i) => i.owner === o('TWN') && i.verb === 'strike')!;
    const raidsOf = (iso: string) => read(sim.world, sim.tally, o(iso), sim.report(), sim.intents, sim.params).raids;
    expect(raidsOf('CHN')).toEqual([]);
    sim.advance(1);
    expect(raidsOf('CHN')).toContainEqual({ by: o('TWN'), from: strike.path[0], onto: strike.path[1], site: -1 });
    expect(raidsOf('USA').some((x) => x.by === o('TWN'))).toBe(false);
  });

  it('reads foreign state for its decisions only through will/read.ts', () => {
    const files = ['src/engine/habits.ts', ...readdirSync(new URL('../src/engine/will/', import.meta.url)).filter((f) => f !== 'read.ts').map((f) => `src/engine/will/${f}`)];
    for (const f of files) {
      const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      expect(text, f).not.toMatch(/from '\.\.?\/knowledge'/);
      expect(text, f).not.toMatch(/\b(forcesAt|kitAt|forceTotal|believed\w*)\b/);
    }
  });
});
