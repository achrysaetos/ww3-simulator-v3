import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { WHY } from '../src/engine/will/will';
import { TALLY, forcesAt } from '../src/engine/formations';
import { COMMIT, STANCE } from '../src/engine/world';
import type { Order } from '../src/engine/orders';
import { raw, sites } from '../tools/data';

// Apart from will.test.ts so these two-year wars run beside the rest of the will's.

function game(seed = 1) {
  const sim = createSim(raw, sites, { seed });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  /** The given nation's will acts once; then every nation is left to itself. */
  const once = (iso: string, act: Order['act']) => {
    sim.player = o(iso);
    const res = sim.order({ owner: o(iso), origin: 'will', act });
    sim.player = -1;
    expect(res.ok, res.ok ? '' : res.reason).toBe(true);
  };
  const troops = (x: number, iso: string) => forcesAt(sim.tally, O, x, o(iso), TALLY.troops);
  return { sim, g, s, O, o, r, once, troops };
}

/** The wars of will.test's first test, and a Chinese landing on Taiwan. */
const WARS: Record<string, () => Sim> = {
  'Taiwan strikes Quanzhou': () => {
    const { sim, g, s, O, o, r, once } = game();
    const from = g.regions.find((x) => s.holder[x.id] === o('TWN') && forcesAt(sim.tally, O, x.id, o('TWN'), TALLY.aircraft) > 0)!.id;
    once('TWN', { verb: 'strike', forms: sim.pick(o('TWN'), from, 'air'), to: r('Quanzhou') });
    return sim;
  },
  'South Korea attacks Kaesong': () => {
    const { sim, g, s, o, r, once, troops } = game();
    const at = r('Kaesong');
    const from = g.links.filter((l) => l.a === at || l.b === at).map((l) => (l.a === at ? l.b : l.a))
      .filter((x) => s.holder[x] === o('KOR') && g.regions[x].kind === 'land').sort((a, b) => troops(b, 'KOR') - troops(a, 'KOR'))[0];
    once('KOR', { verb: 'take', forms: sim.pick(o('KOR'), from, 'army', 0.5), to: at });
    return sim;
  },
  'China blockades Taiwan': () => {
    const { sim, o, r, once } = game();
    once('CHN', { verb: 'blockade', forms: sim.pick(o('CHN'), r('Quanzhou'), 'fleet'), coast: r('Kaohsiung') });
    return sim;
  },
  'China lands on Taiwan': () => {
    const { sim, o, r, once } = game();
    once('CHN', { verb: 'take', forms: sim.pick(o('CHN'), r('Quanzhou'), 'army'), to: r('Taipei') });
    return sim;
  },
};

describe('wars end', () => {
  for (const [name, start] of Object.entries(WARS)) {
    it(`in peace by day 730, each peace naming its reason (${name})`, () => {
      const sim = start();
      const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
      let fought = false;
      const ended: string[] = [];
      while (s.day < 730) {
        const before = s.stance.slice();
        sim.advance(1);
        fought ||= s.stance.includes(STANCE.war);
        for (let a = 0; a < O; a++) for (let b = a + 1; b < O; b++) {
          if (before[a * O + b] !== STANCE.war || s.stance[a * O + b] !== STANCE.peace) continue;
          ended.push(`${g.owners[a].iso}-${g.owners[b].iso}`);
          expect(Math.max(s.why[a * O + b], s.why[b * O + a]), `${g.owners[a].iso}-${g.owners[b].iso} on day ${s.day}`).toBeGreaterThan(WHY.buildup);
        }
        if (fought && !s.stance.includes(STANCE.war)) break;
      }
      expect(fought).toBe(true);
      expect(ended.length).toBeGreaterThan(0);
      expect(s.stance.includes(STANCE.war), `still at war on day ${s.day}`).toBe(false);
    }, 600_000);
  }

  it('China takes a standing Taiwanese offer within two reviews of the US entering in full, its aim out of reach', () => {
    const { sim, s, O, o, r, once } = game();
    const chn = o('CHN'), twn = o('TWN');
    once('CHN', { verb: 'take', forms: sim.pick(chn, r('Quanzhou'), 'army'), to: r('Taipei') });
    expect(s.started[chn * O + twn], 'China started the war').toBe(1);
    once('TWN', { verb: 'peace', with: chn });
    while (s.commit[o('USA') * O + chn] !== COMMIT.full && s.day < 60) sim.advance(1);
    expect(s.stance[chn * O + twn], 'China fights on until the US fights in full').toBe(STANCE.war);
    expect(s.commit[o('USA') * O + chn]).toBe(COMMIT.full);
    const entered = s.day;
    while (s.stance[chn * O + twn] === STANCE.war && s.day - entered < 28) sim.advance(1);
    expect(s.stance[chn * O + twn]).toBe(STANCE.peace);
    expect(s.day - entered, 'days from the US entering in full to peace').toBeLessThanOrEqual(14);
    expect(s.why[chn * O + twn]).toBe(WHY.reach);
  }, 300_000);
});
