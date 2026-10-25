import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../tools/accept';

// Acceptance scenarios that pass today stay passing. Scenarios that fail or are not built yet run
// through `npx tsx tools/accept.ts`; move one here once it passes.
const HOLDING = ['energy-blockade', 'blockade-year', 'munitions', 'route', 'place', 'one-lane-cut', 'why-chains', 'invariants'];

describe('acceptance scenarios that hold', () => {
  for (const name of HOLDING) {
    it(name, () => {
      const failed = SCENARIOS[name].play().bands.filter((b) => b.verdict === 'FAIL').map((b) => `${b.claim}: ${b.got}`);
      expect(failed).toEqual([]);
    }, 120_000);
  }
});
