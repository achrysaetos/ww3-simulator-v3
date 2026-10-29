import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { WHY } from '../src/engine/will/will';
import { read } from '../src/engine/will/read';
import { opening } from '../src/engine/will/stakes';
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

/** The wars of will.test's first test, and seed 7's crisis, which China presses into a war on Wuqiu. */
const WARS: Record<string, () => Sim> = {
  'Taiwan strikes Quanzhou': () => {
    const { sim, g, s, O, o, r, once } = game();
    const from = g.regions.find((x) => s.holder[x.id] === o('TWN') && forcesAt(sim.tally, O, x.id, o('TWN'), TALLY.airmen) > 0)!.id;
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
  'seed 7: China presses its claim into a war': () => game(7).sim,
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

  it('China fights on past a standing Taiwanese offer once the US is in full with its forces from home, its odds still above backing down, and the war ends stalled', () => {
    const { sim, s, O, o, once } = game(7);
    const chn = o('CHN'), twn = o('TWN'), g = sim.world.geo;
    while (s.stance[chn * O + twn] !== STANCE.war && s.day < 730) sim.advance(1);
    expect(s.started[chn * O + twn], 'China started the war').toBe(1);
    once('TWN', { verb: 'peace', with: chn });
    while (s.commit[o('USA') * O + chn] !== COMMIT.full && s.day < 1460) sim.advance(1);
    const entered = s.day;
    const home = g.regions.find((r) => r.kind === 'home' && g.homeOwner[r.id] === o('USA'))!.id;
    const atHome = () => s.forms.alive.some((alive, i) => alive && s.forms.owner[i] === o('USA') && s.forms.region[i] === home);
    while (atHome() && s.day - entered < 60) sim.advance(1);
    expect(atHome(), 'the US forces at home have all arrived').toBe(false);
    const odds = opening(read(sim.world, sim.tally, chn, sim.report(), sim.intents, sim.params), twn, g.capital[twn], 'take').odds;
    expect(odds, "China's sea and air odds around Taipei with the US in full").toBeGreaterThanOrEqual(1.6);
    while (s.stance[chn * O + twn] === STANCE.war && s.day - entered < 400) sim.advance(1);
    expect(s.stance[chn * O + twn]).toBe(STANCE.peace);
    expect(s.why[chn * O + twn]).toBe(WHY.stalled);
  }, 300_000);
});
