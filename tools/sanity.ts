// The "nothing absurd" gate: a handful of games, each read for outcomes a player would notice, with
// bands wide enough (about 3x around a real anchor or a plain-sense expectation) that only a broken
// law fails them. It does not match forecasts. Exits non-zero when any check fails.
//
//   npx tsx tools/sanity.ts

import { createSim, type Sim } from '../src/engine/sim';
import type { DayReport } from '../src/engine/report';
import type { Act } from '../src/engine/orders';
import { declareWar } from '../src/engine/orders';
import { whyOutput } from '../src/engine/why';
import type { Params } from '../src/engine/rules';
import { kmToPoint } from '../src/engine/sites';
import { distanceKm } from '../src/engine/laws/shared';
import {
  COMMIT, EQUIP, FORCE, FORCE_KINDS, FORM, GOOD, MAX_FORMATIONS, GOODS, KIND, SETTING, SETTINGS, STANCE, cell, formCell, goodKind, type EquipKind, type FormKind,
} from '../src/engine/world';
import {  } from '../src/engine/kit';
import { national } from '../src/engine/beliefs';
import { LOOK, believed, lastLook, sight } from '../src/engine/knowledge';
import { bans } from '../src/engine/statecraft';
import { WHY } from '../src/engine/will/will';
import { raw, sites } from './data';
import { clearForces, forces, setForce, setKit, setReadiness } from './setup';
import { TALLY, type TallyKind } from '../src/engine/formations';
import { SCENARIOS as SHOCKS } from './scenario';

interface Check { readonly claim: string; readonly pass: boolean; readonly got: string }
const check = (claim: string, pass: boolean, got: string | number): Check => ({ claim, pass, got: String(got) });
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const day = (d: number) => (d < 0 ? 'never' : `day ${d}`);
const once = <T>(f: () => T): (() => T) => { let v: T | undefined; return () => (v ??= f()); };

class Game {
  readonly sim: Sim;
  rep!: DayReport;
  constructor(player: string | null, habits = true, params: Partial<Params> = {}) {
    this.sim = createSim(raw, sites, { habits, params });
    if (player) this.sim.player = this.o(player);
  }
  get g() { return this.sim.world.geo; }
  get s() { return this.sim.world.state; }
  get me() { return this.sim.player; }
  get day() { return this.s.day; }
  o(iso: string) { return this.g.owners.findIndex((x) => x.iso === iso); }
  r(name: string) { return this.g.regions.find((x) => x.name === name)!.id; }
  order(act: Act, owner = this.me) { return this.sim.order({ owner, origin: 'will', act }); }
  step(days: number, each?: () => void) {
    for (let d = 0; d < days; d++) {
      this.rep = this.sim.advance(1)[0];
      each?.();
    }
  }
  force(r: number, o: number, f: TallyKind) { return forces(this.sim, r, o, f); }
  forces(o: number) {
    let t = 0;
    for (const r of this.g.regions) for (let f = 0; f < FORCE_KINDS; f++) t += this.force(r.id, o, f as TallyKind);
    return t;
  }
  /** Output today of the regions in the nation's home land. */
  output(o: number) {
    let x = 0;
    for (const r of this.g.regions) if (this.g.homeOwner[r.id] === o) x += this.rep.output[r.id];
    return x;
  }
  bases(o: number, near: number, maxKm: number) {
    return this.g.regions.filter((r) => this.s.holder[r.id] === o && this.force(r.id, o, FORCE.planes) > 0 && distanceKm(this.g, r.id, near) <= maxKm).map((r) => r.id);
  }
  atWar(a: string, b: string) { return this.s.stance[this.o(a) * this.g.owners.length + this.o(b)] === STANCE.war; }
  commitment(a: string, b: string) { return this.atWar(a, b) ? this.s.commit[this.o(a) * this.g.owners.length + this.o(b)] : COMMIT.none; }
}

/** The world nobody touches, every nation on its habits: each nation's output each day, and capacity on chosen days. */
const untouched = once(() => {
  const game = new Game(null), O = game.g.owners.length, R = game.g.regions.length;
  const output: Float64Array[] = [new Float64Array(O)], capacity = new Map<number, Float64Array>();
  let worstMet = 1, warDays = 0;
  game.step(365, () => {
    output.push(Float64Array.from({ length: O }, (_, o) => game.output(o)));
    if ([60, 150, 180, 240].includes(game.day)) capacity.set(game.day, Float64Array.from({ length: R }, (_, r) => game.s.amount[cell(r, KIND.capacity)]));
    for (const r of game.g.regions) if (r.kind === 'land') worstMet = Math.min(worstMet, game.rep.foodMet[r.id], game.rep.energyMet[r.id]);
    if (game.s.stance.some((x) => x === STANCE.war)) warDays++;
  });
  return { game, output, capacity, worstMet, warDays };
});

function quietYear(): Check[] {
  const { game, output, worstMet, warDays } = untouched();
  const growth = game.g.owners.filter((o) => game.g.books[o.id]).map((o) => ({ iso: o.iso, x: output[365][o.id] / output[1][o.id] - 1 }));
  const worst = growth.reduce((a, b) => (Math.abs(b.x - 0.03) > Math.abs(a.x - 0.03) ? b : a));
  return [check('An untouched world stays calm for a year: no war, food and energy need met at least 95% everywhere every day, each deep nation\'s output grows -3% to +12%',
    warDays === 0 && worstMet >= 0.95 && growth.every((x) => x.x > -0.03 && x.x < 0.12), `${warDays} war days, worst need met ${pct(worstMet)}, outlier ${worst.iso} ${pct(worst.x)}`)];
}

/** China blockades all of Taiwan (the blockade-taiwan shock), every nation on its habits, for a year. */
function blockade(): Check[] {
  const game = new Game('CHN'), g = game.g, s = game.s, twn = game.o('TWN'), chn = game.me, usa = game.o('USA'), calm = untouched().output;
  SHOCKS['blockade-taiwan'].setup(game.sim);
  const land = g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === twn).map((r) => r.id);
  const stock = (k: number) => land.reduce((a, r) => a + s.amount[cell(r, goodKind(k))], 0);
  const daysOf = (k: number) => stock(k) / land.reduce((a, r) => a + game.rep.need[r * GOODS + k], 0);
  const oil0 = stock(GOOD.crude) + stock(GOOD.fuel);
  const rel = new Map<number, number>(), sum = { twn: 0, twnCalm: 0, chn: 0, chnCalm: 0 }, war = new Map<number, number>();
  let gasOut = -1, oil60 = 0, chain30 = '', usIn = -1, gifts = 0;
  game.step(365, () => {
    const d = game.day;
    rel.set(d, game.output(twn) / calm[d][twn]);
    sum.twn += game.output(twn); sum.twnCalm += calm[d][twn];
    sum.chn += game.output(chn); sum.chnCalm += calm[d][chn];
    if (gasOut < 0 && daysOf(GOOD.gas) < 1) gasOut = d;
    if (d === 60) oil60 = (stock(GOOD.crude) + stock(GOOD.fuel)) / oil0;
    if (d === 30) chain30 = whyOutput(game.sim.world, game.sim.tally, game.sim.params, game.sim.causes, game.rep, game.sim.intents, game.r('Taipei')).map((x) => x.text).join(' ');
    if (d === 90 || d === 220) war.set(d, national(g, s, twn, KIND.war));
    if (usIn < 0 && game.atWar('USA', 'CHN')) usIn = d;
    if (d === 120) gifts = game.sim.intents.filter((i) => i.owner === usa && i.verb === 'give').length;
  });
  const chnLoss = 1 - sum.chn / sum.chnCalm, twnLoss = 1 - sum.twn / sum.twnCalm;
  return [
    check('A blockade hurts Taiwan badly but does not erase it: output on day 180 at 10% to 85% of an untouched world (a year\'s loss: Bloomberg 2024 says 12%, more once energy is cut)',
      rel.get(180)! > 0.1 && rel.get(180)! < 0.85, `day 180 ${pct(rel.get(180)!)}, first year -${pct(twnLoss)}`),
    check('It gets worse over months: Taiwan\'s output against an untouched world falls from day 10 to day 30 to day 180',
      rel.get(30)! < rel.get(10)! && rel.get(180)! < rel.get(30)!, `${pct(rel.get(10)!)} -> ${pct(rel.get(30)!)} -> ${pct(rel.get(180)!)}`),
    check('Gas runs out in weeks and oil lasts months: gas below a day of use between day 4 and day 35 (LNG stocks about 11 days), crude and fuel above a third on day 60',
      gasOut >= 4 && gasOut <= 35 && oil60 > 1 / 3, `gas ${day(gasOut)}, oil ${pct(oil60)}`),
    check('The why-chain says why: on day 30 Taipei\'s output names its unfuelled gas plants and the blockaded lane',
      /gas-fired plants/.test(chain30) && /denied/.test(chain30), chain30.slice(0, 120)),
    check('China pays for its blockade: first-year output down 0.5% to 27% against an untouched world (Bloomberg 2024: 8.9%)',
      chnLoss > 0.005 && chnLoss < 0.27, `-${pct(chnLoss)}`),
    check('A besieged public turns against the war over months: Taiwan\'s backing for it at least 5 points lower on day 220 than on day 90',
      war.get(220)! < war.get(90)! - 0.05, `${pct(war.get(90)!)} -> ${pct(war.get(220)!)}`),
    check('The United States arms Taiwan but stays out of a blockade for its first four months (the Taiwan Relations Act promises arms, not war)',
      (usIn < 0 || usIn > 120) && gifts > 0, `US at war ${day(usIn)}, ${gifts} gifts by day 120`),
  ];
}

/** China strikes Taiwan's four big cities from every southern air base for 60 days; nobody acts on habits. */
function munitions(): Check[] {
  const game = new Game('CHN', false), chn = game.me, twn = game.o('TWN'), g = game.g, s = game.s;
  const bases = g.regions.filter((r) => s.holder[r.id] === chn && game.force(r.id, chn, FORCE.planes) > 0 && r.lon > 110 && r.lat < 32);
  const targets = ['Taipei', 'New Taipei', 'Taichung', 'Kaohsiung'].map((n) => game.r(n));
  bases.forEach((b, i) => game.order({ verb: 'fly', forms: game.sim.pick(game.me, b.id, 'air'), to: targets[i % targets.length] }));
  // What fires: the missiles of China's wings and missile brigades within reach of Taiwan, and the interceptors of Taiwan's air defence batteries in and beside the targets.
  const near = new Set(targets.flatMap((r) => [r, ...g.links.filter((l) => l.a === r || l.b === r).map((l) => (l.a === r ? l.b : l.a))]));
  const reach = new Set(g.regions.filter((r) => distanceKm(g, r.id, targets[0]) <= game.sim.params.airRangeKm).map((r) => r.id));
  const held = (o: number, k: FormKind, at: Set<number>, fires: (i: number) => boolean) => {
    let x = 0;
    for (let i = 0; i < s.forms.alive.length; i++) if (s.forms.alive[i] && s.forms.owner[i] === o && at.has(s.forms.region[i]) && fires(i)) x += s.amount[formCell(g, i, k)];
    return x;
  };
  const stock = (o: number) => (o === chn
    ? held(chn, FORM.missiles, reach, (i) => s.forms.arm[i] !== FORCE.ships)
    : held(twn, FORM.interceptors, near, (i) => s.amount[formCell(g, i, FORM.airDefence)] > 0));
  const chn0 = stock(chn), twn0 = stock(twn);
  let third = -1, dry = -1;
  game.step(120, () => {
    if (third < 0 && stock(chn) < (2 / 3) * chn0) third = game.day;
    if (dry < 0 && stock(twn) < 0.05 * twn0) dry = game.day;
  });
  return [check('Heavy strikes empty magazines in days to weeks: a third of China\'s strike missiles within reach gone between day 2 and day 60, and Taiwan\'s air defence batteries over the targets run dry first',
    third >= 2 && third <= 60 && dry > 0 && dry < third, `China a third gone ${day(third)}, Taiwan dry ${day(dry)}`)];
}

/** China strikes Taichung from every air base in range for 60 days, both sides make peace, and the world runs to day 240. */
function bombing(): Check[] {
  const game = new Game('CHN'), chn = game.me, twn = game.o('TWN'), target = game.r('Taichung'), calm = untouched().capacity;
  for (const b of game.bases(chn, target, game.sim.params.airRangeKm)) game.order({ verb: 'fly', forms: game.sim.pick(game.me, b, 'air'), to: target });
  const cap = new Map<number, number>();
  game.step(240, () => {
    if (game.day === 60) { game.order({ verb: 'peace', with: twn }, chn); game.order({ verb: 'peace', with: chn }, twn); }
    if (calm.has(game.day)) cap.set(game.day, game.s.amount[cell(target, KIND.capacity)] / calm.get(game.day)![target]);
  });
  return [check('Bombing leaves lasting damage that is slowly rebuilt: Taichung below 80% of an untouched world on day 60, still below 95% three months after peace, and higher on day 240 than day 60',
    cap.get(60)! < 0.8 && cap.get(150)! < 0.95 && cap.get(240)! > cap.get(60)!, `${pct(cap.get(60)!)} -> ${pct(cap.get(150)!)} -> ${pct(cap.get(240)!)}`)];
}

/** The same Chinese wings strike Kadena, a US-run base in Japan, or Taiwan's biggest air base, for one day. */
function usBase(): Check[] {
  const strike = (atKadena: boolean) => {
    const game = new Game('CHN'), chn = game.me, g = game.g;
    const kadena = g.sites.find((x) => x.name === 'Kadena Air Base')!;
    const site = atKadena ? kadena : g.sites.filter((x) => x.kind === 'airbase' && g.homeOwner[x.region] === game.o('TWN')).sort((a, b) => b.size - a.size || a.id - b.id)[0];
    const inRange = (r: number, x: { lon: number; lat: number }) => kmToPoint(g, r, x.lon, x.lat) <= game.sim.params.airRangeKm;
    for (const r of g.regions) {
      if (game.s.holder[r.id] === chn && game.force(r.id, chn, FORCE.planes) > 0 && inRange(r.id, kadena) && inRange(r.id, site)) game.order({ verb: 'fly', forms: game.sim.pick(game.me, r.id, 'air'), to: site.region, site: site.id });
    }
    game.step(1);
    return game.commitment('USA', 'CHN');
  };
  const kadena = strike(true), taiwan = strike(false);
  return [check('The United States joins at once, in full, when its base is struck; the same strike on a Taiwanese base does not bring it in',
    kadena === COMMIT.full && taiwan === COMMIT.none, `commitment ${kadena} vs ${taiwan}`)];
}

/** China invades Taiwan (the invade-taiwan shock), every nation on its habits, for 150 days. */
function invasion(): Check[] {
  const game = new Game('CHN'), twn = game.o('TWN'), chn = game.me;
  SHOCKS['invade-taiwan'].setup(game.sim);
  const war = new Map<number, number>();
  let landed = -1, usIn = -1, stranded = 0, aboard = 0;
  game.step(150, () => {
    const f = game.s.forms;
    for (let i = 0; i < MAX_FORMATIONS; i++) {
      if (!f.alive[i] || f.arm[i] === FORCE.ships || game.g.regions[f.region[i]].kind !== 'sea') continue;
      const k = f.aboard[i];
      if (k >= 0 && f.alive[k] && f.arm[k] === FORCE.ships && f.region[k] === f.region[i] && f.owner[k] === f.owner[i]) aboard++; else stranded++;
    }
    if (landed < 0 && game.g.regions.some((r) => game.g.homeOwner[r.id] === twn && game.force(r.id, chn, FORCE.troops) > 0)) landed = game.day;
    if (usIn < 0 && game.atWar('USA', 'CHN')) usIn = game.day;
    if (game.day === 30 || game.day === 150) war.set(game.day, national(game.g, game.s, twn, KIND.war));
  });
  return [
    check('Troops landing on Taiwan bring the United States in within two weeks (published wargames assume it fights an invasion)',
      landed >= 0 && usIn >= 0 && usIn - landed <= 14, `landed ${day(landed)}, US at war ${day(usIn)}`),
    check('Heavy casualties wear down backing for the war: Taiwan\'s at least 5 points lower on day 150 than day 30 (Mueller 1973)',
      war.get(150)! < war.get(30)! - 0.05, `${pct(war.get(30)!)} -> ${pct(war.get(150)!)}`),
    check('Nobody stands at sea on their own: every army or air formation in a sea zone, every day, is aboard a fleet of its nation standing there',
      stranded === 0, `${stranded} formation-days stranded, ${aboard} aboard`),
  ];
}

/** South Korea strikes Pyongyang once, then every nation is left to its habits for up to two years. */
function stalledFront(): Check[] {
  const game = new Game('KOR'), kor = game.me, py = game.r('Pyongyang');
  const from = game.g.regions.find((r) => game.s.holder[r.id] === kor && game.force(r.id, kor, FORCE.planes) > 0)!.id;
  game.order({ verb: 'fly', forms: game.sim.pick(game.me, from, 'air'), to: py });
  const started = game.atWar('KOR', 'PRK');
  game.sim.player = -1;
  let peace = -1, lastMoved = 0;
  while (peace < 0 && game.day < 730) {
    game.step(1);
    if (game.rep.captures.length) lastMoved = game.day;
    if (!game.s.stance.some((x) => x === STANCE.war)) peace = game.day;
  }
  const O = game.g.owners.length, prk = game.o('PRK'), sued = [game.s.why[kor * O + prk], game.s.why[prk * O + kor]].some((x) => x === WHY.suing || x === WHY.fallen || x === WHY.reach);
  return [check('A front that stands still ends in peace: the war ends within two years, weeks after the last region changed hands (Korea 1951), or at once when a side sues or a claimant takes a standing offer with its aim out of reach',
    started && peace > 0 && (sued || peace - lastMoved >= 14), `peace ${day(peace)}, last capture day ${lastMoved}${sued ? ', a side sued or its aim was out of reach' : ''}`)];
}

/** Twins where only knowledge differs: a fleet sails on after Taiwan's last look, or stays; Japan with and without the US as an ally. */
function fog(): Check[] {
  const strike = (moved: boolean) => {
    const game = new Game(null, false), g = game.g, s = game.s, chn = game.o('CHN'), twn = game.o('TWN');
    const live = sight(game.sim.world, game.sim.tally, twn);
    const bases = game.bases(twn, game.r('Taipei'), Infinity).filter((b) => game.force(b, twn, FORCE.planes) > 50);
    let zone = -1, next = -1, base = -1;
    for (const z of g.regions) {
      if (z.kind !== 'sea' || live[z.id] || zone >= 0) continue;
      const b = bases.find((x) => distanceKm(g, x, z.id) < 0.8 * game.sim.params.airRangeKm);
      const n = g.links.map((l) => (l.a === z.id ? l.b : l.b === z.id ? l.a : -1)).find((v) => v >= 0 && g.regions[v].kind === 'sea' && !live[v]);
      if (b !== undefined && n !== undefined) { zone = z.id; next = n; base = b; }
    }
    declareWar(s, g.owners.length, chn, twn);
    setForce(game.sim, zone, chn, FORCE.ships, 5_000);
    game.sim.player = twn;
    if (moved) { setForce(game.sim, next, chn, FORCE.ships, 5_000); setForce(game.sim, zone, chn, FORCE.ships, 0); }
    game.order({ verb: 'fly', forms: game.sim.pick(game.me, base, 'air'), to: zone });
    game.step(1);
    const later = believed(game.sim.world, game.sim.tally, twn, next, chn, TALLY.sailors);
    return { later, sunk: 5_000 - game.force(zone, chn, FORCE.ships) - (moved ? game.force(next, chn, FORCE.ships) : 0) };
  };
  const picture = (allied: boolean) => {
    const game = new Game(null, false), g = game.g, s = game.s, O = g.owners.length, jpn = game.o('JPN'), usa = game.o('USA');
    game.sim.player = jpn;
    const ally = sight(game.sim.world, game.sim.tally, jpn);
    s.stance[jpn * O + usa] = s.stance[usa * O + jpn] = STANCE.peace;
    const alone = sight(game.sim.world, game.sim.tally, jpn);
    if (allied) s.stance[jpn * O + usa] = s.stance[usa * O + jpn] = STANCE.ally;
    game.step(3);
    const byUs = g.regions.filter((r) => ally[r.id] && !alone[r.id]);
    return byUs.filter((r) => lastLook(game.sim.world, jpn, r.id).how === LOOK.watched && game.day - lastLook(game.sim.world, jpn, r.id).day <= 1).length / byUs.length;
  };
  const moved = strike(true), stayed = strike(false), shared = picture(true), alone = picture(false);
  return [
    check('Fog hides unseen forces: a fleet that sails on out of sight is not where the player believes, and a strike at its last seen spot sinks nothing, where the same strike on a fleet that stayed sinks ships',
      moved.later < 1 && moved.sunk < 1 && stayed.sunk > 100, `believed there after it sailed ${moved.later.toFixed(0)}, sunk ${moved.sunk.toFixed(0)} vs ${stayed.sunk.toFixed(0)}`),
    check('Allies share what they see: Japan sees what the United States sees while allied, and none of it otherwise',
      shared > 0.8 && alone === 0, `${pct(shared)} vs ${pct(alone)}`),
  ];
}

/** South Korea, at peace, stops selling China chips, against a twin that does not, for 120 days. */
function chipBan(): Check[] {
  const run = (banned: boolean) => {
    const game = new Game('KOR'), kor = game.me, chn = game.o('CHN'), g = game.g;
    if (banned) game.order({ verb: 'ban', with: chn, good: GOOD.chips, on: true });
    let out = 0;
    game.step(120, () => { if (game.day > 90) for (let x = 0; x < g.regions.length; x++) if (game.s.holder[x] === kor) out += game.rep.output[x]; });
    return { out, price: game.rep.price[g.capital[chn] * GOODS + GOOD.chips], answer: bans(g, game.s, chn, kor).length };
  };
  const base = run(false), lever = run(true), price = lever.price / base.price, korea = lever.out / base.out;
  return [check('A peacetime chip ban bites both ways: the buyer\'s chip price rises at least 1%, the seller loses 0.1% to 10% of output, and the buyer answers with a ban or boycott (Korea 2019, China 2017)',
    price > 1.01 && korea < 0.999 && korea > 0.9 && lever.answer > 0, `price x${price.toFixed(3)}, Korea x${korea.toFixed(4)}, ${lever.answer} answers`)];
}

/** Taiwan sets its military budget to 20 times normal for 180 days. */
function callUp(): Check[] {
  const game = new Game('TWN'), me = game.me, calm = untouched().output;
  const forces0 = game.forces(me);
  game.order({ verb: 'change', setting: SETTING.militaryBudget, value: 20 * game.s.setting[me * SETTINGS + SETTING.militaryBudget] });
  game.step(180);
  const out = game.output(me) / calm[180][me], grew = game.forces(me) / forces0;
  return [check('A call-up takes workers: forces at least 1.5x in six months, and output 70% to 99.7% of an untouched world',
    grew >= 1.5 && out > 0.7 && out < 0.997, `forces x${grew.toFixed(2)}, output ${pct(out)}`)];
}

/** One day of the same 20k-on-20k Chinese attack with the same kit, in high mountains and on flat farmland. */
function terrain(): Check[] {
  const duel = (region: string) => {
    const game = new Game(null, false), g = game.g, s = game.s, O = g.owners.length, chn = game.o('CHN'), twn = game.o('TWN'), r = game.r(region);
    const kit: [EquipKind, number][] = [[EQUIP.armour, 100], [EQUIP.artillery, 60]];
    declareWar(s, O, chn, twn);
    clearForces(game.sim, r);
    s.holder[r] = twn;
    setForce(game.sim, r, chn, FORCE.troops, 20_000); setForce(game.sim, r, twn, FORCE.troops, 20_000);
    setReadiness(game.sim, r, chn, 1); setReadiness(game.sim, r, twn, 1);
    for (const [e, n] of kit) { setKit(game.sim, r, chn, e, n); setKit(game.sim, r, twn, e, n); }
    game.step(1);
    return (20_000 - game.force(r, chn, FORCE.troops)) / Math.max(20_000 - game.force(r, twn, FORCE.troops), 1);
  };
  const hills = duel('Hualien'), plain = duel('Douliou');
  return [check('Mountains favour the defender: the same attack costs at least 10% more per defender in Hualien than on Douliou\'s farmland',
    hills > 1.1 * plain, `${hills.toFixed(2)} vs ${plain.toFixed(2)} attackers lost per defender`)];
}

const GAMES: Record<string, () => Check[]> = { quietYear, blockade, munitions, bombing, usBase, invasion, stalledFront, fog, chipBan, callUp, terrain };

let failed = 0, total = 0;
for (const [name, play] of Object.entries(GAMES)) {
  const t0 = performance.now();
  const checks = play();
  console.log(`\n${name} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  for (const c of checks) {
    total++;
    if (!c.pass) failed++;
    console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.claim}: ${c.got}`);
  }
}
console.log(`\n${total - failed}/${total} sanity checks pass`);
process.exit(failed ? 1 : 0);
