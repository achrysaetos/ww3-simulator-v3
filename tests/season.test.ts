import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { why } from '../src/engine/why';
import { monthOf, seaState } from '../src/engine/season';
import { FORCE, FORM } from '../src/engine/world';
import { TALLY } from '../src/engine/formations';
import { raw, sites } from '../tools/data';
import { forces, leadCell, setForce } from '../tools/setup';

/**
 * China lands everything at Quanzhou, with a squadron of 18,778 sailors there, on Taichung, ordered on a
 * given day, with Taiwan's fleets kept out of the strait; troops ashore on the first day any land, and why.
 */
function landing(day: number) {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo;
  const chn = g.owners.findIndex((o) => o.iso === 'CHN');
  const r = (n: string) => g.regions.find((x) => x.name === n)!.id;
  const to = r('Taichung');
  sim.advance(day);
  const twn = g.owners.findIndex((o) => o.iso === 'TWN');
  setForce(sim, r('Quanzhou'), chn, FORCE.ships, 18_778);
  for (const zone of ['Taiwan Strait off Xiamen', 'Taiwan Strait off Magong']) setForce(sim, r(zone), twn, FORCE.ships, 0);
  expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, r('Quanzhou'), 'landing'), to } }).ok).toBe(true);
  for (let d = 0; d < 10; d++) {
    sim.advance(1);
    const ashore = forces(sim, to, chn, TALLY.troops);
    if (ashore > 0) return { ashore, why: why(sim.world, sim.tally, sim.params, sim.causes, sim.report(), sim.intents, leadCell(sim, to, chn, FORM.people)).map((x) => x.text).join(' ') };
  }
  return { ashore: 0, why: '' };
}

describe('the season at sea', () => {
  it('lands far fewer troops across the Taiwan Strait in January than in April, and says why', () => {
    const january = landing(14), april = landing(104);
    expect(april.ashore).toBeGreaterThan(0);
    expect(january.ashore).toBeLessThan(0.5 * april.ashore);
    expect(january.why).toMatch(/Taiwan Strait.*winter monsoon/);
    expect(april.why).not.toMatch(/monsoon/);
  }, 30_000);

  it('turns gradually, with no jump at the turn of a month, through a leap year', () => {
    let worst = 0;
    for (let day = 1; day < 4 * 366; day++) worst = Math.max(worst, Math.abs(seaState(24, 119, day).share - seaState(24, 119, day - 1).share));
    expect(worst).toBeLessThan(0.03);
    // 29 February 2028 is game day 1154: still February.
    expect(Math.floor(monthOf(1154))).toBe(1);
    expect(Math.floor(monthOf(1155))).toBe(2);
  });
});
