import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { declareWar } from '../src/engine/orders';
import { strengthOf } from '../src/engine/laws/shared';
import { EQUIP, FORCE, FORCE_KINDS, depthKm, type ForceKind } from '../src/engine/world';
import { TALLY } from '../src/engine/formations';
import { raw, sites } from '../tools/data';
import { clearForces, forces, setForce, setKit, setReadiness } from '../tools/setup';

/** Douliou (flat farmland) cleared of forces, China at war with Taiwan, which holds it. */
function field() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const chn = g.owners.findIndex((o) => o.iso === 'CHN'), twn = g.owners.findIndex((o) => o.iso === 'TWN');
  const r = g.regions.find((x) => x.name === 'Douliou')!.id;
  declareWar(s, O, chn, twn);
  clearForces(sim, r);
  s.holder[r] = twn;
  const front = sim.params.frontDensity * depthKm(g, r);
  return { sim, g, s, O, chn, twn, r, front };
}

describe('a deep defence', () => {
  it('never fights weaker for men added behind its front', () => {
    const { sim, g, s, twn, r, front } = field();
    setReadiness(sim, r, twn, 0.8);
    setKit(sim, r, twn, EQUIP.armour, 300);
    setKit(sim, r, twn, EQUIP.artillery, 300);
    setForce(sim, r, twn, FORCE.troops, front);
    const atFront = strengthOf(g, s, sim.tally, sim.params, r, twn, true);
    setForce(sim, r, twn, FORCE.troops, 4 * front);
    expect(strengthOf(g, s, sim.tally, sim.params, r, twn, true)).toBeGreaterThanOrEqual(atFront);
  });

  it('costs a beaten attacker more as it falls back, through fresh reserves that pursue', () => {
    const retreat = (depth: number) => {
      const { sim, g, s, O, chn, twn, r, front } = field();
      // A neighbouring district in Chinese hands to fall back into.
      let back = -1;
      for (let k = g.adjStart[r]; k < g.adjStart[r + 1] && back < 0; k++) {
        const l = g.links[g.adjLink[k]], v = l.a === r ? l.b : l.a;
        if (g.regions[v].kind === 'land') back = v;
      }
      s.holder[back] = chn;
      for (let o = 0; o < O; o++) for (let f = 0; f < FORCE_KINDS; f++) setForce(sim, back, o, f as ForceKind, 0);
      setForce(sim, r, chn, FORCE.troops, 20_000);
      setForce(sim, r, twn, FORCE.troops, front + depth);
      setReadiness(sim, r, chn, 0.3);
      setReadiness(sim, r, twn, 0.9);
      sim.advance(1);
      return forces(sim, back, chn, TALLY.troops);
    };
    const fromThin = retreat(0), fromDeep = retreat(200_000);
    expect(fromThin).toBeGreaterThan(17_000);
    expect(fromDeep).toBeLessThan(fromThin - 2_000);
  });
});
