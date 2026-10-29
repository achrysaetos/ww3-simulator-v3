// Builds out/orbat.json, the East Asia order of battle as named formations owning people, kit, lift
// and magazines. It reads v1's orbat and platform catalog as data at build time; the engine never
// imports v1. Rerun with `npm run orbat` after the v1 data or world.json changes; the output is the
// same bytes for the same inputs.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Label = 'measured' | 'sourced' | 'guess';
type Arm = 'army' | 'fleet' | 'air';
type KitKind = 'armour' | 'artillery' | 'airDefence' | 'aircraft' | 'warships' | 'lift';
type Magazine = 'interceptors' | 'missiles';

interface OrbatRow {
  owner: string;
  name: string;
  parent: string;
  arm: Arm;
  region: number;
  people: number;
  kit: Partial<Record<KitKind, number>>;
  magazine: Record<Magazine, number>;
  label: Label;
  source: string;
  onlyAtWar?: true;
  /** Coast guard hulls: a white-hull formation patrols other nations' waters at peace. */
  whiteHulls?: number;
}

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = resolve(ROOT, 'data-build/out');
const V1 = resolve(process.env.WW3_V1 ?? resolve(ROOT, '../ww3-simulator'), 'src/data');
const readOut = (name: string) => JSON.parse(readFileSync(resolve(OUT, name), 'utf8'));

// ---- v1 at the boundary: the shapes this script reads, nothing more.

interface V1Entry {
  nation: string;
  name: string;
  kind: string;
  base: { name: string; lat: number; lon: number };
  equipment: Record<string, number>;
  personnel?: number;
  extraMagazine?: Record<string, number>;
  source?: string;
}
interface V1Platform {
  id: string;
  class: string;
  domain: string;
  crew: number;
  loadout: { munition: string; count: number }[];
  capacity?: { troops?: number };
}
interface V1Munition { id: string; kind: string }

/** Which v1 entries come in, and the service command each file's entries answer to. */
const SOURCES: readonly { file: string; exports: readonly string[]; parent: string; cite?: string; keep?: (e: V1Entry) => boolean }[] = [
  // `cite` is the v1 file's header citation, for files whose entries carry no source of their own.
  { file: 'east/chn-plaa.ts', exports: ['chnPlaa'], parent: 'PLA Ground Force', cite: 'Blasko, The Chinese Army Today; totals calibrated to IISS Military Balance 2025' },
  { file: 'east/chn-airborne.ts', exports: ['chnAirborne'], parent: 'PLA Air Force Airborne Corps', cite: 'IISS Military Balance 2025' },
  { file: 'east/chn-plaaf.ts', exports: ['chnPlaaf'], parent: 'PLA Air Force', cite: 'DoD China Military Power Report 2024; IISS Military Balance 2025' },
  { file: 'east/chn-plan.ts', exports: ['chnPlan'], parent: 'PLA Navy', cite: 'IISS Military Balance 2025 plus 2025 commissionings' },
  { file: 'east/chn-plarf.ts', exports: ['chnPlarf'], parent: 'PLA Rocket Force', cite: 'DoD China Military Power Report 2024' },
  { file: 'east/prk.ts', exports: ['prk'], parent: 'Korean People\'s Army', cite: 'IISS Military Balance 2025' },
  // Russia east of Lake Baikal: the Eastern Military District and the Pacific Fleet, which world.json's
  // Russian forces stand for. Units further west stay off the map.
  ...(['rus-ground', 'rus-airdefense', 'rus-aerospace', 'rus-navy', 'rus-strategic'] as const).map((f, i) => ({
    file: `east/${f}.ts`,
    exports: [['rusGround', 'rusAirDefense', 'rusAerospace', 'rusNavy', 'rusStrategic'][i]],
    parent: f === 'rus-navy' ? 'Pacific Fleet' : 'Eastern Military District',
    cite: 'IISS Military Balance 2025 and open-source compilations',
    keep: (e: V1Entry) => e.base.lon >= 106,
  })),
  { file: 'east/csto.ts', exports: ['csto'], parent: 'Armed Forces', cite: 'IISS Military Balance 2025' },
  { file: 'rest/japan.ts', exports: ['japan'], parent: 'Japan Self-Defense Forces' },
  { file: 'rest/korea.ts', exports: ['southKorea'], parent: 'Republic of Korea Armed Forces' },
  { file: 'rest/taiwan.ts', exports: ['taiwan'], parent: 'Republic of China Armed Forces' },
  { file: 'rest/india.ts', exports: ['india'], parent: 'Indian Armed Forces' },
  { file: 'rest/pakistan.ts', exports: ['pakistan'], parent: 'Pakistan Armed Forces' },
  { file: 'rest/southeast-asia.ts', exports: ['philippines', 'vietnam'], parent: 'Armed Forces' },
  // The United States in the Indo-Pacific: entries whose base lies on the map.
  ...(['usa-army', 'usa-air', 'usa-navy', 'usa-marines', 'usa-strategic'] as const).map((f, i) => ({
    file: `west/${f}.ts`,
    exports: [['usaArmy', 'usaAir', 'usaNavy', 'usaMarines', 'usaStrategic'][i]],
    parent: 'US Indo-Pacific Command',
  })),
];

/** v3 kit kind of each v1 platform class; classes with no row are not counted as kit. */
const CLASS_KIT: Readonly<Record<string, Exclude<KitKind, 'lift'>>> = {
  // world.json's armour facts count tanks, IFVs and APCs together, so the kind does too.
  mbt: 'armour', ifv: 'armour', apc: 'armour', recon: 'armour',
  sp_artillery: 'artillery', towed_artillery: 'artillery', mlrs: 'artillery',
  sam_long: 'airDefence', sam_medium: 'airDefence', shorad: 'airDefence', abm: 'airDefence',
  fighter: 'aircraft', multirole: 'aircraft', attack_aircraft: 'aircraft', bomber: 'aircraft', stealth_bomber: 'aircraft',
  awacs: 'aircraft', tanker: 'aircraft', transport_aircraft: 'aircraft', maritime_patrol: 'aircraft', ew_aircraft: 'aircraft',
  isr_drone: 'aircraft', strike_drone: 'aircraft', attack_helo: 'aircraft', transport_helo: 'aircraft', asw_helo: 'aircraft',
  carrier: 'warships', amphibious: 'warships', cruiser: 'warships', destroyer: 'warships', frigate: 'warships', corvette: 'warships',
  ssn: 'warships', ssk: 'warships', ssgn: 'warships', ssbn: 'warships',
};

/** v1 platforms that are coast guard hulls (sourced in v1 to the DoD China Military Power Report 2024). */
const WHITE_HULLS = new Set(['ccg_cutter', 'ccg_patrol']);
/**
 * People of each nation's coast guard, outside its navy's share of the armed forces. sourced: "As of 2017,
 * China's 17,000-plus CCG personnel crewed 225 ships of over five hundred tons ... and at least another
 * 1,050 vessels confined to closer waters" (Erickson, Hickey and Holst, Naval War College Review 72.2, 2019).
 */
const COAST_GUARD_PEOPLE: Readonly<Record<string, number>> = { CHN: 17_000 };

/** Magazine each munition kind fills, following goods.json's munition types; nuclear rounds, bombs, shells, short-range and air-to-air missiles stay out. */
const MUNITION_MAG: Readonly<Record<string, Magazine>> = {
  sam: 'interceptors', abm: 'interceptors',
  srbm: 'missiles', mrbm: 'missiles', irbm: 'missiles', hgv: 'missiles',
  cruise: 'missiles', antiship_cruise: 'missiles', antiship_ballistic: 'missiles',
};

const ARM_OF_KIND: Readonly<Record<string, Arm>> = {
  maneuver: 'army', artillery: 'army', air_defense: 'army', missile: 'army',
  air_wing: 'air', surface_group: 'fleet', submarine: 'fleet',
};

// ---- the map

interface Region { id: number; name: string; owner: string; kind: 'land' | 'sea' | 'outside' | 'home'; ports: number; lon: number; lat: number }
interface Owner { id: string; name: string; facts: Record<string, { value: number; label: Label; source: string } | undefined> }
interface Forces { owner: string; troops: number; ships: number; planes: number }

const world = readOut('world.json') as { owners: Owner[]; regions: Region[]; forces: Forces[] };
const geometry = readOut('geometry.json') as { features: { id: number; geometry: { type: string; coordinates: number[][][] | number[][][][] } }[] };

const polygons = geometry.features.map((f) => {
  const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][][];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const ring of polys.flat()) for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { region: f.id, polys, box: [x0, y0, x1, y1] };
});

function inRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function regionAt(lon: number, lat: number): number {
  for (const p of polygons) {
    const [x0, y0, x1, y1] = p.box;
    if (lon < x0 || lon > x1 || lat < y0 || lat > y1) continue;
    if (p.polys.some((poly) => inRing(lon, lat, poly[0]) && !poly.slice(1).some((hole) => inRing(lon, lat, hole)))) return p.region;
  }
  return -1;
}

function km(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

/** Distance from a point to the nearest vertex of a region's outline. */
function kmTo(region: number, lon: number, lat: number): number {
  let best = Infinity;
  for (const ring of polygons[region].polys.flat()) for (const [x, y] of ring) best = Math.min(best, km(lon, lat, x, y));
  return best;
}

const fits = (arm: Arm, r: Region) => (arm === 'fleet' ? r.kind === 'sea' || (r.kind === 'land' && r.ports > 0) : r.kind !== 'sea');

/**
 * The region holding the base point when it suits the arm (land for army and air, a port or the sea for
 * a fleet). Otherwise the nearest region that suits it, preferring the owner's own land for army and air.
 */
function place(owner: string, arm: Arm, lon: number, lat: number): { region: number; moved: number } {
  const at = regionAt(lon, lat);
  if (at >= 0 && fits(arm, world.regions[at]) && (arm === 'fleet' || world.regions[at].owner === owner || !ownsLand(owner))) return { region: at, moved: 0 };
  const pool = world.regions.filter((r) => fits(arm, r) && (arm === 'fleet' || !ownsLand(owner) || r.owner === owner));
  let region = -1, moved = Infinity;
  for (const r of pool) {
    const d = kmTo(r.id, lon, lat);
    if (d < moved) { moved = d; region = r.id; }
  }
  return { region, moved: Math.round(moved) };
}

const ownsLand = (owner: string) => world.regions.some((r) => r.owner === owner && (r.kind === 'land' || r.kind === 'outside'));

// ---- the yardstick: people per owner and service

const ARMS: readonly Arm[] = ['army', 'fleet', 'air'];

/** Active personnel for owners whose world.json facts lack the figure: World Bank MS.MIL.TOTL.P1 2020 as v1's world.json carries it, or a guess. */
const V1_NATIONS = (JSON.parse(readFileSync(resolve(V1, 'generated/world.json'), 'utf8')) as { nations: { iso3: string; stats: { armedForces?: number } }[] }).nations;
function otherTotal(owner: string): { value: number; label: Label; source: string } | undefined {
  if (owner === 'BTN') return { value: 8000, label: 'guess', source: 'Royal Bhutan Army about 8,000, as recalled; no World Bank figure' };
  const n = V1_NATIONS.find((x) => x.iso3 === owner)?.stats.armedForces;
  return n ? { value: n, label: 'sourced', source: 'World Bank MS.MIL.TOTL.P1 2020, as v1 data/generated/world.json carries it' } : undefined;
}

// ---- build

const catalog = (await import(resolve(V1, 'catalog/index.ts'))) as { platforms: V1Platform[]; munitions: V1Munition[] };
const ALIASES = ((await import(resolve(V1, 'orbat/aliases.ts'))) as { ALIASES: Record<string, string> }).ALIASES;
const platform = new Map(catalog.platforms.map((p) => [p.id, p]));
const munition = new Map(catalog.munitions.map((m) => [m.id, m]));

function kitOf(e: V1Entry): { kit: OrbatRow['kit']; magazine: OrbatRow['magazine']; crew: number; domains: Record<string, number>; whiteHulls?: number } {
  const kit: OrbatRow['kit'] = {};
  let whiteHulls = 0;
  const magazine = { interceptors: 0, missiles: 0 };
  const domains: Record<string, number> = {};
  let crew = 0;
  const addRounds = (id: string, n: number) => {
    const mag = MUNITION_MAG[munition.get(ALIASES[id] ?? id)?.kind ?? ''];
    if (mag) magazine[mag] += n;
  };
  for (const [raw, n] of Object.entries(e.equipment)) {
    const p = platform.get(ALIASES[raw] ?? raw);
    if (!p) throw new Error(`${e.nation} ${e.name}: unknown platform ${raw}`);
    crew += p.crew * n;
    if (WHITE_HULLS.has(p.id)) whiteHulls += n;
    const k = CLASS_KIT[p.class];
    if (k) kit[k] = (kit[k] ?? 0) + n;
    if (p.class !== 'infantry' && p.class !== 'truck') domains[p.domain] = (domains[p.domain] ?? 0) + n;
    if ((p.domain === 'sea' || p.domain === 'subsurface') && p.capacity?.troops) kit.lift = (kit.lift ?? 0) + p.capacity.troops * n;
    for (const l of p.loadout) addRounds(l.munition, l.count * n);
  }
  for (const [id, n] of Object.entries(e.extraMagazine ?? {})) addRounds(id, n);
  return { kit, magazine, crew, domains, ...(whiteHulls && { whiteHulls }) };
}

/** v1's kind, or for strategic and logistics units the domain most of their kit belongs to. */
function armOf(kind: string, domains: Record<string, number>): Arm {
  const known = ARM_OF_KIND[kind];
  if (known) return known;
  const top = Object.entries(domains).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  return top === 'sea' || top === 'subsurface' ? 'fleet' : top === 'air' ? 'air' : 'army';
}

/** A row before people are scaled: `weight` is v1's personnel (or a guess row's), `crew` the crew of its kit times three, v1's rule where it gives no personnel. */
interface Draft extends Omit<OrbatRow, 'people'> { weight?: number; crew: number; home?: true }

const owners = new Set(world.owners.map((o) => o.id));
const MAP_BOX = polygons.reduce(([x0, y0, x1, y1], p) => [Math.min(x0, p.box[0]), Math.min(y0, p.box[1]), Math.max(x1, p.box[2]), Math.max(y1, p.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
const onMap = (lon: number, lat: number) => lon >= MAP_BOX[0] && lon <= MAP_BOX[2] && lat >= MAP_BOX[1] && lat <= MAP_BOX[3];
/** Owners whose land runs off the map (one 'outside' region) keep units based beyond its edge; the rest drop them. */
const runsOffMap = (owner: string) => world.regions.some((r) => r.owner === owner && r.kind === 'outside');

/**
 * The v1 entries that stand at their nation's home off the map (homes.py): the forces it could send east
 * within months. For the United States, the Indo-Pacific Command's guess of two or three more carrier
 * groups, submarines and fighter and bomber wings from Hawaii, Alaska and the west coast; for Russia, the
 * Central Military District's air and missile units between the Urals and Lake Baikal (its manoeuvre
 * brigades v1 places in Ukraine). The choice of units is a guess.
 */
const AT_HOME: Readonly<Record<string, { readonly parent: string; readonly units: readonly string[] }>> = {
  USA: { parent: 'US Indo-Pacific Command', units: [
    'Carrier Strike Group 3 (Abraham Lincoln, CVW-9)', 'Carrier Strike Group 9 (Theodore Roosevelt, CVW-11)',
    'Naval Surface Group Southwest destroyers (DESRON 1, 21, 23)', 'Destroyer Squadron 31', 'Destroyer Squadron 9',
    'Submarine Squadron 1', 'Submarine Squadron 7', 'Submarine Squadron 11',
    '3rd Wing', '15th Wing / 154th Wing (HI ANG)', '354th Fighter Wing', '366th Fighter Wing', '388th Fighter Wing (with 419th FW AFRC)',
    '28th Bomb Wing', 'Marine Aircraft Group 11', 'Marine Aircraft Group 24',
  ] },
  RUS: { parent: 'Central Military District', units: [
    '712th Guards Fighter Aviation Regiment', '2nd Guards Bomber Aviation Regiment', '200th Guards Heavy Bomber Aviation Regiment',
    '337th Helicopter Regiment', '119th Missile Brigade',
  ] },
};
const homeOf = (owner: string) => world.regions.find((r) => r.owner === owner && r.kind === 'home')?.id ?? -1;
const atHome = (e: V1Entry) => (AT_HOME[e.nation]?.units.includes(e.name) ? homeOf(e.nation) : -1);

/** v1 entries moved to where world.json's builder puts the same force. */
const RELOCATE: Readonly<Record<string, { name: string; lon: number; lat: number; why: string }>> = {
  'Carrier Strike Group 1 (Carl Vinson, CVW-2)': { name: 'the Philippine Sea', lon: 127.75, lat: 21.25, why: 'us_forces.py keeps one 3rd Fleet carrier group deployed in the western Pacific (guess); v1\'s San Diego group stands for it' },
};

/** Army and air units of owners whose land is all on the map are dropped when the nearest land is this far: Guam's, which the map has as sea. */
const FAR_KM = 300;
const dropped: string[] = [];

function draft(owner: string, name: string, parent: string, arm: Arm, lon: number, lat: number, base: string, rest: Pick<Draft, 'kit' | 'magazine' | 'label' | 'source' | 'weight' | 'whiteHulls'> & { crew?: number; onlyAtWar?: true }): Draft | undefined {
  const { region, moved } = place(owner, arm, lon, lat);
  if (arm !== 'fleet' && moved > FAR_KM && !runsOffMap(owner)) {
    dropped.push(`${owner} ${name} (${base}, ${moved} km from the nearest land region)`);
    return undefined;
  }
  const where = moved ? `; ${base} is not in a ${arm === 'fleet' ? 'port or sea' : 'land'} region of the map, so placed in the nearest one, ${moved} km away` : '';
  return { owner, name, parent, arm, region, crew: 0, ...rest, source: rest.source + where };
}

const drafts: Draft[] = [];
const keep = (d: Draft | undefined): d is Draft => d !== undefined;
for (const s of SOURCES) {
  const mod = (await import(resolve(V1, 'orbat', s.file))) as Record<string, V1Entry[]>;
  for (const name of s.exports) {
    for (const e of mod[name]) {
      const home = atHome(e);
      if (!owners.has(e.nation) || e.kind === 'space' || (s.keep && !s.keep(e) && home < 0)) continue;
      const at = RELOCATE[e.name] ?? e.base;
      if (home < 0 && !onMap(at.lon, at.lat) && !runsOffMap(e.nation)) continue;
      const { kit, magazine, crew, domains, whiteHulls } = kitOf(e);
      if (home >= 0) {
        drafts.push({
          owner: e.nation, name: e.name, parent: AT_HOME[e.nation].parent, arm: armOf(e.kind, domains), region: home, crew: crew * 3, kit, magazine, label: 'sourced',
          weight: e.personnel, home: true,
          source: `v1 orbat/${s.file} (${e.source ?? s.cite}), based at ${e.base.name}; at home off the map (${world.regions[home].name}); kit as v1 lists it, people at the in-box scale of its service`,
        });
        continue;
      }
      const moved = RELOCATE[e.name] ? `; moved from ${e.base.name} to ${at.name}: ${RELOCATE[e.name].why}` : '';
      const d = draft(e.nation, e.name, s.parent, armOf(e.kind, domains), at.lon, at.lat, at.name, {
        kit, magazine, label: 'sourced', weight: e.personnel, crew: crew * 3, ...(whiteHulls && { whiteHulls }),
        source: `v1 orbat/${s.file} (${e.source ?? s.cite}), based at ${e.base.name}; kit as v1 lists it, ${whiteHulls ? 'people its share by crew of the coast guard\'s sourced total' : 'people scaled to world.json'}${moved}`,
      });
      if (d) drafts.push(d);
    }
  }
}

const NONE = { interceptors: 0, missiles: 0 };
const RUS_HOME = 'v1 places the army\'s manoeuvre brigades in Ukraine, while world.json counts 80,000 Russian troops in the box (guess); this row is the army\'s home garrison, depots and newly raised units, its share of the people a guess, its kit an equal share of world.json\'s in-box Russian kit beyond what v1\'s units hold';
const USA_HQ = 'v1 lists the US combat units in the region but not their headquarters and support, which DoD personnel reports put in Korea and Okinawa (see us_forces.py); the share of the people a guess';

/** Guess rows for formations v1 lacks, each with its reasoning. */
const GUESSES: readonly Draft[] = [
  // China's civilian roll-on/roll-off ferries, which the PLA trains to requisition for a crossing. A fleet
  // that exists only at war; its crews are civilians, outside the PLA Navy's people.
  draft('CHN', 'Fujian RO-RO requisition', 'PLA Navy', 'fleet', 119.3, 26.05, 'Fuzhou', {
    kit: { lift: 30 * 1000 }, magazine: NONE, label: 'guess', weight: 30 * 30, onlyAtWar: true,
    source: 'guess: about 30 large civilian ro-ro ferries of the Bohai and Taiwan Strait lines, each carrying about 1,000 troops with their vehicles (open-source studies of PLA civil-military lift, as recalled), gathered at Fuzhou; crews of about 30 a ferry are civilians',
  }),
  ...([['5th Combined Arms Army home garrison', 'Ussuriysk', 131.95, 43.8], ['35th Combined Arms Army home garrison', 'Belogorsk', 128.47, 50.92],
    ['36th Combined Arms Army home garrison', 'Ulan-Ude', 107.6, 51.83], ['29th Combined Arms Army home garrison', 'Chita', 113.5, 52.03]] as const)
    .map(([name, base, lon, lat]) => draft('RUS', name, 'Eastern Military District', 'army', lon, lat, base, {
      kit: { armour: 324, artillery: 180 }, magazine: NONE, label: 'guess', weight: 12000, source: `guess: ${RUS_HOME}; based at ${base}`,
    })),
  {
    owner: 'RUS', name: 'Central Military District forces at home', parent: 'Central Military District', arm: 'army', region: homeOf('RUS'), crew: 0,
    kit: { armour: 324, artillery: 180 }, magazine: NONE, label: 'guess', weight: 12000, home: true,
    source: 'guess: the Central Military District\'s units left at home while its manoeuvre brigades fight in Ukraine (v1), its people and kit as one of the Eastern district\'s home garrisons; at home off the map',
  },
  draft('USA', 'Eighth Army and 2nd Infantry Division headquarters and support', 'US Indo-Pacific Command', 'army', 127.03, 36.96, 'Camp Humphreys', {
    kit: {}, magazine: NONE, label: 'guess', weight: 8000, source: `guess: ${USA_HQ}; based at Camp Humphreys`,
  }),
  draft('USA', 'III Marine Expeditionary Force and 3rd Marine Division headquarters', 'US Indo-Pacific Command', 'army', 127.86, 26.39, 'Camp Courtney', {
    kit: {}, magazine: NONE, label: 'guess', weight: 6000, source: `guess: ${USA_HQ}; based at Camp Courtney, Okinawa`,
  }),
  draft('USA', 'US Army Japan', 'US Indo-Pacific Command', 'army', 139.39, 35.5, 'Camp Zama', {
    kit: {}, magazine: NONE, label: 'guess', weight: 2000, source: `guess: ${USA_HQ}; based at Camp Zama`,
  }),
].filter(keep);
drafts.push(...GUESSES);

/** Coarse rows for map owners v1 has no orbat for: one per service, at the owner's land. */
function coarse(owner: Owner, total: { value: number; source: string }): Draft[] {
  const home = world.regions.find((r) => r.owner === owner.id && r.kind !== 'sea')!;
  const coastal = owner.id === 'MMR';
  const shares: [Arm, number, string][] = [['army', coastal ? 0.8 : 0.88, 'Army'], ['air', 0.12, 'Air Force'], ['fleet', coastal ? 0.08 : 0, 'Navy']];
  return shares.filter(([, share]) => share > 0).map(([arm, share, service]) => draft(owner.id, `${owner.name} ${service}`, `${owner.name} Armed Forces`, arm, home.lon, home.lat, owner.name, {
    kit: {}, magazine: NONE, label: 'guess', weight: share * total.value,
    source: `guess: ${Math.round(share * 100)}% of ${owner.name}'s ${total.value.toLocaleString('en')} active personnel (${total.source}), the split v1's generated forces use; kit unknown`,
  })).filter(keep);
}

function yardstick(owner: Owner, rows: Draft[]): Record<Arm, number> | undefined {
  const f = world.forces.filter((x) => x.owner === owner.id);
  if (f.length) return { army: f.reduce((a, x) => a + x.troops, 0), fleet: f.reduce((a, x) => a + x.ships, 0), air: f.reduce((a, x) => a + x.planes, 0) };
  const total = owner.facts.armedForces?.value ?? otherTotal(owner.id)?.value;
  if (!total) return undefined;
  const by = Object.fromEntries(ARMS.map((a) => [a, rows.filter((r) => r.arm === a).reduce((s, r) => s + r.weight!, 0)])) as Record<Arm, number>;
  const sum = by.army + by.fleet + by.air;
  return Object.fromEntries(ARMS.map((a) => [a, (total * by[a]) / sum])) as Record<Arm, number>;
}

/**
 * Gives rows without v1 personnel a weight from their kit's crew, at the ratio of personnel to crew that
 * the same owner and service's rows with personnel show; v1's crew-times-three alone undercounts them.
 */
function calibrate(group: Draft[]): number {
  const told = group.filter((d) => d.weight !== undefined && d.crew > 0);
  const crew = told.reduce((a, d) => a + d.crew, 0);
  const ratio = crew > 0 ? told.reduce((a, d) => a + d.weight!, 0) / crew : 1;
  for (const d of group) d.weight ??= d.crew * ratio;
  return ratio;
}

/** Shares `total` out by weight in whole people, largest remainders first, so the parts sum to it exactly. */
function apportion(weights: number[], total: number): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (w * total) / sum);
  const out = exact.map(Math.floor);
  let left = Math.round(total) - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) { if (left <= 0) break; out[i]++; left--; }
  return out;
}

const rows: OrbatRow[] = [];
const scaleBy: string[] = [];
for (const owner of world.owners) {
  if (!ownsLand(owner.id) && owner.id !== 'USA') continue;
  let mine = drafts.filter((d) => d.owner === owner.id);
  const total = owner.facts.armedForces ?? otherTotal(owner.id);
  if (!mine.some((d) => !d.onlyAtWar) && total) mine = coarse(owner, total);
  // The yardstick counts the forces in the box; those at home off the map take the same scale per service.
  // A coast guard is not its navy: its rows share their own sourced total by their kit's crew.
  const guards = mine.filter((d) => d.whiteHulls);
  const counted = mine.filter((d) => !d.onlyAtWar && !d.home && !d.whiteHulls);
  for (const arm of ARMS) {
    const ratio = calibrate(counted.filter((d) => d.arm === arm));
    for (const d of mine) if (d.home && d.arm === arm) d.weight ??= d.crew * ratio;
  }
  const target = yardstick(owner, counted);
  const people = new Map<Draft, number>();
  for (const arm of ARMS) {
    const group = counted.filter((d) => d.arm === arm), home = mine.filter((d) => d.home && d.arm === arm);
    if (!group.length) continue;
    // An air force's people (aircrew, ground crew, base staff) go with its airframes, not with the
    // aircrew-only personnel v1 derives, so air rows share their service's people by airframes.
    const airframes = group.map((d) => d.kit.aircraft ?? 0);
    const byAirframe = arm === 'air' && airframes.some((n) => n > 0);
    const weights = byAirframe ? airframes : group.map((d) => d.weight!);
    const shares = target ? apportion(weights, target[arm]) : weights.map(Math.round);
    group.forEach((d, i) => people.set(d, shares[i]));
    if (!target) continue;
    const scale = target[arm] / weights.reduce((a, b) => a + b, 0);
    for (const d of home) people.set(d, Math.round(scale * (byAirframe ? d.kit.aircraft ?? 0 : d.weight!)));
    scaleBy.push(`${owner.id} ${arm} ${scale.toFixed(2)}${byAirframe ? ' per airframe' : 'x'}`);
  }
  if (guards.length) apportion(guards.map((d) => d.crew), COAST_GUARD_PEOPLE[owner.id]).forEach((n, i) => people.set(guards[i], n));
  for (const d of mine) {
    const { weight, crew: _, ...row } = d;
    rows.push({ ...row, people: people.get(d) ?? Math.round(weight ?? 0) });
  }
}

const ordered = rows.map(({ owner, name, parent, arm, region, people, kit, magazine, label, source, onlyAtWar, whiteHulls }) => ({
  owner, name, parent, arm, region, people,
  kit: Object.fromEntries((['armour', 'artillery', 'airDefence', 'aircraft', 'warships', 'lift'] as const).filter((k) => kit[k]).map((k) => [k, kit[k]])),
  magazine,
  label, source, ...(onlyAtWar && { onlyAtWar }), ...(whiteHulls && { whiteHulls }),
}));

const labels = {
  rows: 'one row per named formation: v1 orbat entries (sourced, kit and lift as v1 lists them by its platform catalog), plus labelled guess rows for gaps; the US and Russian rows at home stand in their off-map home region (homes.py), chosen as AT_HOME lists (guess)',
  people: 'measured: each owner\'s people per service (army = troops, fleet = ships, air = planes in world.json forces) shared out to its rows, army and fleet by v1 personnel (rows v1 gives none get their kit\'s crew at the ratio the service\'s other rows show), air by airframes; owners without world.json forces share their active personnel fact the same way; rows flagged onlyAtWar are civilians outside the totals; coast guard rows (whiteHulls) share their nation\'s sourced coast guard total (COAST_GUARD_PEOPLE) by their kit\'s crew, outside the navy\'s',
  kit: 'armour = tanks, IFVs, APCs and armoured recon; artillery = guns and rocket launchers; airDefence = SAM and gun air-defence systems; aircraft = all airframes and helicopters; warships = carriers, surface combatants, amphibious ships and submarines; lift = capacity.troops of naval hulls',
  magazine: 'rounds in the loadouts of the formation\'s platforms plus v1 extra magazines: interceptors = SAM and ABM rounds, missiles = conventional ballistic, cruise and anti-ship rounds',
  whiteHulls: 'sourced: the coast guard hulls v1 lists for the row (cutters and patrol ships, after the DoD China Military Power Report 2024); only coast guard rows carry it',
  region: 'the region holding the base point (geometry.json); land for army and air, a port or the sea for fleets, otherwise the nearest such region as each row\'s source says',
};
// One row a line, so a rebuild's diff shows which formations changed.
const body = ordered.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
writeFileSync(resolve(OUT, 'orbat.json'), `{\n  "labels": ${JSON.stringify(labels, null, 2).replace(/\n/g, '\n  ')},\n  "rows": [\n${body}\n  ]\n}\n`);

const count: Record<string, number> = {};
for (const r of ordered) count[r.owner] = (count[r.owner] ?? 0) + 1;
console.log(`orbat.json: ${ordered.length} formations`, count);
console.log(`people scaled from v1 by ${scaleBy.join(', ')}`);
console.log(`dropped: ${dropped.join('; ') || 'none'}`);
const lift = (atWar: boolean) => ordered.filter((r) => r.owner === 'CHN' && !r.onlyAtWar === !atWar).reduce((a, r) => a + (r.kit.lift ?? 0), 0);
console.log(`China's lift berths: ${lift(false)} in naval hulls, ${lift(true)} more at war`);
