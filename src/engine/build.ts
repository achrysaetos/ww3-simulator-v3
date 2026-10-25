// Growth and building: what a nation's savings invest, and what each thing a nation can build costs,
// takes and gives. The laws that run them are in laws/build.ts.

import type { BuildKind, Fact } from './world';

const fact = (value: number, unit: string, label: Fact['label'], source: string): Fact => ({ value, unit, label, source });
const RECALL = 'recalled, not fetched:';
const WDI = `${RECALL} World Bank World Development Indicators, gross savings as a share of GDP, 2023`;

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

export interface BuildDef {
  readonly label: string;
  /**
   * For a site, its size once built, in its kind's measure (sites.ts SITE_KINDS); for arms works, the
   * US$ a day of equipment they add. A factory adds capacity at the capital-output ratio instead.
   */
  readonly size: number;
  readonly costUsd: Fact;
  readonly days: Fact;
}

export const BUILD_DEFS: Record<BuildKind, BuildDef> = {
  power: {
    label: 'Power plant', size: 1000,
    costUsd: fact(1.0e9, 'US$ for 1,000 MW of gas-fired combined cycle', 'sourced', `${RECALL} IEA/NEA Projected Costs of Generating Electricity 2020, combined-cycle gas near US$1,000 per kW in Japan and Korea, about US$560 in China`),
    days: fact(1095, 'days', 'sourced', `${RECALL} US EIA, a combined-cycle plant takes about three years to build`),
  },
  refinery: {
    label: 'Refinery', size: 200_000,
    costUsd: fact(5.0e9, 'US$ for 200,000 barrels a day', 'guess', 'new refineries cost US$20-30k per barrel a day of capacity'),
    days: fact(1460, 'days', 'guess', 'large refineries take four to five years from the decision to build'),
  },
  terminal: {
    label: 'LNG terminal', size: 4e6,
    costUsd: fact(0.4e9, 'US$ for a floating terminal landing 4 Mt a year', 'guess', 'a floating storage and regasification vessel costs US$300-400M, plus its jetty'),
    days: fact(365, 'days', 'guess', 'Germany\'s Wilhelmshaven floating terminal took about ten months from decision to first gas in 2022; one to two years is usual'),
  },
  port: {
    label: 'Port', size: 2,
    costUsd: fact(1.0e9, 'US$ for a medium harbour', 'guess', 'quays, cranes, dredged channels and yards; a large container terminal costs near US$1bn'),
    days: fact(1095, 'days', 'guess', 'three years for quays and a dredged channel'),
  },
  airbase: {
    label: 'Air base', size: 2,
    costUsd: fact(1.0e9, 'US$ for a main air base', 'guess', 'runway, hardened shelters, fuel farm and munitions stores'),
    days: fact(730, 'days', 'guess', 'two years; a runway alone takes months, shelters and stores longer'),
  },
  factory: {
    label: 'Factory', size: 0,
    costUsd: fact(1.0e9, 'US$ of plant and machinery', 'guess', 'a large modern plant'),
    days: fact(548, 'days', 'guess', 'eighteen months from ground broken to production'),
  },
  arms: {
    label: 'Arms works', size: 0.5e9 / 365,
    costUsd: fact(1.0e9, 'US$ of arms works', 'guess', 'a works making US$0.5bn of equipment a year'),
    days: fact(730, 'days', 'guess', 'two years; US 155 mm shell lines took about that after 2022'),
  },
};

/** A kind of building as a word inside a sentence: lower case, except an acronym such as LNG. */
export const buildWord = (kind: BuildKind) => (/^[A-Z]{2}/.test(BUILD_DEFS[kind].label) ? BUILD_DEFS[kind].label : BUILD_DEFS[kind].label.toLowerCase());

/** The same with its article: 'a power plant', 'an LNG terminal', 'new arms works'. */
export const aBuild = (kind: BuildKind) => (kind === 'arms' ? 'new arms works' : `${/^(?:[aeiou]|LNG)/i.test(buildWord(kind)) ? 'an' : 'a'} ${buildWord(kind)}`);

/** What it costs and how long it takes, as words: '$0.4bn' and 'about 12 months'. */
export function buildTerms(kind: BuildKind): { cost: string; time: string } {
  const def = BUILD_DEFS[kind], months = Math.round(def.days.value / 30.4);
  return { cost: `$${(def.costUsd.value / 1e9).toFixed(1)}bn`, time: `about ${months < 24 ? `${months} months` : `${Math.round(months / 12)} years`}` };
}

/** What a dollar of building takes besides money: steel and cement (as the coal that makes them), fuel, machinery, and hands. */
export const CONSTRUCTION = {
  coal: fact(1.9e-4, 'tonnes of coal per US$', 'guess', 'about 0.2 t of steel and 0.4 t of cement per US$1,000 of construction (China makes about 1bn t of steel and 2bn t of cement a year for about US$5tn of building), at 0.7 t of coking coal per tonne of steel and 0.12 t per tonne of cement'),
  fuel: fact(1e-4, 'barrels of fuel per US$', 'guess', 'diesel for earthmoving and haulage'),
  chips: fact(0.01, 'US$ of chips per US$', 'guess', 'electronics in the plant and machinery installed'),
  labour: fact(0.3, 'share of cost paid to workers', 'guess', 'labour is a third to a half of construction cost; workers are paid what output per worker is in their region'),
} as const;
