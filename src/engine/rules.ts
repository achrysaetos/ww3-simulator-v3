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
  famine: p(0.015, 'guess', 'share of people who die per day with no food at all; with famineCurve, fitted to the Dutch Hunger Winter (about half of need, 0.4% dead in six months) and the siege of Leningrad (about a fifth of need, near 0.15% a day at its worst)'),
  foodWaste: p(0.3, 'guess', 'share of a peacetime food supply lost or wasted between farm and mouth, which people stop wasting once food is dear: FAO puts food lost and wasted near a third'),
  farmHands: p(0.25, 'guess', 'share of a region\'s usual workers its farms need to keep full output: farming employs under a twentieth of workers in Taiwan, Japan and Korea, and the people idled by war take up the work, so farms run short of hands only once most people have gone'),
  sowGain: p(0.6, 'guess', 'most a nation\'s farms can add to their usual calories by turning spare land over to staple crops: Taiwan has about 200,000 ha fallow, half of it fit for two crops a year (Council of Agriculture, about 2015), and grew sweet potatoes on 230,000 ha in 1955 (JCRR 1956); 100,000 ha of sweet potatoes cropped twice at about 22 t/ha and 860 kcal/kg adds near half of its home calories, fallow single crops and second rice crops the rest'),
  sowDays: p(150, 'guess', 'days to turn spare land over to staple crops and bring in the first harvest: sweet potatoes take four to five months, rice about four'),
  famineCurve: p(9, 'guess', 'how steeply deaths rise as the food shortfall deepens: a rationed nation short of a third of its food loses almost no one'),

  // Change over time
  // Beliefs (beliefs.ts, laws/change, laws/politics): each a share of people, relaxing toward a target
  beliefTauDays: p(30, 'guess', 'days for a belief to settle toward its target where news flows freely; it takes this divided by press freedom (0 to 1), so about 40 days in Taiwan, 50 in Japan and Korea, 130 in China and 145 in North Korea'),
  wander: p(0.04, 'guess', 'most a nation\'s backing for its government, for a war, or its favour toward another nation drifts from where its life puts it, for reasons the engine does not model (scandals, news abroad, a leader\'s health); each seed draws its own drift'),
  wanderDays: p(90, 'guess', 'days between fresh draws of that drift, eased from one to the next: about a news season'),
  protestLine: p(0.25, 'guess', 'share backing the government below which protests and strikes spread; Korea\'s 2016 candlelight protests swelled as Park Geun-hye\'s approval fell from about 25% to 4% (Gallup Korea)'),
  protestWork: p(0.3, 'guess', 'share of output lost to strikes and protest where no one backs the government, scaling from none at protestLine; France lost about a month\'s output to the general strike of May 1968'),
  electionSwing: p(0.1, 'guess', 'how far backing must fall below where polls put it at the start for a government to lose an election; ordinary swings between parties are not modelled'),
  collapseLine: p(0.15, 'guess', 'share backing the government below which the public has turned against it: Park Geun-hye was impeached after weeks near 5% (2016), Yoon Suk Yeol at about 11% (2024)'),
  collapseDays: p(90, 'guess', 'days a public (or, without elections, the generals) stays turned against a government before it falls, to resignation, impeachment, revolt or coup'),
  coupWar: p(0.3, 'guess', 'where no elections are held, share backing the war below which the generals and party elite turn on the leader; Argentina\'s junta replaced Galtieri within days of losing the Falklands (1982), Greece\'s junta fell over Cyprus (1974)'),
  graceDays: p(180, 'guess', 'days a new government is given before an unhappy public can bring it down too; Russia\'s provisional government lasted eight months in 1917'),
  honeymoon: p(0.1, 'guess', 'share of people who come to back a new government, glad of the change'),
  postponeDays: p(365, 'guess', 'how long an election is put off while enemies hold part of the nation, as Ukraine did from 2024'),
  blameAttacked: p(0.25, 'guess', 'share of hardship at home people blame on their own government while it defends against a war it did not start; the rest they lay at the attacker\'s door. Britain under the Blitz and rationing kept Churchill above 78% approval (Gallup 1940-41), Ukraine under grid strikes in the winter of 2022-23 kept trust in Zelensky above 80% (KIIS), Leningrad and Sarajevo held through years of siege, while Sri Lanka\'s government, with no enemy to blame, fell four months after fuel and power ran short in 2022'),
  costHunger: p(0.6, 'guess', 'share backing the government lost per unit of unmet food need'),
  costEnergy: p(0.25, 'guess', 'share backing the government lost per unit of unmet energy need: the least of the grid\'s capacity and the fuel people get'),
  costPrices: p(0.15, 'guess', 'share backing the government lost as what a household pays for food, fuel and gas doubles, and no more past that (hunger and power cuts carry the rest); the 2022 price surge cost governments across Asia and Europe several points of approval'),
  reliefFull: p(0.03, 'guess', 'relief, as a share of output a year, that covers all of what dear living and lost work cost households: pandemic support ran at 2 to 10% of GDP in 2020 (IMF Fiscal Monitor)'),
  reliefGain: p(0.05, 'guess', 'share backing the government gained at full relief, on top of the hardship it takes away; handouts buy some gratitude, not much'),
  crackdownCost: p(0.1, 'guess', 'share backing the government lost while it breaks up protests by force: people stay home, but the anger stays'),
  costWork: p(0.3, 'guess', 'share backing the government lost per unit of lost output'),
  costTax: p(0.25, 'guess', 'share backing the government lost per unit of tax rate above the snapshot rate, relative to it: doubling taxes costs 0.25'),
  costDebt: p(0.5, 'guess', 'share backing the government lost per year of output owed beyond what lenders take, as printed money raises prices'),
  costCapital: p(0.15, 'guess', 'share backing the government lost while an enemy holds the capital'),
  warDrag: p(0.5, 'guess', 'share backing the government lost per point that backing for the war is below where it started: Truman\'s approval sank with support for the Korean War (Mueller 1970)'),
  rally: p(0.15, 'guess', 'lift in backing for the war when a nation goes to war, fading over rallyDays; Bush\'s approval rose 35 points after 9/11, Thatcher\'s about 20 in the Falklands, most rallies far less (Baker and Oneal 2001)'),
  rallyBacking: p(0.1, 'guess', 'lift in backing for the government when a nation goes to war, fading over rallyDays'),
  rallyDays: p(180, 'guess', 'days for a rally to fade to about a third (it decays exponentially); Bush\'s post-9/11 lift had fallen by about half a year later'),
  mueller: p(0.15, 'sourced', 'share backing a war lost for each tenfold rise in casualties (Mueller 1973, Korea and Vietnam); support falls with the log of casualties, not their number'),
  muellerStart: p(10, 'guess', 'casualties per million people at which the log-casualty fall in war support starts; US Korea and Vietnam casualties reached about 1,000 per million'),
  defenceStake: p(0.5, 'guess', 'how much of Mueller\'s casualty aversion a nation defending its own land feels: Ukrainians opposed to ceding land fell from 82% (May 2022) to about 57% (end 2024, KIIS) through casualties near 10,000 per million, about half of what Mueller\'s slope predicts'),
  hungerWar: p(0.3, 'guess', 'share backing the war lost per unit of unmet food need'),
  costLand: p(0.4, 'guess', 'share backing the war lost per share of the nation\'s people under enemy rule'),
  winWar: p(0.1, 'guess', 'share backing the war gained per enemy person held, relative to the nation\'s own people (up to all of them)'),
  anger: p(0.1, 'guess', 'share backing the war gained per share of a region\'s capacity wrecked: bombing cities hardens resolve more often than it breaks it (London 1940, Pape 1996)'),
  dread: p(0.1, 'guess', 'share backing the war lost while a nuclear power threatens the nation or one it backs; no poll found measures it (Allison, Herzog and Ko 2022 survey nuclear crises in Japan, South Korea and the US but report no such shift), so the number is a guess'),
  desertLine: p(0.3, 'guess', 'share backing the war below which soldiers start to desert'),
  desertPerDay: p(0.002, 'guess', 'share of a nation\'s troops who desert per day where no one backs the war, scaling from none at desertLine; Russia\'s army lost about two million to desertion in 1917'),
  draftLine: p(0.4, 'guess', 'share backing the war below which call-ups and recruiting slow in proportion: fewer report, more dodge'),
  interestRate: p(0.04, 'guess', 'yearly interest on new government debt, near 2025 ten-year yields'),
  riskPremium: p(0.05, 'guess', 'extra yearly interest per year of output owed, as lenders grow wary'),
  debtTolerance: p(0.25, 'guess', 'years of output a nation can borrow before it prints money to pay'),
  readinessTauDays: p(20, 'guess', 'days for readiness to recover toward its supplied level'),
  restTauDays: p(5, 'guess', 'days for readiness to recover toward its supplied level while a formation rests out of the line: sleep, repairs, replacements trained in, a quarter of the time it takes in the line'),

  // Flow
  marketShare: p(0.5, 'guess', 'share of the gap to an even spread of days of supply closed per day inside a supply network'),
  restockDays: p(60, 'guess', 'days a nation takes to rebuild its stocks of a good to target by trading'),
  worldAdjustDays: p(365, 'guess', 'days the rest of the world takes to grow or cut its supply to what the box now buys: new fields, mines and fabs take years, and oil supply barely answers price within a year'),
  worldRestockDays: p(30, 'guess', 'days the rest of the world takes to bring the world market\'s stocks back to normal, as far as its spare capacity allows'),
  priceElasticity: p(1, 'guess', 'how steeply a price rises as stocks fall below normal: half the normal days of stock doubles it; oil doubled in 1973 and again in 1979 on supply cuts under a tenth'),
  priceCap: p(10, 'guess', 'most a price can rise above normal however scarce the good: past this, goods are rationed rather than priced'),
  priceFloor: p(0.5, 'guess', 'least a price can fall to however much is in store'),
  laneHeadroom: p(2.0, 'guess', 'how much more than its normal share a fully open sea lane can carry when others are cut; a contested lane carries less in proportion to how open it is'),
  navalFloor: p(1500, 'guess', 'naval personnel-equivalents of escort that a blockade must overcome even with no navy present'),
  inspectFloor: p(160, 'guess', 'naval personnel-equivalents a quarantine needs in a zone to inspect half the energy shipping through it: about five coast guard cutters (32 people a hull, orbat) boarding the 3 to 4 tankers and bulk carriers a day bound for Taiwan (about 280 LNG cargoes, 180 crude cargoes and 600 coal cargoes a year, from goods.json volumes at 70k t, 2m bbl and 100k t a cargo); merchant ships comply when hailed, so it is far under a blockade\'s floor'),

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
  veteranBonus: p(0.25, 'guess', 'most extra strength a force gains from having fought: green divisions in Normandy in 1944 lost far more men for the same ground than veteran ones, and armies reckoned a blooded unit worth markedly more'),
  veteranDays: p(30, 'guess', 'days of battle lived through that give a force its full veteran bonus, gained evenly until then'),
  captureRatio: p(0.08, 'guess', 'defenders below this share of the attackers no longer hold the line: the attacker walks across the district as if it were empty'),
  holdFloor: p(300, 'guess', 'least fighting strength that holds a district at all: below about a battalion, an attacker walks across it as if it were empty'),
  screenFloor: p(500, 'guess', 'fewest troops a formation leaves to screen held ground next to the enemy when it moves off: about a battalion\'s worth of outposts'),
  screenPerKm: p(20, 'guess', 'troops a screen puts on each km of a district\'s depth: a thin line of outposts, under a seventieth of frontDensity'),
  screenShare: p(0.1, 'guess', 'most of a moving formation it leaves behind as a screen'),
  garrisonPer: p(0.02, 'sourced', 'occupying troops needed for each person who would resist: the 20 per 1,000 inhabitants that held down the hardest occupations (Quinlivan, Force Requirements in Stability Operations, Parameters 1995, recalled), counted over those who resist'),
  resistLoss: p(0.005, 'guess', 'share of an occupying garrison lost each day to raids, sabotage and ambush when it has none of the troops it needs, in proportion to its shortfall'),
  hostileGround: p(2, 'guess', 'how much slower than a march an advance across enemy ground with nobody holding it goes: reconnaissance, obstacles and demolitions (v1 HOSTILE_GROUND_COST, judgment)'),
  coveredKmPerDay: p(3, 'sourced', 'km a day an attacker pushes into a held district at even odds, and loses a day once it leaves: Russia on the Pokrovsk, Kurakhove and Velyka Novosilka axes in autumn 2024 took 1 to 4 km a day (ISW, DeepState, via v1 COVERED_KM_PER_DAY)'),
  breakthroughKmPerDay: p(25, 'sourced', 'km a day an attacker pushes at assault odds or better: Kharkiv in September 2022 about 50 km in 5 days, Kursk in August 2024 25 to 30 km in the first days (via v1 BREAKTHROUGH_KM_PER_DAY)'),
  assaultRatio: p(3, 'sourced', 'odds at which a push reaches breakthrough pace: the 3:1 rule of thumb for an attack on a held line'),
  shipWeight: p(1.0, 'guess', 'strength per ship crew member, relative to a soldier'),
  planeWeight: p(392, 'guess', 'strength per combat aircraft, relative to a soldier: the 2 per air force member it replaces times China\'s 196 members per aircraft (measured from orbat.json), so China\'s air weight is unchanged and planes with leaner ground crews count the same'),
  crewPerAircraft: p(1.5, 'guess', 'aircrew lost with each aircraft shot down: one- and two-seat types in the mix; the ground crew lives'),
  turnDays: p(0.5, 'guess', 'days a landing ship spends loading at the port and unloading at the beach on each trip, besides sailing there and back'),
  maxTrips: p(2, 'guess', 'most round trips a landing ship makes in a day however short the crossing: loading, unloading and the tides set a floor on each'),
  seaDetour: p(1.2, 'guess', 'km a landing fleet sails per km between the port and the beach in a straight line: swept channels and forming up; sea-zone centres would overstate a strait'),
  minWave: p(1000, 'guess', 'the fewest troops sent across as a wave of their own when a crossing cannot take the whole formation today: about a battalion, a unit that can fight on the far side; a crossing whose whole day passes fewer sends what it passes'),
  shortCrossingKm: p(100, 'guess', 'km between port and beach under which a crossing runs inshore and ignores the season\'s open-sea weather: Kinmen and Wuqiu lie 2 to 15 km off the mainland coast, the Taiwan Strait is 130 to 180 km wide'),

  // Supply
  foodPerMember: p(1, 'guess', 'person-days of food each soldier, sailor or airman eats a day, drawn where they are supplied'),
  fuelPerSoldier: p(0.25, 'guess', 'barrels of fuel a soldier burns a day in combat beyond what kit burns; US forces in Iraq used some 15 to 22 gallons (0.35 to 0.5 bbl) per soldier per day, aviation and vehicles included'),
  fuelPerSailor: p(1.5, 'guess', 'barrels a naval crew member burns a day at sea; a destroyer of about 300 crew burns some 60 t (about 450 bbl) of fuel a day under way'),
  fuelPerAirman: p(0.7, 'guess', 'barrels an air force member burns a day in combat, at about one sortie a day per 60 to 100 personnel and some 50 bbl of jet fuel a sortie'),
  idleFuel: p(0, 'guess', 'share of combat fuel a force burns beyond the snapshot where it is not fighting; peacetime training and garrison use is already in each nation\'s sourced energy use'),
  forage: p(0.25, 'guess', 'share of its needs a force cut off from friendly ground finds by living off the land and captured stocks'),
  forageFuel: p(0.05, 'guess', 'share of the fuel its heavy kit burns that a force cut off from friendly ground finds; depots are few and burnt before they fall, and German armour stalled in the Ardennes in 1944 short of the dumps it failed to take'),
  seaEndurance: p(0.8, 'guess', 'share of its needs a fleet out of reach of a friendly port still meets from its replenishment ships'),
  storeDays: p(10, 'guess', 'days of its food, and of its fuel at a fighting pace, a formation carries in its own stores; between the three days of supply a US brigade carries on its own trucks and the fifteen a Marine expeditionary unit lands with (both recalled)'),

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
  strikePower: p(9.8, 'guess', 'damage to places and sites per strike sortie that gets through (aircraft times quality and readiness), which siteHardness and strikeCapacityUsd turn into wrecked sites and capacity; forces take sortieCasualties instead. The 0.05 per air force member it replaces times China\'s 196 members per aircraft'),
  sortieCasualties: p(0.4, 'sourced', 'people lost by enemy forces for each strike sortie that gets through to them: about 9,000 Iraqi field troops killed in the 1991 air war (Conetta, The Wages of War, Project on Defense Alternatives 2003, after the Aspin/Dickinson report) under at least 23,430 coalition strikes on Iraqi surface forces (Gulf War Air Power Survey 1993) is 0.38 a strike; killed only, against dug-in and dispersed troops'),
  sortieAtSea: p(9.8, 'guess', 'crew lost by forces at sea for each strike sortie that gets through to them, with their ships, berths and rounds in the same share, and the troops aboard in proportion to the crews (contest.ts aboard): a hit sinks a hull whole with all it carries. Argentina\'s aircraft sank six British ships in 1982, about 1,300 crews\' worth, for about 300 sorties that reached the fleet (recalled), about 4 a sortie with bombs that often failed to go off; anti-ship missiles hit harder. The strike rate before sortieCasualties split from it, kept'),
  strikeCapacityUsd: p(5000, 'guess', 'US$ of daily output capacity destroyed per unit of strike damage where no forces stand'),
  flight: p(0.01, 'guess', 'share of people who flee a region each day while it is fought over or starving'),
  evacShare: p(0.05, 'guess', 'share of the people still in a district who leave it each day while its holder evacuates it: buses, trains and cars on its roads, about half gone in two weeks; Kherson\'s and Mariupol\'s ordered evacuations of 2022 moved most of those who would go within weeks (recalled)'),
  evacStay: p(0.15, 'guess', 'share of a district\'s people at the start who stay however long it is evacuated: the old, the sick and those who will not leave home; about a fifth of Mariupol\'s people were still there when it fell (recalled)'),
  civiliansPerLoss: p(1, 'guess', 'civilians killed or wounded in a land battle per soldier its sides lose there, where people crowd as close as a city\'s streets (denseKm2): in Mariupol in 2022 about as many civilians died as soldiers (recalled), and fewer where they are spread over farmland'),
  denseKm2: p(2500, 'guess', 'people per km2 at which a district is fought street by street, so its civilians die at civiliansPerLoss; Mariupol held about 430,000 on 166 km2 (recalled). Thinner districts lose civilians in proportion'),
  stayShare: p(0.4, 'guess', 'share of a region\'s people who stay whatever happens; front-line towns in Ukraine kept roughly a quarter to a half'),
  troopCostUsd: p(60_000, 'guess', 'US$ to raise, train and equip one more soldier'),
  shipCostUsd: p(300_000, 'guess', 'US$ per extra sailor, counting the ship that sailor serves on'),
  planeCostUsd: p(400_000, 'guess', 'US$ per extra airman, counting the aircraft that airman serves'),
  callUpDays: p(60, 'guess', 'days to call up all the reservists a nation can arm, when the budget allows'),
  reservistCostUsd: p(20_000, 'guess', 'US$ to call up, equip and move one reservist'),
  raiseDays: p(30, 'guess', 'days for a battalion raised by order from a town\'s reservists to form: they report, draw kit and train together'),
  reserveReadiness: p(0.5, 'guess', 'readiness of called-up reservists, who trained once and then train up like any other'),
  recruitReadiness: p(0.3, 'guess', 'readiness of newly raised forces, which then trains up like any other'),
  mobilisePerDay: p(0.001, 'guess', 'most a nation can add to its forces per day, as a share of its peacetime strength, however much it spends: training camps and factories set the pace, about a third more in a year'),
  reserveKit: p(0.25, 'guess', 'share of the reserve on paper a nation can arm and field; reportedly Taiwan plans a first wave of about 260k of its 1.66M'),
  rebuildPerDay: p(0.004, 'guess', 'share of lost output capacity rebuilt each day where the nation still rules'),
  rebuildMinGap: p(0.01, 'guess', 'share of trend capacity lost before rebuilding starts'),
  fleeFoodGap: p(0.1, 'guess', 'share of food need by which a neighbouring region must be better fed for the hungry to move there; people fled famine toward food, and a state ration that is the same everywhere gives them no reason to go'),
  fleeFoodMet: p(0.8, 'guess', 'share of food need met below which people start to flee'),
  rebuildCostYears: p(3, 'guess', 'years of output a rebuilt capacity costs, near the capital-output ratios of about 3 in national accounts; the treasury pays its revenue share of it'),
  strikeOnForces: p(0.5, 'guess', 'share of a strike on enemy land that falls on the forces there rather than on the place itself'),
  strikeKill: p(0.01, 'guess', 'share of a place\'s people killed for each whole of its normal capacity strikes wreck; below the firebombing of Tokyo in March 1945 (about 1.4% killed for 40% burnt), since modern strikes are aimed and cities warned'),
  strikeFloor: p(0.3, 'guess', 'share of a region\'s normal output capacity too dispersed for air strikes to reach'),
  airLoss: p(0.03, 'guess', 'share of its aircraft over a region each side loses a day in an even air fight; the smaller side of two loses more, as Lanchester\'s square law has it'),
  lookLoss: p(0.3, 'guess', 'share of the aircraft flying a look that launchers far heavier than them bring down: a pair flying low and slow over a defended place to count what stands there, with no escort or jamming; the U-2s lost over the Soviet Union in 1960 and Cuba in 1962 (recalled)'),
  samLoss: p(0.04, 'guess', 'share of the enemy aircraft over a region that launchers as heavy as they are shoot down a day; launchers far heavier take up to this share'),
  stationFalloff: p(0.5, 'guess', 'share of its time over the target a raid loses flying from the far edge of air range: forward bases matter'),
  skyHold: p(2 / 3, 'guess', 'share of a sky\'s aircraft and launchers at which a side holds it: 2 to 1, the odds the will reads for a counter-attack'),

  // Infrastructure (sites.ts)
  powerDependence: p(0.9, 'guess', 'share of output a grid with none of its capacity costs (less for a partial shortfall, goods.ts shortageLoss), what standby generators do not make up; fabs and hospitals carry generators for safe shutdown and essentials, not for production'),
  sortieBase: p(1, 'guess', 'share of an air wing\'s sorties that need its region\'s air bases: a wing whose bases are wrecked does not fly from that region'),
  planesOnGround: p(0.15, 'guess', 'share of the planes at an air base destroyed on the ground for each whole of the base wrecked; Israel caught most of Egypt\'s air force on the ground in 1967, hardened shelters now protect most'),
  meetKm: p(300, 'guess', 'km from a sea zone within which a nation\'s defending air wings meet foreign forces in its waters: all of Taiwan\'s waters lie within reach of its bases'),
  meetWear: p(0.15, 'guess', 'share of the readiness a force settles toward that it loses while meeting at least its own weight of intruders: crews and airframes on alert fly harder'),
  meetUsd: p(300_000, 'guess', 'US$ a day a nation pays per 1,000 intruding weight it meets: a coast guard hull-day about US$10k, an aircraft-day about US$30k, well under the US$0.3m a scramble Taiwan paid in 2020 (sourced: defence minister Yen De-fa, Oct 2020, NT$25.5bn for 2,972 scrambles), since 2024 brought 3,070 aircraft without such a bill (sourced: Taiwan NSB 2024 total)'),
  navalBaseNeed: p(0.5, 'guess', 'share of its readiness a navy loses when all its naval bases are wrecked: docks, fuel, munitions and crew rest are there'),
  siteHardness: p(1000, 'guess', 'strike damage that wrecks a whole site: every Chinese air wing in range wrecks Taiwan\'s largest power plant in about three days through Taiwan\'s air defence, one large wing in about six weeks'),
  repairPerDay: p(0.006, 'guess', 'share of a wrecked site restored per day while its nation holds it; about five months from wrecked to whole, as Ukraine\'s grid repairs took'),

  // Munitions
  missilesPerSortie: p(0.39, 'guess', 'missiles a wing fires a day from its own magazine per striking aircraft (aircraft times quality and readiness), 0.002 per air force member times 196; every Chinese wing in range of Taiwan striking fires a few hundred a day, near the opening salvos war games assume'),
  salvoShare: p(0.2, 'guess', 'share of its full magazine a rocket force fires a day on a salvo of its own: a PLA Rocket Force brigade of about 36 launchers, each firing about one round a day, holds about 190 missiles in the orbat'),
  missileShare: p(0.6, 'guess', 'share of a strike\'s damage that stand-off missiles do; without them aircraft must fly into air defence with bombs, and Russia\'s strikes on Ukraine fell off whenever its missile stocks ran low'),
  interceptorsPerSortie: p(0.39, 'guess', 'interceptors air defence fires a day from its formations\' magazines per striking aircraft met by surface-to-air defence (0.002 per air force member times 196): about two per incoming missile, the usual doctrine'),
  missilesPerSailor: p(0.0002, 'guess', 'anti-ship missiles a fleet fires a day from its own magazines per crew member per day of battle at sea: a fleet of 20k sailors fires a few a day'),
  seaMissileShare: p(0.5, 'guess', 'share of a fleet\'s fighting strength that rests on its missiles; guns and torpedoes carry the rest'),
  munitionSurge: p(3, 'guess', 'most a nation\'s arms works can make of munitions in war, as a multiple of peacetime output; US 155 mm output roughly tripled in two years after 2022'),
} satisfies Record<string, ParamDef>;

export type ParamName = keyof typeof PARAM_DEFS;
export type Params = Record<ParamName, number>;

/** A fresh, independent set of the default values. Each simulation owns its own. */
export function defaultParams(): Params {
  const out = {} as Params;
  for (const k of Object.keys(PARAM_DEFS) as ParamName[]) out[k] = PARAM_DEFS[k].value;
  return out;
}
