// Growth and building: what a nation's savings invest, and what each thing a nation can build costs,
// takes and gives. The laws that run them are in laws/build.ts.

import type { Fact } from './world';

const fact = (value: number, unit: string, label: Fact['label'], source: string): Fact => ({ value, unit, label, source });
const WDI = 'recalled, not fetched: World Bank World Development Indicators, gross savings as a share of GDP, 2023';

/**
 * The share of its output each nation's people and firms save, which becomes new capacity at the
 * capital-output ratio (rebuildCostYears). A nation missing here saves DEFAULT_SAVINGS.
 */
export const SAVINGS: Readonly<Record<string, Fact>> = {
  CHN: fact(0.43, 'share of output', 'sourced', WDI),
  TWN: fact(0.39, 'share of output', 'sourced', `${WDI}; Taiwan from DGBAS national accounts`),
  JPN: fact(0.28, 'share of output', 'sourced', WDI),
  KOR: fact(0.34, 'share of output', 'sourced', WDI),
  PRK: fact(0.2, 'share of output', 'guess', 'no open national accounts; the regime directs investment and the Bank of Korea does not estimate savings'),
};
export const DEFAULT_SAVINGS = fact(0.25, 'share of output', 'guess', 'near the world average of gross savings');
