// Who uses energy: electricity from the grid, and the fuel, gas and coal burnt outside power plants.
// A nation short of one rations it by user, and how much output that leaves depends on who is
// served. Taiwan's shares stand in for every nation's.

import { GOOD, type Fact } from './world';

const fact = (value: number, unit: string, label: Fact['label'], source: string): Fact => ({ value, unit, label, source });

/** What users draw: electricity, and each good burnt outside power plants. */
export type Carrier = 'power' | 'fuel' | 'gas' | 'coal';

/** The goods that are carriers, by good index. */
export const CARRIER_OF: Readonly<Partial<Record<number, Carrier>>> = { [GOOD.fuel]: 'fuel', [GOOD.gas]: 'gas', [GOOD.coal]: 'coal' };

/** The goods that are carriers. Electricity's hold on output is Params.powerDependence, for every user alike. */
type Good = Exclude<Carrier, 'power'>;

/** A kind of energy user: its share of output, its share of each carrier's use, its output's hold on each good, and whether it makes the exports a blockade or a lost market idles. */
interface User {
  readonly name: string;
  readonly exports: boolean;
  readonly output: Fact;
  readonly use: Readonly<Record<Carrier, Fact>>;
  /** Share of the user's output lost for each share of its need for a good not met. */
  readonly needs: Readonly<Record<Good, Fact>>;
}

const need = (value: number, source: string) => fact(value, 'share of the user\'s output lost with none of it', 'guess', source);

/**
 * Energy users in the order a nation short of a carrier serves them. For electricity that is most
 * output per kWh first. For fuel it is the order of the IEA's emergency demand restraint and Taiwan's
 * Petroleum Administration Act: essential services and freight, farms and fishing keep their fuel,
 * industry is cut, and private driving goes first. Homes add no output and go last.
 */
export const USERS: readonly User[] = [
  { name: 'services', exports: false,
    output: fact(0.62, 'share of output', 'guess', 'Taiwan DGBAS national accounts put services near 62% of GDP (recalled, not checked)'),
    use: {
      power: fact(0.2, 'share of electricity', 'guess', 'Taiwan MOEA Energy Statistics put services near a fifth of electricity sold (recalled, not checked)'),
      fuel: fact(0.05, 'share of fuel outside power plants', 'guess', 'service firms\' vans, standby generators and commercial heating; MOEA energy balances put services near 2-5% of oil products (recalled)'),
      gas: fact(0.15, 'share of gas outside power plants', 'guess', 'restaurants, hotels, hospitals and offices on city gas; MOEA puts services near a sixth of gas outside power (recalled)'),
      coal: fact(0, 'share of coal outside power plants', 'guess', 'services burn no coal'),
    },
    needs: {
      fuel: need(0.2, 'service firms\' own vans, deliveries and standby generators; commuting is homes\' fuel and freight is transport\'s'),
      gas: need(0.1, 'kitchens, laundries and hot water, which switch to electricity where they can'),
      coal: need(0, 'services burn no coal'),
    } },
  { name: 'fabs and electronics', exports: true,
    output: fact(0.16, 'share of output', 'guess', 'electronic parts and computers near half of manufacturing, which is about a third of Taiwan\'s GDP'),
    use: {
      power: fact(0.2, 'share of electricity', 'guess', 'TSMC alone used about 8% of Taiwan\'s electricity in 2023, near 16% of industry\'s (sourced: S&P Global Ratings 2024, as reported); the rest of the electronic parts industry about as much again'),
      fuel: fact(0.02, 'share of fuel outside power plants', 'guess', 'fabs run on electricity; little oil beyond solvents and backup generators'),
      gas: fact(0.1, 'share of gas outside power plants', 'guess', 'fabs burn gas for exhaust abatement and process heat'),
      coal: fact(0, 'share of coal outside power plants', 'guess', 'fabs burn no coal'),
    },
    needs: {
      fuel: need(0.1, 'backup generators and solvents; the tools run on electricity'),
      gas: need(0.5, 'a fab may not run without its exhaust abatement, which burns gas'),
      coal: need(0, 'fabs burn no coal'),
    } },
  { name: 'farms, transport and the energy industry', exports: false,
    output: fact(0.04, 'share of output', 'guess', 'farming about 1.5% of GDP, utilities and transport the rest'),
    use: {
      power: fact(0.07, 'share of electricity', 'guess', 'what MOEA lists besides industry, services and homes: power plants\' and refineries\' own use, rail, farms (recalled)'),
      fuel: fact(0.2, 'share of fuel outside power plants', 'guess', 'road freight, buses, domestic shipping and aviation, fishing boats and farm machinery: transport near a third of Taiwan\'s oil products in MOEA balances (recalled), less the private cars counted under homes'),
      gas: fact(0.05, 'share of gas outside power plants', 'guess', 'refineries\' and gas works\' own use'),
      coal: fact(0.02, 'share of coal outside power plants', 'guess', 'a little in coke ovens\' and gas works\' own use'),
    },
    needs: {
      fuel: need(0.9, 'trucks, boats, aircraft and tractors stop without it'),
      gas: need(0.3, 'refineries and gas works can burn their own fuel instead'),
      coal: need(0.2, 'coke ovens are a small part of what this user does'),
    } },
  { name: 'other industry', exports: true,
    output: fact(0.18, 'share of output', 'guess', 'the rest of industry and construction'),
    use: {
      power: fact(0.35, 'share of electricity', 'guess', 'industry near 55% of Taiwan\'s electricity (MOEA, recalled) less fabs and electronics: petrochemicals, steel, cement, paper'),
      fuel: fact(0.38, 'share of fuel outside power plants', 'guess', 'naphtha feedstock for the petrochemical plants, near two fifths of Taiwan\'s oil products in MOEA balances (recalled), and industrial fuel oil'),
      gas: fact(0.45, 'share of gas outside power plants', 'guess', 'industrial heat and chemical feedstock, the largest use of gas outside power in MOEA balances (recalled)'),
      coal: fact(0.95, 'share of coal outside power plants', 'guess', 'steel, cement, paper and chemicals use nearly all the coal power plants do not'),
    },
    needs: {
      fuel: need(0.7, 'naphtha crackers stop without feedstock, and the plastics and fibres made from it with them'),
      gas: need(0.5, 'process heat and chemical feedstock; boilers on fuel oil or coal can stand in for some'),
      coal: need(0.6, 'blast furnaces and cement kilns stop; electric-arc steel and the rest of industry do not'),
    } },
  { name: 'homes', exports: false,
    output: fact(0, 'share of output', 'guess', 'homes add no output; going without energy is hardship, which people feel through the energy they get'),
    use: {
      power: fact(0.18, 'share of electricity', 'guess', 'households near 18% of electricity sold (MOEA, recalled)'),
      fuel: fact(0.35, 'share of fuel outside power plants', 'guess', 'private cars, heating oil and LPG, near a third of oil use in IEA balances for Japan, Korea and Taiwan'),
      gas: fact(0.25, 'share of gas outside power plants', 'guess', 'city gas for cooking and heating, a quarter to a third of gas outside power in Japan and Korea'),
      coal: fact(0.03, 'share of coal outside power plants', 'guess', 'a little household heating in north China and North Korea'),
    },
    needs: {
      fuel: need(0, 'homes add no output'),
      gas: need(0, 'homes add no output'),
      coal: need(0, 'homes add no output'),
    } },
];

/** Homes' share of a carrier's use: the part of a good's use outside power plants that follows people rather than output. */
export const homeUse = (c: Carrier): Fact => USERS[USERS.length - 1].use[c];

const EXPORTERS_OUTPUT = USERS.reduce((a, u) => a + (u.exports ? u.output.value : 0), 0);

/** The share of exporters still working once `exportsLost` of output has gone with exports. */
const exporting = (exportsLost: number) => Math.max(0, 1 - exportsLost / EXPORTERS_OUTPUT);

/** Today's need of a carrier as a share of its normal need, with exporters idled by lost exports. */
export function needShare(c: Carrier, exportsLost: number): number {
  const k = exporting(exportsLost);
  let need = 0;
  for (const u of USERS) need += u.use[c].value * (u.exports ? k : 1);
  return need;
}

/** Today's need of a carrier by the economy (every user but homes), as a share of the economy's normal need. */
export function economyNeedShare(c: Carrier, exportsLost: number): number {
  const home = homeUse(c).value;
  return home < 1 ? (needShare(c, exportsLost) - home) / (1 - home) : 1;
}

/**
 * The share of the output still made (after lost exports) that `supply` of a carrier keeps going,
 * `supply` counted against the carrier's normal need; exporters idled by lost exports draw nothing.
 * Before rationing every user of the carrier gets the share `even` of its need; `rationed` is how
 * far the nation has moved from that to serving users in the order of USERS. A user loses its
 * `needs` share of its output for each share of its need not met, all of it for electricity.
 */
export function servedOutput(c: Carrier, supply: number, even: number, exportsLost: number, rationed: number): number {
  if (supply >= 1) return 1;
  const k = exporting(exportsLost);
  let made = 0, cut = 0, first = 0, left = supply;
  for (const u of USERS) {
    const x = u.exports ? k : 1, p = u.use[c].value * x, o = u.output.value * x;
    const hold = c === 'power' ? 1 : u.needs[c].value;
    made += o;
    if (p <= 0) { cut += o; first += o; continue; }
    cut += o * (1 - hold * (1 - Math.min(1, even)));
    const take = Math.min(left, p);
    first += o * (1 - hold * (1 - take / p));
    left -= take;
  }
  return made > 0 ? (cut + rationed * (first - cut)) / made : 1;
}

/** A good's hold on a nation's whole output: its users' `needs`, weighted by their output. */
export function dependence(c: Good): Fact {
  const made = USERS.reduce((a, u) => a + u.output.value, 0);
  const value = USERS.reduce((a, u) => a + u.output.value * u.needs[c].value, 0) / made;
  return fact(Math.round(value * 1000) / 1000, 'share', 'guess', `its users' needs in users.ts, weighted by their output`);
}
