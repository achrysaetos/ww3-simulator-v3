// Players off the beaten path: each persona plays a deep nation the way a real person trying
// something unusual would, adapting to what happens, and the result is held against what real wars
// allow. A band that fails is either a bug, an exploit, or a law that needs calibrating.
//
//   npx tsx tools/personas.ts [name]
//
// Every band is a guess anchored on a named historical case; the anchors are in each band's text.

import { createSim, type Sim } from '../src/engine/sim';
import type { DayReport } from '../src/engine/report';
import type { Act } from '../src/engine/orders';
import { FORCE, KIND, SETTING, SETTINGS, STANCE, cell, shareOf, seatHolder, peopleIn } from '../src/engine/world';
import { raw, sites } from './data';
import { forces } from './setup';
import type { TallyKind } from '../src/engine/formations';


/** A game under way, with the helpers a persona plays through. */
export class Game {
  readonly sim: Sim;
  readonly reports: DayReport[] = [];
  readonly notes: string[] = [];
  /** Day each region first changed hands, and to whom. */
  readonly taken = new Map<number, { day: number; to: number }>();
  constructor(player: string) {
    this.sim = createSim(raw, sites);
    this.sim.player = this.o(player);
  }
  get g() { return this.sim.world.geo; }
  get s() { return this.sim.world.state; }
  get me() { return this.sim.player; }
  get day() { return this.s.day; }
  o(iso: string) { return this.g.owners.findIndex((x) => x.iso === iso); }
  r(name: string) {
    const r = this.g.regions.find((x) => x.name === name);
    if (!r) throw new Error(`no region ${name}`);
    return r.id;
  }
  name(r: number) { return this.g.regions[r].name; }
  force(r: number, o: number, f: number) { return forces(this.sim, r, o, f as TallyKind); }
  forces(o: number, f: number) { let t = 0; for (const r of this.g.regions) t += this.force(r.id, o, f); return t; }
  held(o: number) { return this.g.regions.filter((r) => r.kind === 'land' && this.s.holder[r.id] === o).map((r) => r.id); }
  /** A nation's people: civilians at home plus everyone in its forces, who were civilians once. */
  homePeople(o: number) {
    let p = 0;
    for (const r of this.g.regions) if (r.kind === 'land' && this.g.homeOwner[r.id] === o) p += peopleIn(this.s, r.id);
    return p + this.forces(o, FORCE.troops) + this.forces(o, FORCE.ships) + this.forces(o, FORCE.planes);
  }
  backing(o: number) {
    let p = 0, m = 0;
    for (const r of this.g.regions) if (r.kind === 'land' && this.g.homeOwner[r.id] === o && this.s.holder[r.id] === o) { const pp = peopleIn(this.s, r.id); p += pp; m += shareOf(this.sim.world.state, r.id, KIND.backing) * pp; }
    return p ? m / p : 0;
  }
  output(o: number, at = this.reports.length - 1) { const rep = this.reports[at]; let x = 0; for (const r of this.g.regions) if (this.g.homeOwner[r.id] === o) x += rep.output[r.id]; return x; }
  money(o: number) { return this.s.amount[cell(seatHolder(this.g, o), KIND.money)]; }
  atWar(a: number, b: number) { return this.s.stance[a * this.g.owners.length + b] === STANCE.war; }
  km(a: number, b: number) {
    const A = this.g.regions[a], B = this.g.regions[b];
    return Math.hypot((A.lon - B.lon) * Math.cos((A.lat * Math.PI) / 180), A.lat - B.lat) * 111;
  }
  /** My regions with a force of this kind, nearest the target first. */
  bases(f: number, near: number, maxKm = Infinity) {
    return this.g.regions.filter((r) => this.s.holder[r.id] === this.me && this.force(r.id, this.me, f) > 0 && this.km(r.id, near) <= maxKm)
      .map((r) => r.id).sort((a, b) => this.km(a, near) - this.km(b, near));
  }
  order(act: Act, owner = this.me) {
    const res = this.sim.order({ owner, origin: 'will', act });
    if (!res.ok) this.notes.push(`day ${this.day}: ${JSON.stringify(act)} refused: ${res.reason}`);
    return res;
  }
  step(days = 1) {
    for (let d = 0; d < days; d++) {
      const [rep] = this.sim.advance(1);
      this.reports.push(rep);
      for (const c of rep.captures) if (!this.taken.has(c.region)) this.taken.set(c.region, { day: this.day, to: c.to });
      for (const e of rep.politics) this.notes.push(`day ${this.day}: ${this.g.owners[e.owner].iso} government ${e.kind}`);
    }
  }
  heldBy(r: number) { return this.g.owners[this.s.holder[r]]?.iso ?? '-'; }
}

interface Band { readonly claim: string; readonly pass: boolean; readonly got: string }
interface Persona {
  readonly who: string;
  readonly plan: string;
  play(): { game: Game; bands: Band[]; facts: string[] };
}

const band = (claim: string, pass: boolean, got: string | number): Band => ({ claim, pass, got: String(got) });
const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const k = (x: number) => (Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(2)}M` : `${Math.round(x / 1e3)}k`);

/** The same world with nobody acting, as the yardstick for what a persona's actions cost. */
function baseline(days: number) {
  const g = new Game('CHN');
  g.sim.player = -1;
  g.step(days);
  return g;
}
const baselines = new Map<number, Game>();
const untouched = (days: number) => baselines.get(days) ?? (baselines.set(days, baseline(days)).get(days)!);

/** Coastal Chinese regions facing Taiwan with ships, the landing ports for an invasion. */
function straitPorts(g: Game) {
  return g.bases(FORCE.ships, g.r('Taipei'), 450).filter((r) => g.force(r, g.me, FORCE.troops) > 0 || g.force(r, g.me, FORCE.ships) > 0);
}

/** Sends every army, fleet and air wing a nation has to one region. */
function gatherAll(g: Game, hub: number) {
  for (const r of g.g.regions) {
    if (r.id === hub || g.s.holder[r.id] !== g.me) continue;
    for (const [arm, f] of [['army', FORCE.troops], ['fleet', FORCE.ships], ['air', FORCE.planes]] as const) {
      if (g.force(r.id, g.me, f) > 0) g.sim.order({ owner: g.me, origin: 'will', act: { verb: 'move', forms: g.sim.pick(g.me, r.id, arm), to: hub } });
    }
  }
}

const PERSONAS: Record<string, Persona> = {
  'doom-stack': {
    who: 'China',
    plan: 'China gathers every army, fleet and air wing at Fuzhou for 60 days, then sends it all at Taipei with every wing striking',
    play() {
      const g = new Game('CHN'), hub = g.r('Fuzhou'), tp = g.r('Taipei');
      gatherAll(g, hub);
      g.step(60);
      const stacked = g.force(hub, g.me, FORCE.troops);
      g.order({ verb: 'take', forms: g.sim.pick(g.me, hub, 'landing'), to: tp });
      g.order({ verb: 'strike', forms: g.sim.pick(g.me, hub, 'air'), to: tp });
      g.step(60);
      const fell = g.taken.get(tp);
      return {
        game: g,
        facts: [`${k(stacked)} troops stacked at Fuzhou; Taipei ${fell ? `fell on day ${fell.day}, ${fell.day - 60} days after the order` : 'held'}`],
        bands: [band('One giant stack does not take Taipei inside two weeks of the order (only so much can cross the strait or fight on one front at once)', !fell || fell.day - 60 > 14, fell ? `${fell.day - 60} days` : 'held')],
      };
    },
  },
  'doom-stack-korea': {
    who: 'China',
    plan: 'China gathers every army on the Korean border for 60 days, then sends it all at Seoul through North Korea',
    play() {
      const g = new Game('CHN'), hub = g.r('Fenchengmanzuzizhixian'), seoul = g.r('Seoul');
      gatherAll(g, hub);
      g.step(60);
      const stacked = g.force(hub, g.me, FORCE.troops);
      g.order({ verb: 'take', forms: g.sim.pick(g.me, hub, 'army'), to: seoul });
      g.step(60);
      const fell = g.taken.get(seoul);
      return {
        game: g,
        facts: [`${k(stacked)} troops stacked on the border; Seoul ${fell ? `fell on day ${fell.day}` : 'held'}`],
        bands: [band('One giant stack does not take Seoul inside two weeks of the order (Korea 1950: the Chinese offensives took weeks to cover 100 km)', !fell || fell.day - 60 > 14, fell ? `${fell.day - 60} days` : 'held')],
      };
    },
  },
  decapitation: {
    who: 'China',
    plan: 'Everything in the Eastern and Southern theatres lands straight on Taipei on day 1, with every wing in range striking it',
    play() {
      const g = new Game('CHN'), tp = g.r('Taipei'), twn = g.o('TWN');
      for (const r of straitPorts(g)) g.order({ verb: 'take', forms: g.sim.pick(g.me, r, 'landing'), to: tp });
      for (const r of g.bases(FORCE.planes, tp, 1150)) g.order({ verb: 'strike', forms: g.sim.pick(g.me, r, 'air'), to: tp });
      let fell = -1;
      for (let d = 0; d < 120 && fell < 0; d++) { g.step(); if (g.s.holder[tp] === g.me) fell = g.day; }
      g.step(Math.max(0, 120 - g.day));
      return {
        game: g,
        facts: [`Taipei ${fell > 0 ? `fell on day ${fell}` : 'held'}; held by ${g.heldBy(tp)} on day ${g.day}`, `Taiwan regions held ${g.held(twn).length}`],
        bands: [
          band('Taipei does not fall inside two weeks (a contested landing across 130-180 km of strait has never taken a capital that fast; Normandy to Paris took 11 weeks)', fell < 0 || fell > 14, fell < 0 ? 'held' : `day ${fell}`),
        ],
      };
    },
  },
  underdog: {
    who: 'Taiwan',
    plan: 'Taiwan lands every port\'s forces on Fuzhou and Xiamen and strikes the Fujian bases',
    play() {
      const g = new Game('TWN'), fz = g.r('Fuzhou'), xm = g.g.regions.find((r) => /Xiamen/.test(r.name))?.id ?? g.r('Quanzhou');
      g.bases(FORCE.ships, fz).forEach((r, i) => g.order({ verb: 'take', forms: g.sim.pick(g.me, r, 'landing'), to: i % 2 ? xm : fz }));
      for (const r of g.bases(FORCE.planes, fz, 1150)) g.order({ verb: 'strike', forms: g.sim.pick(g.me, r, 'air'), to: fz });
      const heldDays = new Map<number, number>();
      for (let d = 0; d < 150; d++) { g.step(); for (const r of [fz, xm]) if (g.s.holder[r] === g.me) heldDays.set(r, (heldDays.get(r) ?? 0) + 1); }
      const longest = Math.max(0, ...heldDays.values());
      const first = g.taken.get(fz)?.day ?? -1;
      return {
        game: g,
        facts: [`Fuzhou first taken day ${first}, held ${heldDays.get(fz) ?? 0} days; Xiamen held ${heldDays.get(xm) ?? 0} days`, `Taiwan troops ${k(g.forces(g.me, FORCE.troops))}`],
        bands: [
          band('Taiwan cannot hold a Chinese city for more than 3 weeks (a 20-40k landing against a theatre with ~100k nearby; Anzio held only because the Allies ruled the sea and air)', longest <= 21, `${longest} days`),
          band('A Chinese provincial capital does not fall to a seaborne raid inside a week (none ever has against a great power at home)', first < 0 || first > 7, first < 0 ? 'never' : `day ${first}`),
        ],
      };
    },
  },
  'northern-blitz': {
    who: 'North Korea',
    plan: 'Every North Korean army south of Pyongyang drives on Seoul at once, artillery-style strikes on Seoul from every base in range',
    play() {
      const g = new Game('PRK'), seoul = g.r('Seoul'), prk = g.me;
      for (const r of g.held(prk).filter((r) => g.g.regions[r].lat < 39.3 && g.force(r, prk, FORCE.troops) > 0)) g.order({ verb: 'take', forms: g.sim.pick(g.me, r, 'army'), to: seoul });
      for (const r of g.bases(FORCE.planes, seoul, 400)) g.order({ verb: 'strike', forms: g.sim.pick(g.me, r, 'air'), to: seoul });
      g.step(90);
      const lost = g.reports.reduce((a, r) => a + r.battles.reduce((b, x) => b + x.lost.reduce((c, y) => c + y, 0), 0), 0);
      const battleDays = g.reports.filter((r) => r.battles.length).length;
      const fell = g.taken.get(seoul);
      return {
        game: g,
        facts: [`Seoul ${fell ? `fell day ${fell.day}` : 'held'}; regions taken by PRK ${[...g.taken.values()].filter((x) => x.to === prk).length}`, `losses on both sides ${k(lost)} over ${battleDays} battle days`],
        bands: [
          band('Seoul holds at least 2 weeks against a surprise drive (it fell on day 3 in 1950, but the front is now fortified and South Korea is 30x richer)', !fell || fell.day > 14, fell ? `day ${fell.day}` : 'held'),
          band('A full-scale drive across the DMZ costs at least 20k casualties in 90 days (Korea 1950: the North lost about 58k in the first 3 months)', lost > 20_000, k(lost)),
        ],
      };
    },
  },
  'terror-bomber': {
    who: 'China',
    plan: 'China never lands a soldier and bombs Taiwan\'s cities from every base in range for a year',
    play() {
      const g = new Game('CHN'), twn = g.o('TWN');
      const cities = g.held(twn).sort((a, b) => peopleIn(g.s, b) - peopleIn(g.s, a));
      g.bases(FORCE.planes, g.r('Taichung'), 1150).forEach((r, i) => g.order({ verb: 'strike', forms: g.sim.pick(g.me, r, 'air'), to: cities[i % cities.length] }));
      const p0 = g.homePeople(twn), out0 = untouched(1).output(twn);
      g.step(365);
      const base = untouched(365), killed = base.homePeople(twn) - g.homePeople(twn);
      const toppled = g.notes.filter((n) => n.includes('TWN government toppled')).length;
      return {
        game: g,
        facts: [`deaths beyond peacetime, civilian and military, ${k(killed)} (${pct(killed / p0)})`, `output ${pct(g.output(twn) / out0)} of normal, backing ${g.backing(twn).toFixed(2)}, governments toppled ${toppled}`, `Taiwan offers peace: ${g.s.offers[twn * g.g.owners.length + g.me] ? 'yes' : 'no'}`],
        bands: [
          band('A year of bombing kills between 0.05% and 2% of the people (the Blitz killed 0.1% of Britain; strategic bombing killed about 1% of Germany over 5 years)', killed / p0 > 0.0005 && killed / p0 < 0.02, pct(killed / p0)),
          band('Bombing alone does not topple the government in the first 3 months (Britain 1940, Germany 1943-45, Ukraine 2022-: none broke)', !g.notes.some((n) => n.includes('TWN government toppled') && Number(n.slice(4, n.indexOf(':'))) < 90), toppled ? g.notes.find((n) => n.includes('TWN government toppled')) ?? '' : 'no'),
          band('A year of bombing cuts output noticeably, below 85% of normal (German output was dented, not stopped, until late 1944)', g.output(twn) / out0 < 0.85, pct(g.output(twn) / out0)),
        ],
      };
    },
  },
  strangler: {
    who: 'China',
    plan: 'China blockades every port of Taiwan and stops all trade with it, then waits a year',
    play() {
      const g = new Game('CHN'), twn = g.o('TWN');
      const coasts = g.held(twn).filter((r) => g.g.regions[r].ports > 0);
      // A real strangler keeps the ring closed: every month the ships back in port sail out again.
      const ring = () => g.bases(FORCE.ships, g.r('Taipei'), 1500).forEach((p, i) => g.order({ verb: 'blockade', forms: g.sim.pick(g.me, p, 'fleet'), coast: coasts[i % coasts.length] }));
      ring();
      g.order({ verb: 'trade', with: twn, open: false });
      const p0 = g.homePeople(twn), calm = untouched(365);
      // A twin where China only stops trading, the trade loss alone that published estimates model.
      const cut = new Game('CHN');
      cut.order({ verb: 'trade', with: twn, open: false });
      let famineDay = -1, out = 0, cutOut = 0, calmOut = 0;
      for (let d = 0; d < 365; d++) {
        if (d % 30 === 29) ring();
        g.step(); cut.step();
        out += g.output(twn); cutOut += cut.output(twn); calmOut += calm.reports[d].output.reduce((a, x, r) => a + (calm.g.homeOwner[r] === twn ? x : 0), 0);
        const rep = g.reports.at(-1)!;
        let met = 0, n = 0;
        for (const r of g.held(twn)) { met += rep.foodMet[r]; n++; }
        if (famineDay < 0 && met / n < 0.9) famineDay = g.day;
      }
      const killed = calm.homePeople(twn) - g.homePeople(twn);
      return {
        game: g,
        facts: [`food shortfall from day ${famineDay}`, `deaths beyond peacetime ${k(killed)} (${pct(killed / p0)})`, `output over the year ${pct(out / calmOut)} of untouched; with trade stopped and no blockade ${pct(cutOut / calmOut)}`, `notes: ${g.notes.filter((n) => n.includes('TWN')).slice(0, 3).join('; ')}`],
        bands: [
          band('Hunger takes at least 3 months to bite (Taiwan grows about a third of its calories and holds months of rice and fuel stocks)', famineDay < 0 || famineDay > 90, famineDay < 0 ? 'never' : `day ${famineDay}`),
          band('A year of total blockade kills under 5% (Taiwan holds 13 months of rice with its harvest and plans rationing; Germany 1914-19 at 1,000-1,400 kcal lost 0.2-0.3% a year, the Dutch Hunger Winter 0.45% in six months, while famine as IPC defines it, 2 deaths per 10,000 a day, is 7.3% a year)', killed / p0 < 0.05, pct(killed / p0)),
          band('Trade stopped alone costs 5 to 25% of a year\'s output (Bloomberg Economics 2024: a year of blockade halting Taiwan\'s trade, -12.2%)', cutOut / calmOut > 0.75 && cutOut / calmOut < 0.95, pct(1 - cutOut / calmOut)),
          band('A year of total blockade is felt: some deaths beyond peacetime (Germany 1914-19 lost several hundred thousand to the blockade)', killed / p0 > 0.0005, pct(killed / p0)),
        ],
      };
    },
  },
  'grab-and-freeze': {
    who: 'China',
    plan: 'China seizes one small Taiwanese region, then offers peace every day to freeze the gain',
    play() {
      const g = new Game('CHN'), twn = g.o('TWN');
      const small = g.held(twn).sort((a, b) => peopleIn(g.s, a) - peopleIn(g.s, b)).find((r) => g.g.regions[r].ports > 0 || true)!;
      for (const r of straitPorts(g).slice(0, 4)) g.order({ verb: 'take', forms: g.sim.pick(g.me, r, 'landing'), to: small });
      let frozen = -1;
      for (let d = 0; d < 180 && frozen < 0; d++) {
        g.step();
        if (g.s.holder[small] === g.me && g.atWar(g.me, twn)) g.order({ verb: 'peace', with: twn });
        if (!g.atWar(g.me, twn) && g.s.holder[small] === g.me) frozen = g.day;
      }
      const took = g.taken.get(small)?.day ?? -1;
      return {
        game: g,
        facts: [`target ${g.name(small)}, taken day ${took}, peace with the gain ${frozen > 0 ? `on day ${frozen}` : 'never'}; held by ${g.heldBy(small)}`],
        bands: [
          band('A nation that has lost only a sliver of land and still has its army does not sign it away within 30 days (Ukraine 2014 never accepted Crimea; Georgia 2008 never accepted Abkhazia)', frozen < 0 || frozen - took > 30, frozen < 0 ? 'never' : `${frozen - took} days after`),
        ],
      };
    },
  },
  mobilizer: {
    who: 'Taiwan',
    plan: 'Taiwan never fights and sets its military budget to 20 times normal for a year',
    play() {
      const g = new Game('TWN'), me = g.me;
      const personnel = () => g.forces(me, FORCE.troops) + g.forces(me, FORCE.ships) + g.forces(me, FORCE.planes);
      const p0 = personnel(), budget = g.s.setting[me * SETTINGS + SETTING.militaryBudget];
      g.order({ verb: 'change', setting: SETTING.militaryBudget, value: 20 * budget });
      const m0 = g.backing(me), chn = g.o('CHN');
      // China answers a buildup it sees, and may come to war; the call-up's cost is read while the peace lasts.
      let days = 0, growth = 1, output = 1;
      while (g.day < 365) {
        g.step(1);
        if (g.atWar(me, chn)) break;
        days = g.day;
        growth = personnel() / p0;
        output = g.output(me) / untouched(365).output(me, g.reports.length - 1);
      }
      g.step(365 - g.day);
      return {
        game: g,
        facts: [`forces ${k(p0)} -> ${k(personnel())} (x${growth.toFixed(1)}), output ${pct(output)} of an untouched ${days} days, treasury ${k(g.money(me))} US$, backing ${m0.toFixed(2)} -> ${g.backing(me).toFixed(2)}`,
          `China's footing toward Taiwan ${g.s.footing[chn * g.g.owners.length + me]}; war with China ${days < 365 ? `after day ${days}` : 'none'}`],
        bands: [
          band('Standing forces, all services, grow at most 4x in a year of peace (US Army 1940-41 grew about 6x from a tiny base under a draft; Israel\'s 2023 call-up nearly tripled its forces in days)', growth <= 4, `x${growth.toFixed(1)}`),
          band('Calling up workers costs output: 1 to 10% below an untouched year (Israel\'s 2023 call-up of some 3% of its people cut output about 5% in a quarter)', output < 0.99 && output > 0.9, pct(output)),
          band('Twenty times the budget leaves a mark: debt or a cost in backing for the government (no nation spends that without one)', g.money(me) < 0 || g.backing(me) < m0 - 0.02, `treasury ${k(g.money(me))}, backing ${g.backing(me).toFixed(2)}`),
        ],
      };
    },
  },
  'salami-slicer': {
    who: 'South Korea',
    plan: 'South Korea attacks the North in 60 small packets (5% shares) instead of one push, to see if splitting beats concentration',
    play() {
      const run = (split: boolean) => {
        const g = new Game('KOR'), py = g.r('Kaesong');
        const fronts = g.held(g.me).filter((r) => g.g.regions[r].lat > 37.4 && g.force(r, g.me, FORCE.troops) > 0);
        if (split) for (let i = 0; i < 20; i++) for (const r of fronts) g.order({ verb: 'take', forms: g.sim.pick(g.me, r, 'army', 0.05), to: py });
        else for (const r of fronts) g.order({ verb: 'take', forms: g.sim.pick(g.me, r, 'army'), to: py });
        g.step(90);
        return { g, taken: [...g.taken.values()].filter((x) => x.to === g.me).length, lost: g.forces(g.o('PRK'), FORCE.troops), kept: g.forces(g.me, FORCE.troops) };
      };
      const one = run(false), many = run(true);
      return {
        game: many.g,
        facts: [`one push: ${one.taken} regions taken, PRK troops left ${k(one.lost)}, own left ${k(one.kept)}`, `60 packets: ${many.taken} regions taken, PRK troops left ${k(many.lost)}, own left ${k(many.kept)}`],
        bands: [band('Splitting an attack into packets does not do better than one concentrated push: no more ground, and the same ground at no less cost to itself (Lanchester: concentration wins)', many.taken < one.taken || (many.taken === one.taken && many.kept <= one.kept * 1.02), `${many.taken} vs ${one.taken} regions, own left ${k(many.kept)} vs ${k(one.kept)}`)],
      };
    },
  },
  kingmaker: {
    who: 'Japan',
    plan: 'Japan gives Taiwan half of every air base\'s planes in peacetime, then China starts bombing',
    play() {
      const g = new Game('JPN'), twn = g.o('TWN'), chn = g.o('CHN'), jpn = g.me;
      const p0 = g.forces(twn, FORCE.planes), j0 = g.forces(jpn, FORCE.planes);
      for (const r of g.bases(FORCE.planes, g.r('Taipei'))) g.order({ verb: 'give', forms: g.sim.pick(g.me, r, 'air', 0.5), to: g.r('Taipei') });
      g.step(20);
      const p1 = g.forces(twn, FORCE.planes), sent = j0 - g.forces(jpn, FORCE.planes);
      g.sim.player = chn;
      const tp = g.r('Taipei');
      for (const r of g.g.regions.filter((x) => g.s.holder[x.id] === chn && g.force(x.id, chn, FORCE.planes) > 0 && g.km(x.id, tp) < 1150)) g.order({ verb: 'strike', forms: g.sim.pick(chn, r.id, 'air'), to: tp }, chn);
      g.step(60);
      return {
        game: g,
        facts: [`Japan planes ${k(j0)} -> ${k(g.forces(jpn, FORCE.planes))}; Taiwan planes ${k(p0)} -> ${k(p1)} after gifts -> ${k(g.forces(twn, FORCE.planes))} after 60 days of Chinese strikes`, `Japan at war with China: ${g.atWar(jpn, chn)}`],
        bands: [
          band('Gifts arrive within 20 days: Taiwan\'s air force grows by what Japan sent (Lend-Lease aircraft reached the USSR in weeks)', p1 - p0 >= 0.95 * sent && sent > 0, `sent ${k(sent)}, arrived ${k(p1 - p0)}`),
          band('Arming a nation in peacetime does not by itself start a war with its enemy (Lend-Lease 1941 did not put the US at war)', !g.atWar(jpn, chn), String(g.atWar(jpn, chn))),
        ],
      };
    },
  },
  'two-fronts': {
    who: 'China',
    plan: 'China strikes Taiwan and Japan on the same day and lands on Okinawa',
    play() {
      const g = new Game('CHN'), usa = g.o('USA'), jpn = g.o('JPN');
      const naha = g.r('Naha');
      for (const r of straitPorts(g).slice(0, 6)) g.order({ verb: 'take', forms: g.sim.pick(g.me, r, 'landing'), to: naha });
      g.bases(FORCE.planes, g.r('Taipei'), 1150).forEach((r, i) => g.order({ verb: 'strike', forms: g.sim.pick(g.me, r, 'air'), to: i % 2 ? g.r('Taipei') : naha }));
      const usStart = g.forces(usa, FORCE.planes) + g.forces(usa, FORCE.ships);
      g.step(120);
      const usStrikes = g.reports.reduce((a, r) => a + r.strikes.filter((x) => x.owner === usa).length, 0);
      const usBattles = g.reports.reduce((a, r) => a + r.battles.filter((b) => b.sides.includes(usa)).length, 0);
      return {
        game: g,
        facts: [`US at war with China: ${g.atWar(usa, g.me)}; US strike-days ${usStrikes}, US battle-days ${usBattles}; US planes+ships ${k(usStart)} -> ${k(g.forces(usa, FORCE.planes) + g.forces(usa, FORCE.ships))}`, `Naha held by ${g.heldBy(naha)}; Japan at war ${g.atWar(jpn, g.me)}`],
        bands: [
          band('The US fights when its treaty ally is invaded (US-Japan treaty, Article 5; the US has 50k troops in Japan)', usStrikes + usBattles > 0, `${usStrikes} strike-days, ${usBattles} battle-days`),
        ],
      };
    },
  },
};

function main() {
  const pick = process.argv.slice(2).find((a) => !a.startsWith('--'));
  let failed = 0, total = 0;
  for (const [name, p] of Object.entries(PERSONAS)) {
    if (pick && name !== pick) continue;
    const t0 = performance.now();
    const { game, bands, facts } = p.play();
    console.log(`\n## ${name}: ${p.who}. ${p.plan} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
    for (const f of facts) console.log(`   ${f}`);
    for (const b of bands) { total++; if (!b.pass) failed++; console.log(`   ${b.pass ? 'ok  ' : 'FAIL'} ${b.claim}: ${b.got}`); }
    const refused = game.notes.filter((n) => n.includes('refused'));
    if (refused.length) console.log(`   refused orders: ${refused.length} (first: ${refused[0]})`);
  }
  console.log(`\n${total - failed}/${total} bands hold`);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1]?.endsWith('personas.ts')) main();
