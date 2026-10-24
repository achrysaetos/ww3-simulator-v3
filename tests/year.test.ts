import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { checkYear } from '../src/engine/harness';
import type { RawWorld } from '../src/engine/snapshot';

const raw = JSON.parse(readFileSync(new URL('../data-build/out/world.json', import.meta.url), 'utf8')) as RawWorld;

describe('an untouched year', () => {
  it('passes every believable-year check', () => {
    const sim = createSim(raw);
    const reports = sim.advance(365);
    const failed = checkYear({ sim, days: 365, reports }).checks.filter((c) => !c.pass);
    expect(failed).toEqual([]);
  }, 60_000);

  it('gives the same world twice', () => {
    const a = createSim(raw), b = createSim(raw);
    a.advance(60);
    b.advance(60);
    expect(a.fingerprint()).toBe(b.fingerprint());
  }, 60_000);
});
