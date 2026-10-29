import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, FORM, MAX_FORMATIONS, formCell } from '../src/engine/world';
import { declareWar } from '../src/engine/orders';
import { raw, sites } from '../tools/data';
import { clearForces, recount, setForce } from '../tools/setup';

const HELD = 100_000;

/**
 * China holds Changhua with 100k and their tanks and guns in mid-April, at war with Taiwan, and 300k
 * Taiwanese stand at Douliou next door: enough to carry it, as the battle runs forward, but short of
 * the counter posture's two to one in strength against defenders the width of the district holds.
 * Taiwan sees them for two days before its will runs; China gives no orders. The day Changhua is
 * Taiwan's again, or -1.
 */
function retake(days: number): number {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, f = s.forms, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const chn = iso('CHN'), twn = iso('TWN'), lost = id('Changhua');
  sim.player = chn;
  sim.advance(105);
  declareWar(s, O, chn, twn);
  s.holder[lost] = chn;
  clearForces(sim, lost);
  setForce(sim, lost, chn, FORCE.troops, HELD);
  setForce(sim, id('Douliou'), twn, FORCE.troops, 300_000);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== chn || f.region[i] !== lost) continue;
    s.amount[formCell(g, i, FORM.armour)] = HELD / 400;
    s.amount[formCell(g, i, FORM.artillery)] = HELD / 800;
  }
  recount(sim);
  sim.player = twn;
  sim.advance(2);
  sim.player = chn;
  for (let d = 1; d <= days; d++) {
    sim.advance(1);
    if (s.holder[lost] === twn) return d;
  }
  return -1;
}

describe('winning back home land', () => {
  // Catches troops gathered beside lost land for an attack nobody makes: the gather sizes it by whether it carries, the counter posture by two to one in strength, which a front as wide as the district denies.
  it('sends in the troops beside it once they carry the place, and takes it back within 60 days', () => {
    expect(retake(60)).toBeGreaterThan(0);
  }, 120_000);
});
