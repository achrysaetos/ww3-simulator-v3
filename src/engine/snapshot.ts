// The one boundary where outside data enters: parse data-build/out/world.json, and the
// infrastructure in data-build/out/sites.json, into a World.
// Everything inside the engine trusts the shapes built here.

import {
  BELIEFS,
  BUILD,
  BUILDS,
  BUILD_KINDS,
  COHORTS,
  COHORT_YEARS,
  EQUIP,
  FORM,
  type Label,
  GOOD,
  GOODS,
  KIND,
  SETTING,
  SETTINGS,
  SITE_BUILDS,
  FOOTING,
  PRESSED_KINDS,
  STANCE,
  cell,
  cellCount,
  EQUIP_KINDS,
  MAX_FORMATIONS,
  goodKind,
  seatHolder,
  siteCell,
  type Fact,
  type Geography,
  type Lane,
  type Link,
  type Owner,
  type LinkKind,
  type Region,
  type RegionKind,
  type Site,
  type SiteBuildKind,
  type State,
  type World,
} from './world';
import { REST, fold, siteOf, siteWord } from './sites';
import { DEFAULT_SAVINGS, SAVINGS } from './build';
import { createPicture } from './knowledge';
import { beliefTables, seedOf } from './beliefs';
import { BANS, LEDGER, favourSeed } from './statecraft';
import { GOOD_DEFS, buildGoods, type RawGoods } from './goods';
import { START_READINESS, createFormations, holds, peopleOf, seedFormations, type OrbatRow, type RawOrbat } from './formations';
import { createChronicle } from './chronicle';

interface RawRegion {
  id: number; name: string; province: string; owner: string; kind: RegionKind;
  areaKm2: number; lon: number; lat: number; people: number; gdpUsd: number; ports: number;
  /** US$ per day of military equipment the region can make, and terrain from 0 (plain) to 1 (mountains). */
  arms?: number; rugged?: number;
}
/** A link; a route from an off-map home gives its km along the way, the rest run centre to centre. */
interface RawLink { a: number; b: number; kind: LinkKind; borderKm: number; roads: number; rails: number; km?: number }
interface RawOwner { id: string; name: string; facts: Record<string, Fact> }
interface RawForce { owner: string; region: number; troops: number; ships: number; planes: number; armour?: number; artillery?: number; airDefence?: number }
export interface RawWorld {
  date: string;
  owners: RawOwner[];
  regions: RawRegion[];
  links: RawLink[];
  /** Per region and owner, the forces open sources count: the yardstick for each nation's kit. */
  forces: RawForce[];
  /** data-build/out/orbat.json, which the boundary that reads the files attaches here: the formations. */
  orbat: RawOrbat;
  ties: RawTie[];
  trade: RawTrade[];
  /** data-build/out/goods.json, which the boundary that reads the files attaches here. */
  goods: RawGoods;
}

/** The share of nation a's goods exports that nation b buys. */
export interface RawTrade {
  a: string;
  b: string;
  share: number;
  label: Label;
  source: string;
}

/** A standing tie: allies fight for each other, partners arm each other short of that. */
export interface RawTie {
  a: string;
  b: string;
  kind: 'ally' | 'partner';
  label: Label;
  source: string;
}

/** data-build/out/sites.json: real places. The engine keeps the infrastructure among them. */
export interface SiteSource {
  readonly name: string;
  readonly url: string;
  readonly license: string;
  readonly vintage: string;
  readonly label: Label;
  /** What the site's size fields mean for this source. */
  readonly size: string;
}

interface SiteBase {
  readonly name: string;
  readonly lon: number;
  readonly lat: number;
  /** The nation whose land it stands on. */
  readonly owner: string;
  /** The world.json land region holding it. */
  readonly region: number;
  /** Key into RawSites.sources. */
  readonly src: string;
  /** Set to 'USA' on bases the United States runs inside Japan and South Korea. */
  readonly operator?: string;
}

export type RawSite =
  | (SiteBase & { readonly kind: 'city'; readonly population: number; readonly seat?: 'capital' | 'province' })
  | (SiteBase & { readonly kind: 'port'; readonly harbour: 'large' | 'medium' | 'small' })
  | (SiteBase & { readonly kind: 'power'; readonly mw: number; readonly fuel: string })
  | (SiteBase & { readonly kind: 'refinery'; readonly bpd?: number })
  | (SiteBase & { readonly kind: 'airport'; readonly class: 'large' | 'medium' | 'small' | 'base'; readonly military: boolean; readonly runwayM?: number; readonly iata?: string })
  | (SiteBase & { readonly kind: 'naval_base'; readonly weight?: number })
  | (SiteBase & { readonly kind: 'lng_terminal'; readonly tonnes: number });

export type RawSiteKind = RawSite['kind'];

export interface RailLine {
  readonly owner: string;
  /** [lon, lat] pairs. */
  readonly points: readonly (readonly [number, number])[];
}

export interface RawSites {
  readonly date: string;
  readonly sources: Readonly<Record<string, SiteSource>>;
  readonly sites: readonly RawSite[];
  readonly rails: readonly RailLine[];
}

/**
 * Every real place the engine and the map know: sites.json's, then goods.json's LNG terminals, which
 * sites.json does not list. A terminal's index is its position in this list, as for any site.
 */
export function allSites(raw: RawSites, goods: RawGoods): RawSites {
  const terminals: RawSite[] = goods.places.filter((p) => p.role === 'lngTerminal').map((p) => ({
    kind: 'lng_terminal', name: p.name, lon: p.lon, lat: p.lat, owner: p.owner, region: p.region, src: 'goods',
    tonnes: p.share.value * (goods.seaEnergy[p.owner]?.lngImports.value ?? 0),
  }));
  const source: SiteSource = {
    name: 'goods.json LNG terminals (Wikipedia, List of LNG terminals)', url: 'https://en.wikipedia.org/wiki/List_of_LNG_terminals',
    license: 'CC BY-SA 4.0', vintage: '2024', label: 'guess', size: 'tonnes of LNG received a year: the terminal\'s share of national receipts (storage share for Japan, guessed elsewhere)',
  };
  return { ...raw, sources: { ...raw.sources, goods: source }, sites: [...raw.sites, ...terminals] };
}

/** Where imports from the rest of the world enter the box: the approach to the Strait of Malacca. */
const WORLD_GATEWAY = { lon: 104.75, lat: 4.75 };
/** guess: share of output that keeps running with export lanes cut, when exports are not known. */
/** Names that take "the" inside a sentence. */
const ARTICLED = /^(United|Philippines|Netherlands)\b/;

const DEFAULT_EXPORT_SHARE = 0.2;
/**
 * Share of a nation's gross exports that is value its own economy added; the rest is imported parts
 * and materials, which a cut lane stops as well, so output loses only this share of the exports.
 * Japan is sourced (85.2%, OECD-WTO TiVA 2009, via RIETI); the rest are recalled from later TiVA
 * editions (China near 80% by 2018 after 67% in 2009, Korea near 65%, Taiwan near 60%) or guessed.
 */
const EXPORT_VALUE_ADDED: Readonly<Record<string, number>> = { JPN: 0.85, CHN: 0.8, KOR: 0.65, TWN: 0.6, PRK: 0.8 };
const DEFAULT_REVENUE_SHARE = 0.2;
export const START_TREASURY_DAYS = 30;
/** guess: coastal shipping links each port to this many nearest ports of the same nation. */
const COASTAL_NEIGHBOURS = 2;

/** guess: age shares for a nation with no sourced figures, near the East Asian average. */
const DEFAULT_YOUNG_SHARE = 0.17;
const DEFAULT_OLD_SHARE = 0.13;
/**
 * guess: relative risk of dying in a year for children, working-age people and the elderly. Typical
 * age-specific rates in East Asia are near 0.5, 2.5 and 40 per 1,000.
 */
const DEATH_RISK = [1, 5, 80];

/** Yearly growth of the working-age group from ageing and deaths alone, at the given age shares. */
function workingGrowth(shares: readonly number[], workingDeathsPerDay: number): number {
  return (shares[0] / COHORT_YEARS[0] - shares[1] / COHORT_YEARS[1]) / shares[1] - workingDeathsPerDay * 365;
}

export function parseWorld(raw: RawWorld, rawSites: RawSites, seed: number): World {
  const problems: string[] = [];
  if (!Array.isArray(raw.regions) || !Array.isArray(raw.links) || !Array.isArray(raw.owners)) {
    throw new Error('world.json: regions, links and owners must be arrays');
  }
  if (!raw.goods || typeof raw.goods.nations !== 'object' || !Array.isArray(raw.goods.places)) throw new Error('goods.json: nations and places are required');
  raw.regions.forEach((r, i) => {
    if (r.id !== i) problems.push(`regions[${i}].id is ${r.id}`);
  });
  if (problems.length) throw new Error(`world.json: ${problems.join('; ')}`);

  const owners: Owner[] = raw.owners.map((o, i) => {
    const the = ARTICLED.test(o.name) ? `the ${o.name}` : o.name;
    return { id: i, iso: o.id, name: o.name, the, whose: the.endsWith('s') ? `${the}'` : `${the}'s`, facts: o.facts };
  });
  const ownerIndex = new Map(owners.map((o) => [o.iso, o.id]));
  const O = owners.length;
  const R = raw.regions.length;

  // Census counts include people in uniform; those serving at home come out of the working-age civilians.
  const inUniform = new Float64Array(R);
  for (const f of raw.forces) if (raw.regions[f.region]?.owner === f.owner) inUniform[f.region] += f.troops + f.ships + f.planes;
  const ownerFacts = new Map(raw.owners.map((o) => [o.id, o.facts]));
  const ageShares = (iso: string): [number, number, number] => {
    const facts = ownerFacts.get(iso);
    const young = facts?.youngShare?.value ?? DEFAULT_YOUNG_SHARE, old = facts?.oldShare?.value ?? DEFAULT_OLD_SHARE;
    return [young, 1 - young - old, old];
  };
  const cohorts0 = raw.regions.map((r) => {
    const [y, w, o] = ageShares(r.owner);
    return [r.people * y, Math.max(0, r.people * w - inUniform[r.id]), r.people * o];
  });
  const regions: Region[] = raw.regions.map((r) => ({
    id: r.id, name: r.name, province: r.province, kind: r.kind, areaKm2: r.areaKm2, lon: r.lon, lat: r.lat, ports: r.ports,
    people0: cohorts0[r.id][0] + cohorts0[r.id][1] + cohorts0[r.id][2], working0: cohorts0[r.id][1],
    output0: r.gdpUsd / 365, rugged: r.rugged ?? 0,
  }));
  const links: Link[] = raw.links.map((l) => ({ ...l, km: l.km ?? distanceKm(regions[l.a], regions[l.b]) }));

  const fact = (o: number, key: string, fallback: number) => owners[o].facts[key]?.value ?? fallback;
  const perOwner = () => new Float64Array(O);
  const revenueShare = perOwner(), spend0 = perOwner(), outputTrend = perOwner(), savings = perOwner();
  const birthRate = perOwner(), deathRate = new Float64Array(O * COHORTS.length);
  const exportShare = perOwner(), quality = perOwner(), foodHome = perOwner();
  const electionTerm = perOwner(), capital = new Int32Array(O).fill(-1);
  for (const o of owners) {
    const i = o.id;
    const gdp = fact(i, 'gdpUsd', 0);
    revenueShare[i] = fact(i, 'revenuePctGdp', DEFAULT_REVENUE_SHARE * 100) / 100;
    spend0[i] = (revenueShare[i] * gdp) / 365;
    birthRate[i] = fact(i, 'birthsPer1000', 0) / 1000 / 365;
    // Deaths fall mostly on the old: spread the nation's crude death rate over the age groups by
    // relative risk, so that at the snapshot's age structure the total matches the sourced rate.
    const shares = ageShares(o.iso);
    const crude = fact(i, 'deathsPer1000', 0) / 1000 / 365;
    const k = crude / shares.reduce((sum, x, c) => sum + x * DEATH_RISK[c], 0);
    for (let c = 0; c < COHORTS.length; c++) deathRate[i * COHORTS.length + c] = k * DEATH_RISK[c];
    // Output per worker grows at the nation's real growth minus the growth of its working-age
    // people at the snapshot, so that output grows at the sourced rate while people age on their own.
    outputTrend[i] = (fact(i, 'gdpGrowthPct', 0) / 100 - workingGrowth(shares, deathRate[i * COHORTS.length + 1])) / 365;
    savings[i] = (SAVINGS[o.iso] ?? DEFAULT_SAVINGS).value;
    exportShare[i] = gdp > 0 && owners[i].facts.exportsUsd ? Math.min(0.8, fact(i, 'exportsUsd', 0) / gdp) * (EXPORT_VALUE_ADDED[o.iso] ?? 0.8) : DEFAULT_EXPORT_SHARE;
    quality[i] = fact(i, 'quality', 0.8);
    electionTerm[i] = fact(i, 'electionTermYears', 0) * 365.25;
    if (o.facts.capitalRegion) capital[i] = o.facts.capitalRegion.value;
    // Calories grown at home: the food that is not imported. Stocks and prices come from goods.json.
    foodHome[i] = fact(i, 'foodSelfSufficiency', 1);
  }

  const homeOwner = new Int32Array(R).fill(-1);
  for (const r of raw.regions) if (r.kind !== 'sea') homeOwner[r.id] = ownerIndex.get(r.owner) ?? -1;
  const books = new Uint8Array(O);
  for (const r of raw.regions) if (r.kind === 'land' && homeOwner[r.id] >= 0) books[homeOwner[r.id]] = 1;

  const adjacency = buildAdjacency(R, links);
  const sky = buildSkyNear(regions, links, adjacency);
  // Gas lands at LNG terminals and crude at refineries, so their regions get import lanes too.
  const entries = raw.goods.places.filter((p) => p.role === 'lngTerminal' || p.role === 'refinery');
  const lanes = buildLanes(raw, regions, links, ownerIndex, books, entries);


  const ties = raw.ties.flatMap((t) => {
    const i = ownerIndex.get(t.a), j = ownerIndex.get(t.b);
    return i === undefined || j === undefined ? [] : [{ i, j, kind: t.kind }];
  });
  const partners = new Uint8Array(O * O);
  for (const t of ties) if (t.kind === 'partner') partners[t.i * O + t.j] = partners[t.j * O + t.i] = 1;
  const planes0 = new Float64Array(O), personnel0 = new Float64Array(O);
  const tradeShare = new Float64Array(O * O);
  for (const t of raw.trade) {
    const i = ownerIndex.get(t.a), j = ownerIndex.get(t.b);
    if (i !== undefined && j !== undefined) tradeShare[i * O + j] = t.share;
  }

  const { sites, siteStart, slots, rest, real } = buildSites(allSites(rawSites, raw.goods), regions, ownerIndex, links, lanes, homeOwner);
  const goods = buildGoods({ goods: raw.goods, owners, regions: raw.regions, sites: real, lanes, homeOwner, books, foodHome });
  const beliefs = beliefTables(owners.map((o) => o.iso));

  const allied = new Int8Array(O * O);
  for (const t of ties) if (t.kind === 'ally') allied[t.i * O + t.j] = allied[t.j * O + t.i] = STANCE.ally;
  const geo: Geography = {
    date: raw.date, regions, links, lanes, sites, siteStart, rest, slots, owners, books, homeOwner, partners, tradeShare, planes0, personnel0, adjStart: adjacency.start, adjLink: adjacency.link, skyStart: sky.start, skyNear: sky.near,
    goods: goods.geo, revenueShare, spend0, outputTrend, savings, birthRate, deathRate, exportShare, quality, electionTerm, capital,
    beliefSeed: beliefs.seed, pressFreedom: beliefs.press, favourSeed: favourSeed(owners.map((o) => o.iso), allied),
    formations: [],
    floor: ladderFloor(owners.map((o) => o.iso)),
    warheads: Float64Array.from(owners, (o) => WARHEADS[o.iso]?.value ?? 0),
  };

  const state: State = {
    day: 0,
    seed,
    amount: new Float64Array(cellCount(geo)),
    holder: new Int32Array(R).fill(-1),
    stance: new Int8Array(O * O),
    offers: new Uint8Array(O * O),
    started: new Uint8Array(O * O),
    embargo: new Uint8Array(O * O),
    aim: new Int8Array(O),
    aimAt: new Int32Array(O).fill(-1),
    aimDay: new Int32Array(O).fill(-1),
    makes: new Int8Array(O).fill(-1),
    footing: new Int8Array(O * O),
    footingDay: new Int32Array(O * O).fill(-1),
    why: new Int8Array(O * O),
    pressed: new Float64Array(O * O * 2 * PRESSED_KINDS),
    pressedDay: new Int32Array(R * O).fill(-1),
    commit: new Int8Array(O * O),
    front: new Int32Array(O * O),
    push: new Float64Array(R * O),
    setting: new Float64Array(O * SETTINGS),
    nextElection: Int32Array.from(owners, (o) => (o.facts.nextElectionDay && electionTerm[o.id] > 0 ? Math.round(o.facts.nextElectionDay.value) : -1)),
    unrest: new Int32Array(O),
    warStart: new Int32Array(O).fill(-1),
    invaded: new Int32Array(O).fill(-1),
    casualties: new Float64Array(O),
    mourned: new Float64Array(O * R),
    protesting: new Uint8Array(O),
    worldTrade: Float64Array.from({ length: GOODS }, (_, k) => owners.reduce((a, o) => a + (books[o.id] ? goods.geo.net0[o.id * GOODS + k] : 0), 0)),
    picture: createPicture(geo),
    building: new Int32Array(R * BUILDS).fill(-1),
    sown: new Float64Array(R),
    evacuating: new Int16Array(R).fill(-1),
    fellDay: new Int32Array(O).fill(-1),
    requisitioned: new Int32Array(O).fill(-1),
    favour: geo.favourSeed.slice(),
    ban: new Uint8Array(O * O * BANS),
    works: new Float64Array(R * BUILDS),
    ledger: new Float64Array(O * LEDGER),
    forms: createFormations(),
    battles: [],
    chronicle: createChronicle(R),
  };
  state.footing.set(geo.floor);
  const a = state.amount;
  for (const r of raw.regions) {
    state.holder[r.id] = homeOwner[r.id];
    const o = state.holder[r.id];
    if (o < 0 || r.people <= 0) continue;
    COHORTS.forEach((k, c) => { a[cell(r.id, k)] = cohorts0[r.id][c]; });
    for (const b of BELIEFS) a[cell(r.id, b)] = regions[r.id].people0 * seedOf(geo, state, o, b);
    if (r.kind !== 'land') continue;
    a[cell(r.id, KIND.arms)] = r.arms ?? 0;
    a[cell(r.id, KIND.capacity)] = r.gdpUsd / 365;
    // Each region starts with its nation's days of stock for what it uses.
    const G = GOODS, gd = goods.geo;
    for (let k = 0; k < G; k++) {
      const use = k === 0 ? r.people : gd.perDollar[o * G + k] * (r.gdpUsd / 365) + gd.perPerson[o * G + k] * r.people + gd.burn[r.id * G + k] + (k === 1 ? gd.refine[r.id] : 0);
      a[cell(r.id, goodKind(k))] = use * gd.stockDays[o * G + k];
    }
  }
  if (goods.geo.world >= 0) for (let k = 0; k < GOODS; k++) a[cell(seatHolder(geo, goods.geo.world), goodKind(k))] = goods.geo.worldStock[k];
  for (const o of owners) {
    a[cell(seatHolder(geo, o.id), KIND.money)] = spend0[o.id] * START_TREASURY_DAYS;
    a[cell(seatHolder(geo, o.id), KIND.reservists)] = fact(o.id, 'reservists', 0);
    state.setting[o.id * SETTINGS + SETTING.taxRate] = revenueShare[o.id];
    state.setting[o.id * SETTINGS + SETTING.militaryBudget] = fact(o.id, 'militaryUsd', 0) / 365;
  }
  const kitTotal = new Float64Array(O * EQUIP_KINDS).fill(-1);
  for (const f of raw.forces) {
    const o = ownerIndex.get(f.owner);
    if (o === undefined) continue;
    const at = o * EQUIP_KINDS;
    kitTotal[at + EQUIP.armour] = Math.max(0, kitTotal[at + EQUIP.armour]) + (f.armour ?? 0);
    kitTotal[at + EQUIP.artillery] = Math.max(0, kitTotal[at + EQUIP.artillery]) + (f.artillery ?? 0);
    kitTotal[at + EQUIP.airDefence] = Math.max(0, kitTotal[at + EQUIP.airDefence]) + (f.airDefence ?? 0);
  }
  seedFormations(geo, state, { rows: raw.orbat.rows.map((row) => ({ ...row, region: berth(geo, ownerIndex.get(row.owner), row) })) }, ownerIndex, kitTotal, START_READINESS);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!state.forms.alive[i]) continue;
    const o = state.forms.owner[i], p = peopleOf(geo, state, i);
    personnel0[o] += p;
    planes0[o] += holds(geo, state, i, FORM.aircraft);
  }
  for (const t of ties) if (t.kind === 'ally') state.stance[t.i * O + t.j] = state.stance[t.j * O + t.i] = STANCE.ally;
  for (const site of sites) a[siteCell(geo, site.id)] = 1;
  return { geo, state };
}

/** guess: degrees from a region's centre at which its buildable sites stand, spread round it by kind. */
const SLOT_OFFSET_DEG = 0.06;

/**
 * One buildable site per land region of a deep nation and site build kind, after the real sites:
 * power plants, refineries and air bases anywhere, ports on the coast, LNG terminals where an
 * import lane lands.
 */
function buildSlots(regions: readonly Region[], links: readonly Link[], lanes: readonly Lane[], homeOwner: Int32Array, first: number): { sites: Site[]; slots: Int32Array } {
  const coast = new Uint8Array(regions.length), landing = new Uint8Array(regions.length);
  for (const l of links) if (l.kind === 'coast') coast[l.a] = coast[l.b] = 1;
  // An LNG terminal goes only where ships land; an overland lane such as a pipeline has no sea leg.
  for (const l of lanes) if (l.purpose === 'import' && l.via.length > 0) landing[l.to] = 1;
  const slots = new Int32Array(regions.length * SITE_BUILDS).fill(-1), sites: Site[] = [];
  for (const r of regions) {
    if (r.kind !== 'land' || homeOwner[r.id] < 0) continue;
    for (const kind of BUILD_KINDS.slice(0, SITE_BUILDS) as SiteBuildKind[]) {
      const b = BUILD[kind];
      if ((kind === 'port' && !coast[r.id]) || (kind === 'terminal' && !landing[r.id])) continue;
      const angle = (b * 2 * Math.PI) / SITE_BUILDS, id = first + sites.length;
      slots[r.id * SITE_BUILDS + b] = id;
      sites.push({
        id, kind, name: `${r.name} ${siteWord(kind)}`, region: r.id, size: 0, index: -1, operator: -1, good: kind === 'power' ? GOOD.gas : -1,
        lon: r.lon + (SLOT_OFFSET_DEG * Math.cos(angle)) / Math.cos((r.lat * Math.PI) / 180), lat: r.lat + SLOT_OFFSET_DEG * Math.sin(angle),
      });
    }
  }
  return { sites, slots };
}

/**
 * The infrastructure on land regions: the named sites ordered by region so each region's
 * sites are one run of ids, then the sites nations can build; the smaller real sites folded into their
 * region (rest); and every real site, named or folded, for the goods' shares (real).
 */
function buildSites(raw: RawSites, regions: readonly Region[], ownerIndex: ReadonlyMap<string, number>, links: readonly Link[], lanes: readonly Lane[], homeOwner: Int32Array): { sites: Site[]; siteStart: Int32Array; slots: Int32Array; rest: Float64Array; real: Site[] } {
  if (!raw || !Array.isArray(raw.sites)) throw new Error('sites.json: sites must be an array');
  const kept = raw.sites.flatMap((s, index) => {
    const what = siteOf(s);
    if (!what || regions[s.region]?.kind !== 'land' || !(what.size > 0)) return [];
    const operator = s.operator === undefined ? -1 : ownerIndex.get(s.operator) ?? -1;
    const good = s.kind === 'power' ? GOOD_DEFS.findIndex((d) => d.plantFuels.includes(s.fuel)) : -1;
    return [{ ...what, name: s.name, region: s.region, lon: s.lon, lat: s.lat, index, operator, good }];
  }).sort((x, y) => x.region - y.region || x.index - y.index);
  // The biggest site of each kind in each province, and of each foreign-run kind there (US bases), keeps its name; ties go to the first listed.
  const biggest = new Map<string, number>();
  for (const s of [...kept].sort((x, y) => y.size - x.size || x.index - y.index)) {
    const key = `${homeOwner[s.region]} ${regions[s.region].province} ${s.kind} ${s.operator}`;
    if (!biggest.has(key)) biggest.set(key, s.index);
  }
  const named = new Set(biggest.values()), rest = new Float64Array(regions.length * REST);
  for (const s of kept) if (!named.has(s.index)) fold(rest, s);
  const sites: Site[] = kept.filter((s) => named.has(s.index)).map((s, id) => ({ id, ...s }));
  const siteStart = new Int32Array(regions.length + 1);
  for (const s of sites) siteStart[s.region + 1]++;
  for (let r = 0; r < regions.length; r++) siteStart[r + 1] += siteStart[r];
  const built = buildSlots(regions, links, lanes, homeOwner, sites.length);
  return { sites: [...sites, ...built.sites], siteStart, slots: built.slots, rest, real: kept.map((s, id) => ({ id, ...s })) };
}

function distanceKm(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6371;
}

function buildAdjacency(R: number, links: readonly Link[]) {
  const count = new Int32Array(R + 1);
  for (const l of links) {
    count[l.a + 1]++;
    count[l.b + 1]++;
  }
  for (let i = 0; i < R; i++) count[i + 1] += count[i];
  const start = count.slice();
  const fill = count.slice();
  const link = new Int32Array(links.length * 2);
  links.forEach((l, id) => {
    link[fill[l.a]++] = id;
    link[fill[l.b]++] = id;
  });
  return { start, link };
}

/** guess: an island's sky takes in the land across the water from it whose centre lies this close; Kinmen lies 2 to 10 km off Xiamen, its district's centre 57 km from Quanzhou's, and the Taiwan Strait is 130 to 180 km wide. */
const SKY_ACROSS_KM = 100;

/**
 * Per region, the regions whose sky reaches its own (CSR over region ids): every region linked to it,
 * homes off the map aside, and for an island, land with no land border, the land across a sea zone it
 * touches within SKY_ACROSS_KM, both ways. So Kinmen sits under the mainland's fighters and launchers.
 */
function buildSkyNear(regions: readonly Region[], links: readonly Link[], adj: { start: Int32Array; link: Int32Array }) {
  const R = regions.length, near: Set<number>[] = Array.from({ length: R }, () => new Set());
  const other = (k: number, r: number) => (links[adj.link[k]].a === r ? links[adj.link[k]].b : links[adj.link[k]].a);
  for (let r = 0; r < R; r++) for (let k = adj.start[r]; k < adj.start[r + 1]; k++) if (regions[other(k, r)].kind !== 'home') near[r].add(other(k, r));
  for (let r = 0; r < R; r++) {
    if (regions[r].kind !== 'land') continue;
    let island = true;
    for (let k = adj.start[r]; k < adj.start[r + 1]; k++) if (links[adj.link[k]].kind === 'land') island = false;
    if (!island) continue;
    for (let k = adj.start[r]; k < adj.start[r + 1]; k++) {
      const z = other(k, r);
      if (regions[z].kind !== 'sea') continue;
      for (let j = adj.start[z]; j < adj.start[z + 1]; j++) {
        const v = other(j, z);
        if (v === r || regions[v].kind !== 'land' || distanceKm(regions[r], regions[v]) >= SKY_ACROSS_KM) continue;
        near[r].add(v);
        near[v].add(r);
      }
    }
  }
  const start = new Int32Array(R + 1);
  for (let r = 0; r < R; r++) start[r + 1] = start[r] + near[r].size;
  return { start, near: Int32Array.from(near.flatMap((x) => [...x].sort((a, b) => a - b))) };
}

/**
 * Shortest sea paths (Dijkstra over sea zones) from one zone to every zone, remembered per start
 * zone because many coastal regions share their first zone.
 */
/** A binary heap of ids keyed by distance, the lower id first on equal distance. */
class MinHeap {
  private keys: number[] = [];
  private ids: number[] = [];
  get size() { return this.ids.length; }
  private less(a: number, b: number) {
    return this.keys[a] < this.keys[b] || (this.keys[a] === this.keys[b] && this.ids[a] < this.ids[b]);
  }
  private swap(a: number, b: number) {
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
    [this.ids[a], this.ids[b]] = [this.ids[b], this.ids[a]];
  }
  push(key: number, id: number) {
    this.keys.push(key);
    this.ids.push(id);
    for (let i = this.ids.length - 1; i > 0;) {
      const up = (i - 1) >> 1;
      if (!this.less(i, up)) break;
      this.swap(i, up);
      i = up;
    }
  }
  pop(): number {
    const top = this.ids[0], last = this.ids.length - 1;
    this.swap(0, last);
    this.keys.pop();
    this.ids.pop();
    for (let i = 0; ;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < last && this.less(l, m)) m = l;
      if (r < last && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return top;
  }
}

function seaRouter(regions: readonly Region[], links: readonly Link[]) {
  const n = regions.length;
  const nbr: number[][] = Array.from({ length: n }, () => []);
  const len: number[][] = Array.from({ length: n }, () => []);
  for (const l of links) {
    if (l.kind !== 'sea') continue;
    nbr[l.a].push(l.b); len[l.a].push(l.km);
    nbr[l.b].push(l.a); len[l.b].push(l.km);
  }
  const memo = new Map<number, { dist: Float64Array; pathTo: (to: number) => number[] | null }>();
  return (from: number) => {
    const known = memo.get(from);
    if (known) return known;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    dist[from] = 0;
    // Zones settle nearest first, ties to the lowest id, so the paths do not depend on the heap.
    const heap = new MinHeap();
    heap.push(0, from);
    while (heap.size > 0) {
      const u = heap.pop();
      if (done[u] || regions[u].kind !== 'sea') continue;
      done[u] = 1;
      for (let k = 0; k < nbr[u].length; k++) {
        const v = nbr[u][k], d = dist[u] + len[u][k];
        if (d < dist[v]) { dist[v] = d; prev[v] = u; heap.push(d, v); }
      }
    }
    const pathTo = (to: number): number[] | null => {
      if (dist[to] === Infinity) return null;
      const p: number[] = [];
      for (let v = to; v >= 0; v = prev[v]) p.push(v);
      return p.reverse();
    };
    const paths = { dist, pathTo };
    memo.set(from, paths);
    return paths;
  };
}

function buildLanes(raw: RawWorld, regions: readonly Region[], links: readonly Link[], ownerIndex: Map<string, number>, books: Uint8Array, entries: readonly { owner: string; region: number }[]): Lane[] {
  const R = regions.length;
  const seaOf = (r: number) => regions[r].kind === 'sea';
  const coastZones: number[][] = Array.from({ length: R }, () => []);
  for (const l of links) {
    if (l.kind !== 'coast') continue;
    if (seaOf(l.a)) coastZones[l.b].push(l.a); else coastZones[l.a].push(l.b);
  }
  const nearestSea = (p: { lon: number; lat: number }) => {
    let best = -1, bd = Infinity;
    for (const r of regions) if (r.kind === 'sea') {
      const d = distanceKm(r, p);
      if (d < bd) { bd = d; best = r.id; }
    }
    return best;
  };
  const lanes: Lane[] = [];
  const add = (from: number, to: number, via: number[], purpose: Lane['purpose']) =>
    lanes.push({ id: lanes.length, from, to, via, purpose });

  const ports = (iso: string) => {
    const own = raw.regions.filter((r) => r.owner === iso && r.kind === 'land' && coastZones[r.id].length > 0);
    const landing = new Set(entries.filter((e) => e.owner === iso).map((e) => e.region));
    const withPort = own.filter((r) => r.ports > 0 || landing.has(r.id));
    return (withPort.length ? withPort : own).map((r) => r.id);
  };
  const seaPaths = seaRouter(regions, links);
  const viaFrom = (paths: ReturnType<typeof seaPaths>, port: number): number[] | null => {
    let best: number[] | null = null;
    for (const z of coastZones[port]) {
      const p = paths.pathTo(z);
      if (p && (!best || p.length < best.length)) best = p;
    }
    return best;
  };

  const gateway = nearestSea(WORLD_GATEWAY);
  const fromGateway = seaPaths(gateway);
  const world = ownerIndex.get('WLD');
  for (const o of raw.owners) {
    if (!books[ownerIndex.get(o.id)!]) continue;
    const own = ports(o.id);
    if (world !== undefined) {
      for (const port of own) {
        const via = viaFrom(fromGateway, port);
        if (via) add(R + world, port, via, 'import');
      }
    }
    // Coastal shipping between a nation's own coastal regions, so islands are supplied by sea.
    const coast = raw.regions.filter((r) => r.owner === o.id && r.kind === 'land' && coastZones[r.id].length > 0).map((r) => r.id);
    // Each coastal region links to its nearest coastal neighbours and to its nearest port, so that
    // every island reaches the ports where imports land.
    const seen = new Set<string>();
    for (const here of coast) {
      const paths = seaPaths(coastZones[here][0]);
      const reach = (list: number[]) => list.filter((q) => q !== here)
        .map((q) => ({ q, via: viaFrom(paths, q) }))
        .filter((x): x is { q: number; via: number[] } => x.via !== null)
        .sort((x, y) => x.via.length - y.via.length);
      const chosen = [...reach(coast).slice(0, COASTAL_NEIGHBOURS), ...reach(own).slice(0, 1)];
      for (const { q, via } of chosen) {
        const key = here < q ? `${here}-${q}` : `${q}-${here}`;
        if (seen.has(key)) continue;
        seen.add(key);
        add(here, q, via, 'coastal');
      }
    }
  }
  // Russia's pipelines and railways into China and North Korea run overland: no sea zones to deny.
  const rus = raw.regions.find((r) => r.owner === 'RUS');
  if (rus) {
    for (const iso of ['CHN', 'PRK']) {
      const border = links
        .filter((l) => (l.a === rus.id || l.b === rus.id) && l.kind === 'land')
        .map((l) => (l.a === rus.id ? l.b : l.a))
        .filter((r) => raw.regions[r].owner === iso)
        .sort((x, y) => (raw.links.find((l) => (l.a === y || l.b === y) && (l.a === rus.id || l.b === rus.id))?.rails ?? 0) -
          (raw.links.find((l) => (l.a === x || l.b === x) && (l.a === rus.id || l.b === rus.id))?.rails ?? 0));
      if (border.length) add(rus.id, border[0], [], 'import');
    }
  }
  return lanes;
}

/**
 * Where a formation the orbat places at `r` starts: a naval base whose point falls just offshore
 * belongs to the owner's nearest port, so a fleet starts at its base, not at sea.
 */
/**
 * The rungs nations already stood on toward each other on 1 January 2025, each a floor their will steps
 * down to rather than calm. China's coast guard and aircraft were in Taiwan's waters and air defence
 * zone almost daily through 2024: 3,070 aircraft in the year (sourced: Taiwan National Security Bureau,
 * 2024 total, from the Ministry of National Defense daily reports).
 */
const LADDER_SEED: readonly { readonly by: string; readonly on: string; readonly rung: keyof typeof FOOTING; readonly source: string }[] = [
  { by: 'CHN', on: 'TWN', rung: 'pressure', source: 'Taiwan MND daily reports of PLA aircraft and ships around Taiwan, 2024; NSB year total 3,070 aircraft' },
];

/**
 * Nuclear warheads held by each nuclear power on the map, total inventory. China and North Korea at
 * January 2025 are SIPRI's (Yearbook 2025 press release, 16 June 2025, read 2026-10-29); the others are
 * FAS's Status of World Nuclear Forces at the start of 2026 (read 2026-10-29), within a few per cent of
 * a year earlier.
 */
const WARHEADS: Readonly<Record<string, Fact>> = {
  RUS: { value: 5420, unit: 'warheads', label: 'sourced', source: 'FAS Status of World Nuclear Forces 2026, total inventory' },
  USA: { value: 5042, unit: 'warheads', label: 'sourced', source: 'FAS Status of World Nuclear Forces 2026, total inventory' },
  CHN: { value: 600, unit: 'warheads', label: 'sourced', source: 'SIPRI Yearbook 2025: at least 600 in January 2025' },
  IND: { value: 190, unit: 'warheads', label: 'sourced', source: 'FAS Status of World Nuclear Forces 2026, total inventory' },
  PAK: { value: 170, unit: 'warheads', label: 'sourced', source: 'FAS Status of World Nuclear Forces 2026, total inventory' },
  PRK: { value: 50, unit: 'warheads', label: 'sourced', source: 'SIPRI Yearbook 2025: around 50 assembled in January 2025' },
};

function ladderFloor(isos: readonly string[]): Int8Array {
  const O = isos.length, floor = new Int8Array(O * O);
  for (const row of LADDER_SEED) {
    const a = isos.indexOf(row.by), b = isos.indexOf(row.on);
    if (a >= 0 && b >= 0) floor[a * O + b] = FOOTING[row.rung];
  }
  return floor;
}

function berth(g: Geography, o: number | undefined, row: OrbatRow): number {
  const r = row.region, port = (x: number) => g.regions[x].kind === 'land' && !!g.regions[x].ports;
  if (o === undefined || row.arm !== 'fleet' || g.regions[r].kind !== 'sea') return r;
  let best = r;
  for (const x of g.regions) {
    if (g.homeOwner[x.id] !== o || !port(x.id)) continue;
    if (best === r || distanceKm(g.regions[r], x) < distanceKm(g.regions[r], g.regions[best])) best = x.id;
  }
  return best;
}
