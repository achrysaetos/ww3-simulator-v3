// Goods and munitions: what each one is, how the economy and the people use it, and what the
// snapshot says about who makes, uses and trades it (data-build/out/goods.json). Every value is
// labelled like the rules in rules.ts.
//
// Six goods. Grain is the food, counted in person-days so that a region's food still reads as days
// of eating; its stock and price come from grain. Crude oil only feeds refineries, which make fuel.
// Gas and coal are burnt by power plants and by industry and homes. Chips are used up by industry.
// Steel is not a good here: every deep nation makes at least the steel it uses (China, Japan and
// Korea export a tenth to a third of theirs, Taiwan about breaks even), so no blockade or strike in
// the box makes it scarce, and a stock that never binds changes nothing.
//
// Three munitions, held by each nation's seat: missiles (ballistic, cruise and anti-ship), SAM
// interceptors, and artillery shells and rockets.

import {
  GOOD, GOODS, MUNITIONS, type Fact, type GoodsGeo, type Label, type Lane, type Owner, type Site,
} from './world';

const fact = (value: number, unit: string, label: Label, source: string): Fact => ({ value, unit, label, source });

export interface GoodDef {
  /** Its key in goods.json. */
  readonly key: string;
  readonly name: string;
  /** The unit its price is shown in. */
  readonly priceUnit: string;
  /** Share of output lost with none of the good's need met (the economy's use of it); a partial shortfall costs less than its share of this (shortageLoss). */
  readonly dependence: Fact;
  /** Share of the use outside power plants that is people at home and on the road rather than the economy. */
  readonly homeShare: Fact;
  /** Share of a nation's use burnt in power plants, where it has plants that burn it. */
  readonly powerShare: Fact;
  /** sites.json fuel names of the plants that burn it. */
  readonly plantFuels: readonly string[];
  /** Weight in what a household pays to live, which its backing for the government feels. */
  readonly basket: Fact;
  /** Share of the world's output of it made in the box's deep nations; the rest of the world makes the rest. */
  readonly boxShare: Fact;
  /** Share of what the rest of the world makes of it that it can add or hold back at once, and add again each year as it builds. */
  readonly spare: Fact;
}

export const GOOD_DEFS: readonly GoodDef[] = [
  {
    key: 'grain', name: 'Food', priceUnit: 'US$/t of grain',
    dependence: fact(0, 'share', 'guess', 'hunger works through people: deaths, flight and backing for the government, not output directly'),
    homeShare: fact(1, 'share', 'guess', 'people eat'), powerShare: fact(0, 'share', 'guess', 'none'), plantFuels: [],
    basket: fact(0.55, 'weight', 'guess', 'food is about half of what poorer households spend on necessities, a fifth to a quarter in rich East Asia; weighted up because a food price shock is what the public feels most'),
    boxShare: fact(0.23, 'share', 'guess', 'China grows about a fifth of the world\'s cereals (FAO, recalled), Japan and the Koreas a little more'),
    spare: fact(0.05, 'share', 'guess', 'exporters can release stocks and plant more, but a harvest comes once a year'),
  },
  {
    key: 'crudeOil', name: 'Crude oil', priceUnit: 'US$/bbl',
    dependence: fact(0, 'share', 'guess', 'only refineries use crude; its shortage reaches the economy as a fuel shortage'),
    homeShare: fact(0, 'share', 'guess', 'none'), powerShare: fact(0, 'share', 'guess', 'none'), plantFuels: [],
    basket: fact(0, 'weight', 'guess', 'households buy fuel, not crude'),
    boxShare: fact(0.05, 'share', 'guess', 'China pumps about 4.2 of the world\'s 82 million barrels a day (EIA, recalled)'),
    spare: fact(0.04, 'share', 'guess', 'OPEC spare capacity is 3 to 5% of world oil (IEA, recalled)'),
  },
  {
    key: 'refinedFuel', name: 'Fuel', priceUnit: 'US$/bbl',
    dependence: fact(0.3, 'share', 'guess', 'trucks, boats and tractors stop and naphtha crackers lose their feedstock, about a third of output in transport and industry; services keep most of theirs'),
    homeShare: fact(0.35, 'share', 'guess', 'private cars, heating oil and LPG, near a third of oil use in IEA balances for Japan, Korea and Taiwan'),
    powerShare: fact(0.03, 'share', 'guess', 'little oil is burnt for power outside Japan\'s peaking plants'), plantFuels: ['oil'],
    basket: fact(0.3, 'weight', 'guess', 'petrol and heating fuel in household budgets, weighted up for how loudly a fuel price shock is felt'),
    boxShare: fact(0.27, 'share', 'guess', 'the box\'s refineries run about 22 of the world\'s 83 million barrels a day (China 15, Japan and Korea about 3 each, recalled)'),
    spare: fact(0.05, 'share', 'guess', 'refineries outside the box run near 80% of capacity and can run harder'),
  },
  {
    key: 'gas', name: 'Gas', priceUnit: 'US$/t',
    dependence: fact(0.24, 'share', 'guess', 'industrial heat and feedstock, and the exhaust abatement fabs may not run without; kitchens and boilers switch to electricity or oil where they can'),
    homeShare: fact(0.25, 'share', 'guess', 'city gas for cooking and heating, a quarter to a third of gas outside power in Japan and Korea'),
    powerShare: fact(0.5, 'share', 'guess', 'Taiwan burns about 80% of its gas for power, Japan about 65%, Korea about 45% and China about 20% (IEA balances)'), plantFuels: ['gas'],
    basket: fact(0.15, 'weight', 'guess', 'household gas bills'),
    boxShare: fact(0.06, 'share', 'guess', 'China produces about 240 of the world\'s 4,100 bcm (IEA, recalled); Japan, Korea and Taiwan almost none'),
    spare: fact(0.03, 'share', 'guess', 'LNG plants run near full and new trains take years'),
  },
  {
    key: 'coal', name: 'Coal', priceUnit: 'US$/t',
    dependence: fact(0.12, 'share', 'guess', 'blast furnaces and cement kilns stop; electric-arc steel and the rest of the economy do not'),
    homeShare: fact(0.03, 'share', 'guess', 'a little household heating in north China and North Korea'),
    powerShare: fact(0.6, 'share', 'guess', 'China and Japan burn about 55 to 60% of their coal for power, Taiwan and Korea more (IEA balances)'), plantFuels: ['coal'],
    basket: fact(0, 'weight', 'guess', 'households feel coal through electricity, whose price is not modelled'),
    boxShare: fact(0.53, 'share', 'guess', 'China mines about 4.7 of the world\'s 8.8 Gt (IEA Coal 2024, recalled)'),
    spare: fact(0.1, 'share', 'guess', 'Indonesian and Australian mines answer price within months'),
  },
  {
    key: 'chips', name: 'Chips', priceUnit: 'US$ per US$ of 2024 chips',
    dependence: fact(0.25, 'share', 'guess', 'electronics, cars and machinery, about a quarter of manufacturing; the 2021 chip shortage cut world car output about 10% on a much smaller shortfall'),
    homeShare: fact(0, 'share', 'guess', 'chips are counted where industry uses them'), powerShare: fact(0, 'share', 'guess', 'none'), plantFuels: [],
    basket: fact(0, 'weight', 'guess', 'none'),
    boxShare: fact(0.74, 'share', 'sourced', 'recalled, not fetched: SIA/BCG \'Emerging Resilience\' 2024, world wafer capacity in 2022: China 24%, Korea 19%, Taiwan 18%, Japan 13%, the shares goods.json makes each nation\'s chip production from; Taiwan also makes about 60% of foundry output and 92% of the leading edge'),
    spare: fact(0.1, 'share', 'guess', 'fabs in the US, Europe, Israel and Singapore ran near 80% of capacity in 2024; a new fab takes two to three years'),
  },
];

/** Per good: output's dependence on it, and its weight in the living-cost basket, as flat arrays for the daily laws. */
export const DEPENDENCE = Float64Array.from(GOOD_DEFS, (d) => d.dependence.value);
export const BASKET = Float64Array.from(GOOD_DEFS, (d) => d.basket.value);

/**
 * Share of output lost with `met` of a need met, for a good or the grid whose loss with none is
 * `dependence`. The loss grows with the square of the shortfall: the first shortages fall on the
 * users who can best do without, and the deep ones on those who cannot.
 */
export const shortageLoss = (dependence: number, met: number) => dependence * (1 - Math.max(0, Math.min(1, met))) ** 1.5;

/**
 * Leading-edge logic chips (phone, PC and server processors, AI accelerators) are a part of the
 * chips good that only their makers can supply: Taiwan makes 92% and Korea 8% (goods.json
 * advancedShare, SIA/BCG). The products built around them stop without them however many other
 * chips there are.
 */
export const EDGE_DEPENDENCE = fact(0.07, 'share', 'guess', 'share of output lost with no leading-edge chips at all: phones, computers, servers and network gear, and the services run on new ones; China\'s computer, communication and electronics manufacturing is about a tenth of its industrial revenue (NBS, recalled), less in value added');

/**
 * Share of its snapshot stock of missiles and interceptors a nation holds back from daily fighting
 * unless it changes the setting: magazines kept for the decisive battle rather than spent on
 * harassment. After 2022 both Russia and Ukraine rationed their guided rounds once stocks fell; the
 * level is a guess.
 */
export const RESERVE = fact(0.3, 'share', 'guess', 'a third of the magazine kept for the decisive battle, as both sides rationed guided rounds in Ukraine after 2022');
/** The munitions a reserve holds back: the guided ones. Shells are fired as the guns need them. */
export const RESERVED: readonly boolean[] = [true, true, false];

export interface MunitionDef {
  readonly name: string;
  /** The goods.json munition types it counts. */
  readonly types: readonly string[];
  /** Share of its cost that is chips: guidance, seekers and radios. */
  readonly chips: Fact;
}

export const MUNITION_DEFS: readonly MunitionDef[] = [
  { name: 'missiles', types: ['ballisticMissile', 'cruiseMissile', 'antiShipMissile'], chips: fact(0.15, 'share', 'guess', 'seekers, guidance and data links, near the electronics share of a precision munition\'s cost') },
  { name: 'interceptors', types: ['samInterceptor'], chips: fact(0.25, 'share', 'guess', 'an interceptor is mostly seeker and guidance; the PAC-3 seeker alone is a large part of its cost') },
  { name: 'shells', types: ['artilleryShell'], chips: fact(0, 'share', 'guess', 'unguided shells and rockets carry none') },
];

// ---------------------------------------------------------------------------------------------
// goods.json, as the data build writes it.

interface RawFact { value: number; unit: string; label: string; source: string; low?: number; high?: number }
interface RawFlows { production: RawFact; consumption: RawFact; imports: RawFact; exports: RawFact; stock: RawFact; advancedShare?: RawFact }
export interface RawPlace {
  good: string; owner: string; role: 'refinery' | 'lngTerminal' | 'oilReserve' | 'fab';
  name: string; lon: number; lat: number; region: number; share: RawFact;
}
export interface RawGoods {
  goods: Record<string, { name: string; unit: string; price: RawFact }>;
  nations: Record<string, Record<string, RawFlows>>;
  seaEnergy: Record<string, { oilBySea: RawFact; gasBySea: RawFact; lngImports: RawFact }>;
  places: RawPlace[];
  munitions: {
    types: Record<string, { unitCost: RawFact }>;
    usInRegionShare: RawFact;
    nations: Record<string, Record<string, { stock: RawFact; production: RawFact }>>;
  };
}

/** The engine keeps three labels; a figure written from memory is sourced, and says so in its source. */
export function parseFact(f: RawFact): Fact {
  const recalled = f.label === 'sourced (recalled)';
  const label: Label = recalled ? 'sourced' : f.label === 'measured' || f.label === 'sourced' ? f.label : 'guess';
  return fact(f.value, f.unit, label, recalled ? `recalled, not fetched: ${f.source}` : f.source);
}

// ---------------------------------------------------------------------------------------------
// Building the goods geography.

/** guess: the fewest days of normal use any nation holds, whatever its books say: grain in mills and shops, fuel in tanks and pipes. */
const STOCK_FLOOR_DAYS = 7;
/** guess: the least a nation's lanes carry of any good, as a share of its use, so a nation that trades little of a good can still buy some. */
const LANE_FLOOR = 0.1;
/** guess: days of the box's trade the world market holds at the snapshot. */
export const WORLD_DAYS = 60;

export interface GoodsInput {
  readonly goods: RawGoods;
  readonly owners: readonly Owner[];
  readonly regions: readonly { id: number; kind: string; lon: number; lat: number; areaKm2: number; people: number; gdpUsd: number; arms?: number }[];
  readonly sites: readonly Site[];
  readonly lanes: readonly Lane[];
  readonly homeOwner: Int32Array;
  /** Per owner: share of its calories it grows at home (world.json foodSelfSufficiency). */
  readonly foodHome: Float64Array;
}

export interface GoodsBuilt {
  readonly geo: GoodsGeo;
  /** Per owner x munition: stock at the snapshot. */
  readonly munitionStock: Float64Array;
}

/** guess: crude a refinery runs per barrel a day of capacity in a nation whose refineries no source sizes: a usual utilisation. */
const UNKNOWN_RUNS = 0.8;

export function buildGoods(input: GoodsInput): GoodsBuilt {
  const { goods: raw, owners, regions, sites, lanes, homeOwner } = input;
  const O = owners.length, R = regions.length, L = lanes.length, G = GOODS;
  const num = (f: RawFact | undefined) => (f && Number.isFinite(f.value) ? f.value : 0);
  const perOwnerGood = () => new Float64Array(O * G);
  const price0 = new Float64Array(G), stockDays = perOwnerGood(), perDollar = perOwnerGood(), perPerson = perOwnerGood(), use0 = perOwnerGood();
  const net0 = perOwnerGood(), lane0 = perOwnerGood(), bill0 = new Float64Array(O);
  const made = new Float64Array(R * G), refine = new Float64Array(R), burn = new Float64Array(R * G);
  const burnPerMW = new Float64Array(R * G), perBpd = new Float64Array(O).fill(UNKNOWN_RUNS);
  const laneShare = new Float64Array(L * G);

  // Food is counted in person-days: one person-day is the box's grain use per person per day, priced at grain.
  let grain = 0, pop = 0;
  for (const o of owners) {
    const n = raw.nations[o.iso];
    if (o.depth !== 'deep' || !n?.grain) continue;
    grain += num(n.grain.consumption);
    pop += o.facts.population?.value ?? 0;
  }
  GOOD_DEFS.forEach((d, g) => { price0[g] = num(raw.goods[d.key]?.price) * (g === GOOD.food ? grain / Math.max(pop, 1) / 365 : 1); });

  const land = (o: number) => regions.filter((r) => r.kind === 'land' && homeOwner[r.id] === o);
  for (const o of owners) {
    const n = raw.nations[o.iso];
    if (o.depth !== 'deep' || !n) continue;
    const i = o.id, mine = land(i);
    const people = o.facts.population?.value ?? mine.reduce((a, r) => a + r.people, 0);
    const output = mine.reduce((a, r) => a + r.gdpUsd / 365, 0);
    const flows = (g: number) => n[GOOD_DEFS[g].key];
    const day = (f: RawFact | undefined) => num(f) / 365;

    // What it uses is what it makes plus what it imports less what it exports (apparent use), so
    // trade at the snapshot is the sourced trade and stocks hold. Refineries run all the crude used,
    // barrel for barrel, so fuel made is the crude refined.
    const use = new Float64Array(G), home = new Float64Array(G);
    for (let g = 0; g < G; g++) {
      const f = flows(g);
      if (!f) continue;
      home[g] = g === GOOD.fuel ? 0 : day(f.production);
      use[g] = Math.max(0, day(f.production) + day(f.imports) - day(f.exports));
    }
    home[GOOD.fuel] = use[GOOD.crude];
    use[GOOD.fuel] = Math.max(0, home[GOOD.fuel] + day(flows(GOOD.fuel)?.imports) - day(flows(GOOD.fuel)?.exports));
    use[GOOD.food] = people;
    home[GOOD.food] = people * input.foodHome[i];

    for (let g = 0; g < G; g++) {
      const f = flows(g);
      const days = g === GOOD.food ? (f ? (num(f.stock) / Math.max(num(f.consumption), 1)) * 365 : 0) : use[g] > 0 ? num(f?.stock) / use[g] : 0;
      stockDays[i * G + g] = Math.max(STOCK_FLOOR_DAYS, days);
      use0[i * G + g] = use[g];
      net0[i * G + g] = use[g] - home[g];
      lane0[i * G + g] = Math.max(Math.abs(net0[i * G + g]), LANE_FLOOR * use[g]);
      bill0[i] += price0[g] * net0[i * G + g];
    }

    // Where it is made. Farms, gas wells and mines spread by land and people together (guess: no source
    // gives grain, gas or coal by region); refineries by their barrels a day; fabs by their share. Home
    // crude is landed at the refineries, where the nation's own network would carry it anyway.
    const spread = mine.map((r) => Math.sqrt(r.areaKm2 * Math.max(r.people, 0)));
    const spreadSum = spread.reduce((a, x) => a + x, 0);
    for (const g of [GOOD.food, GOOD.gas, GOOD.coal]) {
      mine.forEach((r, k) => { made[r.id * G + g] = spreadSum > 0 ? (home[g] * spread[k]) / spreadSum : 0; });
    }
    const fabs = raw.places.filter((p) => p.owner === o.iso && p.role === 'fab' && homeOwner[p.region] === i);
    const fabShare = fabs.reduce((a, p) => a + num(p.share), 0);
    if (fabShare > 0) for (const p of fabs) made[p.region * G + GOOD.chips] += (home[GOOD.chips] * num(p.share)) / fabShare;
    else mine.forEach((r) => { made[r.id * G + GOOD.chips] = output > 0 ? (home[GOOD.chips] * r.gdpUsd) / 365 / output : 0; });

    const refineries = sites.filter((s) => s.kind === 'refinery' && s.size > 0 && homeOwner[s.region] === i);
    const bpd = refineries.reduce((a, s) => a + s.size, 0);
    if (bpd > 0) perBpd[i] = use[GOOD.crude] / bpd;
    if (bpd > 0) for (const s of refineries) refine[s.region] += (use[GOOD.crude] * s.size) / bpd;
    else mine.forEach((r) => { refine[r.id] = people > 0 ? (use[GOOD.crude] * r.people) / people : 0; });
    for (const r of mine) made[r.id * G + GOOD.crude] = use[GOOD.crude] > 0 ? (home[GOOD.crude] * refine[r.id]) / use[GOOD.crude] : 0;

    // Power plants burn their share of each fuel, by their MW among the nation's plants of that fuel.
    // The rest is used by the economy, per dollar of output, and by people at home.
    for (let g = 0; g < G; g++) {
      if (g === GOOD.food || g === GOOD.crude) continue;
      const d = GOOD_DEFS[g];
      const plants = sites.filter((s) => s.kind === 'power' && s.good === g && s.size > 0 && homeOwner[s.region] === i);
      const mw = plants.reduce((a, s) => a + s.size, 0);
      const burnt = mw > 0 ? d.powerShare.value * use[g] : 0;
      for (const s of plants) burn[s.region * G + g] += (burnt * s.size) / mw;
      // A plant burns the same per MW as the others of its fuel in its region, or else in its nation.
      for (const r of mine) burnPerMW[r.id * G + g] = mw > 0 ? burnt / mw : 0;
      const here = new Map<number, number>();
      for (const s of plants) here.set(s.region, (here.get(s.region) ?? 0) + s.size);
      for (const [r, m] of here) burnPerMW[r * G + g] = burn[r * G + g] / m;
      const rest = use[g] - burnt;
      perPerson[i * G + g] = people > 0 ? (d.homeShare.value * rest) / people : 0;
      perDollar[i * G + g] = output > 0 ? ((1 - d.homeShare.value) * rest) / output : 0;
    }
    perPerson[i * G + GOOD.food] = 1;
  }

  // Where each nation's trade in each good lands. Gas comes in at LNG terminals and crude at the
  // refineries, in their shares; what does not come by sea comes by pipeline over the overland lane.
  // Everything else spreads evenly over the nation's import lanes.
  for (const o of owners) {
    if (o.depth !== 'deep') continue;
    const mine = lanes.filter((l) => l.purpose === 'import' && homeOwner[l.to] === o.id);
    if (!mine.length) continue;
    const sea = raw.seaEnergy[o.iso];
    for (let g = 0; g < G; g++) {
      const role = g === GOOD.gas ? 'lngTerminal' : g === GOOD.crude ? 'refinery' : null;
      const bySea = !sea || !role ? 1 : num(g === GOOD.gas ? sea.gasBySea : sea.oilBySea);
      const places = role && sea ? raw.places.filter((p) => p.owner === o.iso && p.role === role && homeOwner[p.region] === o.id) : [];
      const total = places.reduce((a, p) => a + num(p.share), 0);
      const overland = mine.filter((l) => l.via.length === 0);
      if (!places.length || total <= 0) {
        for (const l of mine) laneShare[l.id * G + g] = 1 / mine.length;
        continue;
      }
      for (const p of places) {
        const lane = nearestLane(regions, mine.filter((l) => l.via.length > 0), p);
        if (lane) laneShare[lane.id * G + g] += (bySea * num(p.share)) / total;
      }
      const piped = 1 - bySea;
      for (const l of overland) laneShare[l.id * G + g] += piped / overland.length;
      if (!overland.length && piped > 0) for (const l of mine) laneShare[l.id * G + g] += piped / mine.length;
    }
  }

  // The rest of the world, outside the box, holds the world market's stock: some days of the box's trade.
  const world = owners.findIndex((o) => o.iso === 'WLD');
  const worldStock = new Float64Array(G);
  for (const o of owners) {
    if (o.depth !== 'deep') continue;
    for (let g = 0; g < G; g++) worldStock[g] += WORLD_DAYS * lane0[o.id * G + g];
  }
  // What the rest of the world can add to what it sells the box is a share of what it makes, which
  // is the box's own making scaled by the box's share of world output: it does not grow with the
  // box's trade, so a blockaded maker's sales are not made good from it.
  const worldSpare = Float64Array.from(GOOD_DEFS, (d, g) => {
    const share = d.boxShare.value, made = owners.reduce((a, o) => a + (o.depth === 'deep' ? use0[o.id * G + g] - net0[o.id * G + g] : 0), 0);
    return share > 0 ? d.spare.value * made * (1 - share) / share : 0;
  });
  const edge = Float64Array.from(owners, (o) => num(raw.nations[o.iso]?.chips?.advancedShare));

  // Munitions: open-source stocks and peacetime production; United States stocks are worldwide, so
  // only the Indo-Pacific share counts here.
  const munitionsMade = new Float64Array(O * MUNITIONS), munitionStock = new Float64Array(O * MUNITIONS), armed = new Uint8Array(O);
  const usShare = num(raw.munitions.usInRegionShare);
  for (const o of owners) {
    const m = raw.munitions.nations[o.iso];
    if (!m) continue;
    armed[o.id] = 1;
    const share = o.iso === 'USA' ? usShare : 1;
    MUNITION_DEFS.forEach((d, k) => {
      for (const t of d.types) {
        munitionStock[o.id * MUNITIONS + k] += share * num(m[t]?.stock);
        munitionsMade[o.id * MUNITIONS + k] += (share * num(m[t]?.production)) / 365;
      }
    });
  }
  const arms0 = new Float64Array(O);
  for (const r of regions) if (r.kind === 'land' && homeOwner[r.id] >= 0) arms0[homeOwner[r.id]] += r.arms ?? 0;
  const armsAt = Int32Array.from(regions.filter((r) => (r.arms ?? 0) > 0).map((r) => r.id));

  return {
    geo: { price0, stockDays, perDollar, perPerson, use0, net0, lane0, bill0, made, refine, burn, burnPerMW, perBpd, laneShare, world, worldStock, worldSpare, edge, munitionsMade, munitionStock0: munitionStock, munitionCost: munitionCost(raw), armed, arms0, armsAt },
    munitionStock,
  };
}

/** The sea lane of a nation ending nearest a place. */
function nearestLane(regions: readonly { lon: number; lat: number }[], lanes: readonly Lane[], p: { lon: number; lat: number; region: number }): Lane | null {
  let best: Lane | null = null, bd = Infinity;
  for (const l of lanes) {
    if (l.to === p.region) return l;
    const r = regions[l.to];
    const d = Math.hypot((r.lon - p.lon) * Math.cos((p.lat * Math.PI) / 180), r.lat - p.lat);
    if (d < bd) { bd = d; best = l; }
  }
  return best;
}

/** Unit cost of each munition at the snapshot, weighted by the box's stocks of the types it counts. */
export function munitionCost(raw: RawGoods): Float64Array {
  const out = new Float64Array(MUNITIONS);
  MUNITION_DEFS.forEach((d, k) => {
    let n = 0, usd = 0;
    for (const t of d.types) {
      const cost = raw.munitions.types[t]?.unitCost.value ?? 0;
      let stock = 0;
      for (const m of Object.values(raw.munitions.nations)) stock += m[t]?.stock.value ?? 0;
      n += stock;
      usd += stock * cost;
    }
    out[k] = n > 0 ? usd / n : 0;
  });
  return out;
}
