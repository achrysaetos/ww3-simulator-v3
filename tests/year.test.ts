import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { checkYear } from '../src/engine/harness';
import { raw, sites } from '../tools/data';


describe('an untouched year', () => {
  it('passes every believable-year check', () => {
    const sim = createSim(raw, sites);
    const reports = sim.advance(365);
    const failed = checkYear({ sim, days: 365, reports }).checks.filter((c) => !c.pass);
    expect(failed).toEqual([]);
  }, 60_000);

  it('gives the same world twice', () => {
    const a = createSim(raw, sites), b = createSim(raw, sites);
    a.advance(60);
    b.advance(60);
    expect(a.fingerprint()).toBe(b.fingerprint());
  }, 60_000);
});
