import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { FOOTING, FORCE, GOOD, GOODS, MAX_FORMATIONS, STANCE } from '../src/engine/world';
import { TALLY, forcesAt } from '../src/engine/formations';
import { turnedBack } from '../src/engine/laws/sea';
import { watersOf } from '../src/engine/laws/shared';
import { whyGood } from '../src/engine/why';
import type { DayReport } from '../src/engine/report';
import { raw, sites } from '../tools/data';
import { setForce } from '../tools/setup';

const DAYS = 40, ESCORT = 3000;

function world(quarantine: boolean) {
  const sim = createSim(raw, sites, { seed: 1 });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const chn = iso('CHN'), twn = iso('TWN'), usa = iso('USA');
  // China is the player, so its will gives no orders of its own: only the quarantine stands in Taiwan's waters.
  sim.player = chn;
  const bureau = g.formations.findIndex((d) => d.name === 'China Coast Guard East Sea Bureau');
  const slot = [...Array(MAX_FORMATIONS).keys()].find((i) => s.forms.alive[i] && s.forms.nameOf[i] === bureau)!;
  const kaohsiung = g.regions.find((r) => r.name === 'Kaohsiung')!.id;
  const issued = quarantine ? sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: [{ slot, gen: s.forms.gen[slot] }], coast: kaohsiung, quarantine: true } }) : null;
  return { sim, g, s, O, chn, twn, usa, issued };
}

/** Taiwan's people-weighted share of its energy (and food) need met on a report's day. */
function met(sim: Sim, rep: DayReport, twn: number, of: 'energyMet' | 'foodMet'): number {
  const g = sim.world.geo, s = sim.world.state;
  let n = 0, got = 0;
  for (const r of g.regions) if (r.kind === 'land' && s.holder[r.id] === twn) { n += r.people0; got += r.people0 * rep[of][r.id]; }
  return got / n;
}

/** The zones of Taiwan's waters China's ships stand in. */
const cordon = (sim: Sim, chn: number, twn: number) => watersOf(sim.world.geo)[twn].filter((z) => forcesAt(sim.tally, sim.world.geo.owners.length, z, chn, TALLY.sailors) >= 1);

// Catches a quarantine that is secretly war, one that cuts food or chips, escorts that do nothing,
// and a cut the why-chain cannot trace to the nation that made it (designs/ladder.md R3).
describe('quarantine: a nation at peace inspects another\'s energy shipping', () => {
  it('China\'s coast guard quarantines Taiwan for 40 days: no war, Taiwan\'s energy runs down while its food and chips flow', () => {
    const q = world(true), quiet = world(false);
    expect(q.issued).toMatchObject({ ok: true });
    expect(q.issued!.ok && q.issued!.note).toMatch(/^quarantining from \d+ sea zones, not war$/);
    const reps = q.sim.advance(DAYS), calm = quiet.sim.advance(DAYS);
    const { s, O, chn, twn } = q;

    for (let b = 0; b < O; b++) expect(s.stance[chn * O + b], q.g.owners[b].iso).toBe(quiet.s.stance[chn * O + b]);
    expect(s.stance[chn * O + twn]).toBe(STANCE.peace);
    expect(s.started[chn * O + twn]).toBe(0);
    expect(s.footing[chn * O + twn]).toBe(FOOTING.quarantine);
    expect(cordon(q.sim, chn, twn).length).toBeGreaterThan(4);

    const last = reps[DAYS - 1];
    expect(turnedBack(q.g, s, last, twn)).toBeGreaterThan(0.6);
    expect(turnedBack(quiet.g, quiet.s, calm[DAYS - 1], twn)).toBe(0);
    const gas = (rep: DayReport) => rep.imports[twn * GOODS + GOOD.gas];
    expect(gas(reps[20])).toBeLessThan(0.4 * gas(calm[20]));
    expect(met(q.sim, last, twn, 'energyMet')).toBeLessThan(met(quiet.sim, calm[DAYS - 1], twn, 'energyMet') - 0.1);

    // Food and chips pass the inspections: on day 10, before the grid fails, they trade as in the quiet world.
    for (const k of [GOOD.food, GOOD.chips]) {
      const i = twn * GOODS + k;
      expect((reps[10].imports[i] + reps[10].exports[i]) / (calm[10].imports[i] + calm[10].exports[i]), `good ${k}`).toBeCloseTo(1, 2);
    }
    expect(met(q.sim, last, twn, 'foodMet')).toBeGreaterThanOrEqual(met(quiet.sim, calm[DAYS - 1], twn, 'foodMet') - 1e-6);
  }, 120_000);

  it('Taiwan\'s ships, and its partner\'s, sailed into the inspected zones escort the tankers through', () => {
    const turned = (escort: 'none' | 'own' | 'partner') => {
      const { sim, g, s, chn, twn, usa } = world(true);
      sim.advance(10);
      if (escort !== 'none') for (const z of cordon(sim, chn, twn)) setForce(sim, z, escort === 'own' ? twn : usa, FORCE.ships, ESCORT);
      const reps = sim.advance(10);
      return turnedBack(g, s, reps[9], twn);
    };
    const alone = turned('none'), own = turned('own'), partner = turned('partner');
    expect(alone).toBeGreaterThan(0.6);
    expect(own).toBeLessThan(alone / 2);
    expect(partner).toBeLessThan(alone / 2);
  }, 120_000);

  it('an AI China\'s quarantine stands: its will neither recalls the cordon nor starts a war', () => {
    const { sim, s, O, chn, twn } = world(true);
    sim.player = twn;
    sim.advance(5);
    const zones = cordon(sim, chn, twn).length;
    sim.advance(30);
    expect(zones).toBeGreaterThan(4);
    expect(s.footing[chn * O + twn]).toBe(FOOTING.quarantine);
    expect(s.stance[chn * O + twn]).toBe(STANCE.peace);
    expect(cordon(sim, chn, twn).length).toBeGreaterThanOrEqual(zones);
  }, 120_000);

  it('the why-chain of Taiwan\'s gas names China\'s quarantine, and the same run twice is the same world', () => {
    const one = world(true), two = world(true);
    const reps = one.sim.advance(15);
    two.sim.advance(15);
    expect(two.sim.fingerprint()).toBe(one.sim.fingerprint());
    const { sim, g, s, twn } = one, rep = reps[14];
    const port = g.lanes.find((l) => l.purpose === 'import' && s.holder[l.to] === twn && rep.laneInspected[l.id] > 0.5 && g.goods.laneShare[l.id * GOODS + GOOD.gas] > 0)!.to;
    const steps = whyGood(sim.world, sim.tally, sim.params, sim.causes, rep, sim.intents, port, GOOD.gas).map((x) => x.text);
    expect(steps.join(' ')).toMatch(/China's quarantine turns back \d+% of the energy cargo bound for .+; food and other goods pass\./);
    expect(rep.laneInspected.some((x) => x > 0)).toBe(true);
  }, 120_000);
});

