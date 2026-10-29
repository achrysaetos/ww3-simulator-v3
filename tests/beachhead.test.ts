import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, FORM, MAX_FORMATIONS, formCell } from '../src/engine/world';
import { holds, peopleOf } from '../src/engine/formations';
import { declareWar } from '../src/engine/orders';
import { raw, sites } from '../tools/data';
import { clearForces, recount, setForce } from '../tools/setup';

const HELD = 60_000;

/**
 * China holds Changhua with 60k in mid-April, at war with Taiwan, every nation but Taiwan on its
 * habits: its ferries and landing ships stand in Changhua's harbour where they landed them, and 100k
 * Taiwanese stand at Douliou next door, held to the player's orders so they do not go in. With `sunk`, every troop berth it has, the requisitioned ferries among
 * them, is gone two days in. The most Chinese troops on Taiwan's land on any of the next `days` days.
 */
function beachhead(sunk: boolean, days: number): number {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, f = s.forms, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const chn = iso('CHN'), twn = iso('TWN'), at = g.regions.find((r) => r.name === 'Changhua')!.id;
  sim.player = twn;
  sim.advance(105);
  declareWar(s, O, chn, twn);
  s.holder[at] = chn;
  clearForces(sim, at);
  setForce(sim, at, chn, FORCE.troops, HELD);
  setForce(sim, g.regions.find((r) => r.name === 'Douliou')!.id, twn, FORCE.troops, 100_000);
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === chn && holds(g, s, i, FORM.lift) > 0 && holds(g, s, i, FORM.warships) === 0) f.region[i] = at;
  recount(sim);
  sim.advance(2);
  if (sunk) {
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === chn) s.amount[formCell(g, i, FORM.lift)] = 0;
    recount(sim);
  }
  const home = new Set(g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === twn).map((r) => r.id));
  let most = 0;
  for (let d = 0; d < days; d++) {
    sim.advance(1);
    let n = 0;
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === chn && f.arm[i] === FORCE.troops && home.has(f.region[i])) n += peopleOf(g, s, i);
    most = Math.max(most, n);
  }
  return most;
}

describe('a beachhead', () => {
  // Catches a beachhead nobody reinforces: lift that stays where it landed, reserves that find no ships, or a campaign that gathers nowhere it cannot already hold.
  it('held with ships and reserves at home, receives a second wave within 45 days', () => {
    expect(beachhead(false, 45)).toBeGreaterThan(HELD + 10_000);
  }, 240_000);

  // Catches waves that cross with no ships: with every berth sunk, no Chinese troop reaches Taiwan.
  it('with its lift sunk, receives none', () => {
    expect(beachhead(true, 30)).toBeLessThanOrEqual(HELD);
  }, 240_000);
});
