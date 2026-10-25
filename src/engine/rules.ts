// Every coefficient the engine uses that is not read from the snapshot. Each is labelled.
// National figures (growth, energy, food, forces) come from the snapshot's sourced facts;
// what is here is how the world behaves, mostly guesses awaiting calibration by the harness.

import type { Label } from './world';

export interface ParamDef {
  readonly value: number;
  readonly label: Label;
  readonly note: string;
}

const p = (value: number, label: Label, note: string): ParamDef => ({ value, label, note });

export const PARAM_DEFS = {
  // Convert
  moodWork: p(0.5, 'guess', 'how much output falls as mood falls: output scales by 1 - moodWork * (0.6 - mood) / 0.6'),
  famine: p(0.015, 'guess', 'share of people who die per day with no food at all; with famineCurve, fitted to the Dutch Hunger Winter (about half of need, 0.4% dead in six months) and the siege of Leningrad (about a fifth of need, near 0.15% a day at its worst)'),
  foodWaste: p(0.3, 'guess', 'share of a peacetime food supply lost or wasted between farm and mouth, which people stop wasting once food is dear: FAO puts food lost and wasted near a third'),
  famineCurve: p(9, 'guess', 'how steeply deaths rise as the food shortfall deepens: a rationed nation short of a third of its food loses almost no one'),

  // Change over time
  moodTauDays: p(30, 'guess', 'days for public mood to settle toward its target'),
  moodBase: p(0.6, 'guess', 'mood of a settled public with enough of everything'),
  electionSwing: p(0.1, 'guess', 'how far national mood must fall below its settled level for a government to lose an election; ordinary swings between parties are not modelled'),
  collapseMood: p(0.25, 'guess', 'national mood below which a public is turned against its government'),
  collapseDays: p(90, 'guess', 'days a public stays turned against its government before the government falls, to protest, resignation or coup'),
  graceDays: p(180, 'guess', 'days a new government is given before an unhappy public can bring it down too; Russia\'s provisional government lasted eight months in 1917'),
  honeymoon: p(0.1, 'guess', 'lift in mood a new government gets from a public glad of the change'),
  moodCapital: p(0.15, 'guess', 'mood a nation loses when its capital falls to an enemy'),
  postponeDays: p(365, 'guess', 'how long an election is put off while enemies hold part of the nation, as Ukraine did from 2024'),
  moodFood: p(0.6, 'guess', 'mood lost per unit of unmet food need'),
  moodEnergy: p(0.25, 'guess', 'mood lost per unit of unmet energy need: the least of the grid\'s capacity and the fuel people get'),
  moodPrices: p(0.15, 'guess', 'mood lost as what a household pays for food, fuel and gas doubles, and no more past that (hunger and power cuts carry the rest); the 2022 price surge cost governments across Asia and Europe several points of approval'),
  moodWork_: p(0.3, 'guess', 'mood lost per unit of lost output'),
  moodOccupied: p(0.25, 'guess', 'mood lost when the region is held by a foreign power'),
  moodWar: p(0.05, 'guess', 'mood lost while the nation is at war'),
  moodTax: p(0.25, 'guess', 'mood lost per unit of tax rate above the snapshot rate, relative to it: doubling taxes costs 0.25'),
  interestRate: p(0.04, 'guess', 'yearly interest on new government debt, near 2025 ten-year yields'),
  riskPremium: p(0.05, 'guess', 'extra yearly interest per year of output owed, as lenders grow wary'),
  debtTolerance: p(0.25, 'guess', 'years of output a nation can borrow before it prints money to pay'),
  moodDebt: p(0.5, 'guess', 'mood lost per year of output owed beyond what lenders take, as printed money raises prices'),
  readinessTauDays: p(20, 'guess', 'days for readiness to recover toward its supplied level'),

  // Flow
  marketShare: p(0.5, 'guess', 'share of the gap to an even spread of days of supply closed per day inside a supply network'),
  restockDays: p(60, 'guess', 'days a nation takes to rebuild its stocks of a good to target by trading'),
  worldAdjustDays: p(365, 'guess', 'days the rest of the world takes to grow or cut its supply to what the box now buys: new fields, mines and fabs take years, and oil supply barely answers price within a year'),
  worldRestockDays: p(30, 'guess', 'days the rest of the world takes to bring the world market\'s stocks back to normal, as far as its spare capacity allows'),
  worldSlack: p(0.1, 'guess', 'share of the box\'s normal trade in a good the rest of the world can add or hold back: OPEC spare capacity is 3 to 5% of world oil, and chip fabs run near full'),
  priceElasticity: p(1, 'guess', 'how steeply a price rises as stocks fall below normal: half the normal days of stock doubles it; oil doubled in 1973 and again in 1979 on supply cuts under a tenth'),
  priceCap: p(10, 'guess', 'most a price can rise above normal however scarce the good: past this, goods are rationed rather than priced'),
  priceFloor: p(0.5, 'guess', 'least a price can fall to however much is in store'),
  laneHeadroom: p(2.0, 'guess', 'how much more than its normal share a fully open sea lane can carry when others are cut; a contested lane carries less in proportion to how open it is'),
  navalFloor: p(1500, 'guess', 'naval personnel-equivalents of escort that a blockade must overcome even with no navy present'),

  // Contest
  frontDensity: p(1500, 'guess', 'personnel that can fight per km of front at once; Ukraine 2023 averaged about 500 a km on each side, WWII breakthrough sectors packed 5,000 to 10,000'),
  attrition: p(0.015, 'guess', 'share of hostile strength inflicted as losses per day (Lanchester, linear); engaged units lose a few percent a day'),
  defenderBonus: p(1.5, 'guess', 'strength multiplier for forces defending their own land'),
  urbanBonus: p(0.5, 'guess', 'extra defender strength per tenfold of population density above urbanDensity: a city of 8,000 a km2 doubles its defenders\' edge; Mariupol held 12 weeks, Bakhmut ten months, Mosul nine'),
  ruggedDefence: p(1, 'guess', 'extra defender strength in high mountains (rugged 1), scaling from none on a plain: the Gustav Line held the Allies for five months in 1944, and Korea\'s ridges froze the front from 1951'),
  urbanDensity: p(300, 'guess', 'people per km2 above which ground counts as built up'),
  pinShare: p(0.2, 'guess', 'a moving group stops to fight where it stands only while enemies there have at least this share of its own strength'),
  retreatLoss: p(0.1, 'guess', 'share of a beaten force lost as it falls back: the wounded, stragglers and abandoned kit (the first day of the Somme cost the British 57k of about 120k who attacked)'),
  pursuitMax: p(3, 'guess', 'most a pursuit can multiply retreatLoss: a beaten side loses retreatLoss times 1 plus the fresh enemy reserves beyond the front for each of its own men, up to this; withdrawing past a pursuing enemy costs up to a third (the US 2nd Infantry Division lost about a third of its men running the gauntlet south of Kunu-ri in November 1950, recalled), falling back from an enemy with nothing in hand costs a tenth'),
  breakReadiness: p(0.4, 'guess', 'readiness below which an outmatched side falls back, or surrenders if it cannot; with shock, a unit breaks after losing roughly a fifth of its strength'),
  shock: p(3, 'guess', 'readiness lost per share of a force lost in a day: losing 10% in a day costs 0.3'),
  captureRatio: p(0.08, 'guess', 'a region falls when its defenders drop below this share of the attackers'),
  shipWeight: p(1.0, 'guess', 'strength per ship crew member, relative to a soldier'),
  planeWeight: p(2.0, 'guess', 'strength per air force member, relative to a soldier'),
  liftPerShip: p(0.1, 'guess', 'troops one naval crew member can carry across a sea zone in one wave; China\'s amphibious fleet is usually put at one or two divisions, about 20 to 40 thousand troops, per wave'),

  // Supply
  foodPerMember: p(1, 'guess', 'person-days of food each soldier, sailor or airman eats a day, drawn where they are supplied'),
  fuelPerSoldier: p(0.25, 'guess', 'barrels of fuel a soldier burns a day in combat beyond what kit burns; US forces in Iraq used some 15 to 22 gallons (0.35 to 0.5 bbl) per soldier per day, aviation and vehicles included'),
  fuelPerSailor: p(1.5, 'guess', 'barrels a naval crew member burns a day at sea; a destroyer of about 300 crew burns some 60 t (about 450 bbl) of fuel a day under way'),
  fuelPerAirman: p(0.7, 'guess', 'barrels an air force member burns a day in combat, at about one sortie a day per 60 to 100 personnel and some 50 bbl of jet fuel a sortie'),
  idleFuel: p(0, 'guess', 'share of combat fuel a force burns beyond the snapshot where it is not fighting; peacetime training and garrison use is already in each nation\'s sourced energy use'),
  forage: p(0.25, 'guess', 'share of its needs a force cut off from friendly ground finds by living off the land and captured stocks'),
  forageFuel: p(0.05, 'guess', 'share of the fuel its heavy kit burns that a force cut off from friendly ground finds; depots are few and burnt before they fall, and German armour stalled in the Ardennes in 1944 short of the dumps it failed to take'),
  seaEndurance: p(0.8, 'guess', 'share of its needs a fleet out of reach of a friendly port still meets from its replenishment ships'),

  // Movement
  marchKmPerDay: p(25, 'guess', 'km a force advances per day through friendly or empty land'),
  roadPerDay: p(15000, 'guess', 'troops with their vehicles that one major road carries across a border in a day; a division takes about a day to pass a point'),
  railPerDay: p(20000, 'guess', 'troops one railway line carries in a day, at 20 to 30 military trains'),
  offRoadPerKm: p(50, 'guess', 'troops per km of border that cross country in a day where there are no roads'),
  portPerDay: p(20000, 'guess', 'troops a port embarks or lands in a day'),
  beachPerKm: p(500, 'guess', 'troops landed per km of coast per day over open beaches; D-Day put about 156k ashore on some 80 km, near 2k a km, against a defended coast with years of preparation'),
  sailKmPerDay: p(400, 'guess', 'km a naval group covers per day'),
  flyKmPerDay: p(1500, 'guess', 'km an air wing covers per day when it rebases'),
  airRangeKm: p(1200, 'guess', 'farthest a target can be from the air base for daily strikes'),
  strikePower: p(0.05, 'guess', 'strength destroyed per day per unit of striking air strength'),
  strikeCapacityUsd: p(5000, 'guess', 'US$ of daily output capacity destroyed per unit of strike damage where no forces stand'),
  uprising: p(0.0004, 'guess', 'share of unhappy people under enemy rule who take up arms each day, scaled by how unhappy they are'),
  uprisingCap: p(0.01, 'guess', 'most fighters an occupied region can field, as a share of its people'),
  flight: p(0.01, 'guess', 'share of people who flee a region each day while it is fought over or starving'),
  stayShare: p(0.4, 'guess', 'share of a region\'s people who stay whatever happens; front-line towns in Ukraine kept roughly a quarter to a half'),
  troopCostUsd: p(60_000, 'guess', 'US$ to raise, train and equip one more soldier'),
  shipCostUsd: p(300_000, 'guess', 'US$ per extra sailor, counting the ship that sailor serves on'),
  planeCostUsd: p(400_000, 'guess', 'US$ per extra airman, counting the aircraft that airman serves'),
  callUpDays: p(60, 'guess', 'days to call up all the reservists a nation can arm, when the budget allows'),
  reservistCostUsd: p(20_000, 'guess', 'US$ to call up, equip and move one reservist'),
  reserveReadiness: p(0.5, 'guess', 'readiness of called-up reservists, who trained once and then train up like any other'),
  recruitReadiness: p(0.3, 'guess', 'readiness of newly raised forces, which then trains up like any other'),
  mobilisePerDay: p(0.001, 'guess', 'most a nation can add to its forces per day, as a share of its peacetime strength, however much it spends: training camps and factories set the pace, about a third more in a year'),
  reserveKit: p(0.25, 'guess', 'share of the reserve on paper a nation can arm and field; reportedly Taiwan plans a first wave of about 260k of its 1.66M'),
  rebuildPerDay: p(0.004, 'guess', 'share of lost output capacity rebuilt each day where the nation still rules'),
  rebuildMinGap: p(0.01, 'guess', 'share of trend capacity lost before rebuilding starts'),
  fleeFoodMet: p(0.8, 'guess', 'share of food need met below which people start to flee'),
  rebuildCostYears: p(3, 'guess', 'years of output a rebuilt capacity costs, near the capital-output ratios of about 3 in national accounts; the treasury pays its revenue share of it'),
  strikeOnForces: p(0.5, 'guess', 'share of a strike on enemy land that falls on the forces there rather than on the place itself'),
  strikeKill: p(0.01, 'guess', 'share of a place\'s people killed for each whole of its normal capacity strikes wreck; below the firebombing of Tokyo in March 1945 (about 1.4% killed for 40% burnt), since modern strikes are aimed and cities warned'),
  strikeFloor: p(0.3, 'guess', 'share of a region\'s normal output capacity too dispersed for air strikes to reach'),
  airDefence: p(0.03, 'guess', 'share of the smaller air force lost per day where one strikes and the other defends'),

  // Infrastructure (sites.ts)
  powerDependence: p(0.8, 'guess', 'share of output lost for each share of its supply network\'s generating capacity lost, to damage or to want of fuel; standby generators and rationing to essential users carry the rest'),
  sortieBase: p(1, 'guess', 'share of an air wing\'s sorties that need its region\'s air bases: a wing whose bases are wrecked does not fly from that region'),
  planesOnGround: p(0.15, 'guess', 'share of the planes at an air base destroyed on the ground for each whole of the base wrecked; Israel caught most of Egypt\'s air force on the ground in 1967, hardened shelters now protect most'),
  navalBaseNeed: p(0.5, 'guess', 'share of its readiness a navy loses when all its naval bases are wrecked: docks, fuel, munitions and crew rest are there'),
  siteHardness: p(1000, 'guess', 'strike damage that wrecks a whole site: every Chinese air wing in range wrecks Taiwan\'s largest power plant in about three days through Taiwan\'s air defence, one large wing in about six weeks'),
  repairPerDay: p(0.006, 'guess', 'share of a wrecked site restored per day while its nation holds it; about five months from wrecked to whole, as Ukraine\'s grid repairs took'),

  // Munitions
  missilesPerSortie: p(0.002, 'guess', 'missiles fired a day per unit of striking air strength (air force members times quality and readiness); every Chinese wing in range of Taiwan striking fires a few hundred a day, near the opening salvos war games assume'),
  missileShare: p(0.6, 'guess', 'share of a strike\'s damage that stand-off missiles do; without them aircraft must fly into air defence with bombs, and Russia\'s strikes on Ukraine fell off whenever its missile stocks ran low'),
  interceptPerSortie: p(0.002, 'guess', 'interceptors fired a day per unit of incoming strike strength met by surface-to-air defence: about two per incoming missile, the usual doctrine'),
  shellsPerGun: p(10, 'guess', 'shells an artillery system fires per day of battle; Russia fired up to 20k shells a day in 2022 from a few thousand guns, Ukraine a third of that'),
  dryFire: p(0.25, 'guess', 'share of its fighting weight artillery keeps with no shells: mortars, direct fire and a trickle from the front-line dumps'),
  seaMissilesPerSailor: p(0.0002, 'guess', 'anti-ship missiles a fleet fires per crew member per day of battle at sea: a fleet of 20k sailors fires a few a day'),
  seaMissileShare: p(0.5, 'guess', 'share of a fleet\'s fighting strength that rests on its missiles; guns and torpedoes carry the rest'),
  munitionSurge: p(3, 'guess', 'most a nation\'s arms works can make of each munition in war, as a multiple of peacetime output; US 155 mm output roughly tripled in two years after 2022'),
} satisfies Record<string, ParamDef>;

export type ParamName = keyof typeof PARAM_DEFS;
export type Params = Record<ParamName, number>;

/** A fresh, independent set of the default values. Each simulation owns its own. */
export function defaultParams(): Params {
  const out = {} as Params;
  for (const k of Object.keys(PARAM_DEFS) as ParamName[]) out[k] = PARAM_DEFS[k].value;
  return out;
}
