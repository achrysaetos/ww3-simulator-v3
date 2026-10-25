import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { declareWar } from '../src/engine/orders';
import { frontKm, strengthOf } from '../src/engine/laws/shared';
import { EQUIP, FORCE, FORCE_KINDS, equipCell, forceCell } from '../src/engine/world';
import { EQUIP_LIST } from '../src/engine/kit';
import { raw, sites } from '../tools/data';

/** Douliou (flat farmland) cleared of forces, China at war with Taiwan, which holds it. */
function field() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const chn = g.owners.findIndex((o) => o.iso === 'CHN'), twn = g.owners.findIndex((o) => o.iso === 'TWN');
  const r = g.regions.find((x) => x.name === 'Douliou')!.id;
  declareWar(s, O, chn, twn);
  for (let o = 0; o < O; o++) {
    for (let f = 0; f < FORCE_KINDS; f++) s.amount[forceCell(g, r, o, f as 0 | 1 | 2)] = 0;
    for (const e of EQUIP_LIST) s.amount[equipCell(g, r, o, e)] = 0;
  }
  s.holder[r] = twn;
  const front = sim.params.frontDensity * frontKm(g, r);
  return { sim, g, s, O, chn, twn, r, front };
}

describe('a deep defence', () => {
  it('never fights weaker for men added behind its front', () => {
    const { sim, g, s, O, twn, r, front } = field();
    s.readiness[r * O + twn] = 0.8;
    s.amount[equipCell(g, r, twn, EQUIP.armour)] = 300;
    s.amount[equipCell(g, r, twn, EQUIP.artillery)] = 300;
    s.amount[forceCell(g, r, twn, FORCE.troops)] = front;
    const atFront = strengthOf(g, s, sim.params, r, twn, true);
    s.amount[forceCell(g, r, twn, FORCE.troops)] = 4 * front;
    expect(strengthOf(g, s, sim.params, r, twn, true)).toBeGreaterThanOrEqual(atFront);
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
      for (let o = 0; o < O; o++) for (let f = 0; f < FORCE_KINDS; f++) s.amount[forceCell(g, back, o, f as 0 | 1 | 2)] = 0;
      s.amount[forceCell(g, r, chn, FORCE.troops)] = 20_000;
      s.amount[forceCell(g, r, twn, FORCE.troops)] = front + depth;
      s.readiness[r * O + chn] = 0.3;
      s.readiness[r * O + twn] = 0.9;
      sim.advance(1);
      return s.amount[forceCell(g, back, chn, FORCE.troops)];
    };
    const fromThin = retreat(0), fromDeep = retreat(200_000);
    expect(fromThin).toBeGreaterThan(17_000);
    expect(fromDeep).toBeLessThan(fromThin - 2_000);
  });
});
