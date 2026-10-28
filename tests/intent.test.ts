import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { aimOf, aimSeen } from '../src/engine/aims';
import { STANCE } from '../src/engine/world';
import { raw, sites } from '../tools/data';

/** China against Taiwan over a year, with the US partnership with Taiwan kept or cut. */
function year(usBacksTaiwan: boolean) {
  const sim = createSim(raw, sites, { habits: true });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const iso = (c: string) => g.owners.findIndex((x) => x.iso === c);
  const chn = iso('CHN'), twn = iso('TWN'), usa = iso('USA');
  if (!usBacksTaiwan) (g.partners as unknown as Uint8Array)[usa * O + twn] = 0;
  let aimed = -1, seen = -1, war = -1;
  for (let d = 0; d < 365 && war < 0; d++) {
    sim.advance(1);
    if (aimed < 0 && aimOf(sim.world, chn)) aimed = s.day;
    if (seen < 0 && aimSeen(sim.world, sim.tally, twn, chn)) seen = s.day;
    if (s.stance[chn * O + twn] === STANCE.war) war = s.day;
  }
  return { aimed, seen, war, started: war >= 0 && s.started[chn * O + twn] === 1 };
}

describe('wars of choice', () => {
  it('a claimant the US deters holds no aim and starts no war', () => {
    const r = year(true);
    expect(r.aimed).toBe(-1);
    expect(r.war).toBe(-1);
  }, 120_000);

  it('without its backer the rival sees the aim first, and the war comes only after the preparation', () => {
    const r = year(false);
    expect(r.aimed).toBeGreaterThanOrEqual(0);
    expect(r.seen).toBeGreaterThanOrEqual(0);
    expect(r.seen).toBeLessThan(r.war);
    expect(r.war - r.aimed).toBeGreaterThanOrEqual(60);
    expect(r.started).toBe(true);
  }, 120_000);
});
