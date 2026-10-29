import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createSim, cloneState, type Sim } from '../src/engine/sim';
import { decide } from '../src/engine/habits';
import { standing } from '../src/engine/postures';
import { read } from '../src/engine/will/read';
import { sayReasons, stake } from '../src/engine/will/stakes';
import { COOL_DAYS, REVIEW_DAYS, WHY, level, press, type Press } from '../src/engine/will/will';
import { aimOf } from '../src/engine/aims';
import { rivalSeen } from '../src/engine/knowledge';
import { TALLY, TALLY_KINDS, createTally, forcesAt, type Tally } from '../src/engine/formations';
import { COMMIT, FOOTING, FORCE, SETTING, SETTINGS, STANCE, type World } from '../src/engine/world';
import { declareWar } from '../src/engine/orders';
import { setForce } from '../tools/setup';
import { distanceKm } from '../src/engine/laws/shared';
import { SCENARIOS } from '../tools/scenario';
import type { Intent, Order } from '../src/engine/orders';
import { raw, sites } from '../tools/data';

const DAYS = 40;

const forceAt = (sim: Sim, r: number, o: number) => {
  const O = sim.world.geo.owners.length;
  return forcesAt(sim.tally, O, r, o, TALLY.troops) + forcesAt(sim.tally, O, r, o, TALLY.sailors) + forcesAt(sim.tally, O, r, o, TALLY.airmen);
};

function game() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  /** The given nation's will acts once; then every nation is left to itself. */
  const once = (iso: string, act: Order['act']) => {
    sim.player = o(iso);
    expect(sim.order({ owner: o(iso), origin: 'will', act }).ok).toBe(true);
    sim.player = -1;
  };
  /** The given nation's land next to a place with the most of its troops. */
  const nextTo = (iso: string, place: string) => {
    const at = r(place);
    let best = -1;
    for (let k = g.adjStart[at]; k < g.adjStart[at + 1]; k++) {
      const l = g.links[g.adjLink[k]], n = l.a === at ? l.b : l.a;
      if (s.holder[n] !== o(iso) || g.regions[n].kind !== 'land') continue;
      if (best < 0 || forcesAt(sim.tally, O, n, o(iso), TALLY.troops) > forcesAt(sim.tally, O, best, o(iso), TALLY.troops)) best = n;
    }
    return best;
  };
  return { sim, o, r, once, nextTo };
}

const WARS: Record<string, () => Sim> = {
  'Taiwan strikes Quanzhou': () => {
    const { sim, r, once, o } = game();
    const s = sim.world.state, O = sim.world.geo.owners.length;
    const from = sim.world.geo.regions.find((x) => s.holder[x.id] === o('TWN') && forcesAt(sim.tally, O, x.id, o('TWN'), TALLY.airmen) > 0)!.id;
    once('TWN', { verb: 'strike', forms: sim.pick(o('TWN'), from, 'air'), to: r('Quanzhou') });
    return sim;
  },
  'South Korea attacks Kaesong': () => {
    const { sim, r, once, nextTo, o } = game();
    once('KOR', { verb: 'take', forms: sim.pick(o('KOR'), nextTo('KOR', 'Kaesong'), 'army', 0.5), to: r('Kaesong') });
    return sim;
  },
  'China blockades Taiwan': () => {
    const { sim, r, once, o } = game();
    once('CHN', { verb: 'blockade', forms: sim.pick(o('CHN'), r('Quanzhou'), 'fleet'), coast: r('Kaohsiung') });
    return sim;
  },
};

/**
 * The world as `o` cannot tell it from the real one: every foreign force it does not count exactly
 * changed (gone from half the regions, tripled, swollen and worn down in the rest), and every other
 * nation's orders bound somewhere else. Its picture is left alone, so this holds even where it looked
 * today: what it saw is already in the picture.
 */
function unseenTwin(sim: Sim, o: number): { w: World; t: Tally; intents: Intent[] } {
  const g = sim.world.geo, s = sim.world.state, R = g.regions.length, O = g.owners.length;
  const state = cloneState(s);
  const t = createTally(g);
  t.amount.set(sim.tally.amount);
  t.readiness.set(sim.tally.readiness);
  t.head.set(sim.tally.head);
  t.next.set(sim.tally.next);
  for (let r = 0; r < R; r++) {
    if (s.holder[r] === o) continue;
    for (let b = 0; b < O; b++) {
      if (b === o || s.stance[o * O + b] === STANCE.ally) continue;
      const c = (r * O + b) * TALLY_KINDS;
      if (r % 2) {
        for (let k = 0; k < TALLY_KINDS; k++) t.amount[c + k] = 0;
        continue;
      }
      for (let k = 0; k < TALLY_KINDS; k++) t.amount[c + k] *= 3;
      t.amount[c + TALLY.troops] += 30_000;
      t.amount[c + TALLY.sailors] += 3_000;
      t.amount[c + TALLY.airmen] += 1_000;
      t.readiness[r * O + b] *= 0.5;
    }
  }
  // Half go for what o holds dear: its forces, and its own, its allies' and its partners' land. Half go nowhere that matters.
  const friend = (h: number) => h === o || (h >= 0 && (s.stance[o * O + h] === STANCE.ally || g.partners[o * O + h] === 1));
  const dear = g.regions.filter((x) => forceAt(sim, x.id, o) > 0 || (x.kind === 'land' && friend(s.holder[x.id]))).map((x) => x.id);
  const retarget = (it: Intent) => (it.id % 2 === 0 && dear.length ? dear[it.id % dear.length] : (it.path[it.path.length - 1] * 31 + 17) % R);
  const intents = sim.intents.map((it): Intent => {
    const copy = structuredClone(it);
    if (it.owner === o) return copy;
    return { ...copy, path: [...it.path.slice(0, -1), retarget(it)], site: -1 };
  });
  return { w: { geo: g, state }, t, intents };
}

describe('the will', () => {
  for (const [name, start] of Object.entries(WARS)) {
    it(`decides, and its postures act, from what it has seen (${name})`, () => {
      const sim = start();
      sim.advance(DAYS);
      const g = sim.world.geo, O = g.owners.length;
      const orders = (w: World, t: Tally, intents: Intent[]) => [
        ...decide(w, t, intents, sim.report(), sim.params, sim.player),
        ...g.owners.flatMap((_, o) => standing(w, t, sim.params, intents, sim.report(), o)),
      ];
      // A week of decisions, or up to a month until there are some: when a war pauses between battles depends on how its columns cross.
      let compared = 0;
      for (let d = 0; d < 30 && (d < 7 || compared === 0); d++) {
        const real = orders(sim.world, sim.tally, sim.intents);
        for (let o = 0; o < O; o++) {
          const twin = unseenTwin(sim, o);
          const told = orders(twin.w, twin.t, twin.intents);
          expect(told.filter((x) => x.owner === o), `${g.owners[o].iso} on day ${sim.world.state.day}`).toEqual(real.filter((x) => x.owner === o));
          compared += real.filter((x) => x.owner === o).length;
        }
        sim.advance(1);
      }
      expect(compared).toBeGreaterThan(0);
    }, 240_000);
  }

  it('remembers a raid as the side it falls on saw it, and nobody else', () => {
    const sim = WARS['Taiwan strikes Quanzhou']();
    const g = sim.world.geo, o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
    const strike = sim.intents.find((i) => i.owner === o('TWN') && i.verb === 'strike')!;
    const raidsOf = (iso: string) => read(sim.world, sim.tally, o(iso), sim.report(), sim.intents, sim.params).raids;
    expect(raidsOf('CHN')).toEqual([]);
    sim.advance(1);
    expect(raidsOf('CHN')).toContainEqual({ by: o('TWN'), from: strike.path[0], onto: strike.path[1], site: -1 });
    expect(raidsOf('USA').some((x) => x.by === o('TWN'))).toBe(false);
  });

  it('reads foreign state for its decisions only through will/read.ts', () => {
    const files = ['src/engine/habits.ts', ...readdirSync(new URL('../src/engine/will/', import.meta.url)).filter((f) => f !== 'read.ts').map((f) => `src/engine/will/${f}`)];
    for (const f of files) {
      const text = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      expect(text, f).not.toMatch(/from '\.\.?\/knowledge'/);
      expect(text, f).not.toMatch(/\b(forcesAt|kitAt|forceTotal|believed\w*)\b/);
    }
  });
});

describe('allies join a war', () => {
  it('predicts, through a rival\'s eyes, what a nation would do about an act that has not happened', () => {
    const { sim, o, r } = game();
    sim.advance(1);
    const eyes = read(sim.world, sim.tally, o('CHN'), sim.report(), sim.intents, sim.params);
    expect(stake(eyes, o('USA'), o('CHN')).level).toBe(COMMIT.none);
    const landing = stake(eyes, o('USA'), o('CHN'), { act: 'take', by: o('CHN'), on: o('TWN'), place: r('Taipei'), days: 30 });
    expect(landing.level).toBe(COMMIT.full);
    expect(landing.reasons).toContainEqual(expect.objectContaining({ row: 'invaded', for: o('TWN'), place: r('Taipei') }));
    const blockade = stake(eyes, o('USA'), o('CHN'), { act: 'blockade', by: o('CHN'), on: o('TWN'), place: r('Kaohsiung'), days: 30 });
    expect(blockade.reasons.map((x) => x.row)).toEqual(['blockaded']);
    expect(blockade.level).toBe(COMMIT.none);
    const forJapan = stake(eyes, o('USA'), o('CHN'), { act: 'take', by: o('CHN'), on: o('JPN'), place: r('Naha'), days: 30 });
    expect(forJapan.reasons.map((x) => x.row).sort()).toEqual(['invaded', 'treaty']);
  });

  it('in their theatre: Taiwan strikes Quanzhou, and no North Korean ship comes within 600 km of Taiwan', () => {
    const sim = WARS['Taiwan strikes Quanzhou']();
    const g = sim.world.geo, O = g.owners.length, o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
    const taiwan = g.regions.filter((x) => g.homeOwner[x.id] === o('TWN') && x.kind === 'land').map((x) => x.id);
    const offTaiwan = g.regions.filter((x) => taiwan.some((t) => distanceKm(g, x.id, t) <= 600)).map((x) => x.id);
    let joined = false;
    for (let d = 1; d <= 120; d++) {
      sim.advance(1);
      joined ||= sim.world.state.stance[o('PRK') * O + o('TWN')] === STANCE.war;
      const near = offTaiwan.filter((r) => forcesAt(sim.tally, O, r, o('PRK'), TALLY.sailors) > 0).map((r) => g.regions[r].name);
      expect(near, `day ${d}`).toEqual([]);
    }
    expect(joined).toBe(true);
  }, 240_000);

  it('where their reasons are: South Korea takes Pyongyang from a broken North Korean army, China enters for its treaty within 14 days and its troops cross onto the land South Korea holds within 60', () => {
    const sim = createSim(raw, sites);
    const g = sim.world.geo, s = sim.world.state, O = g.owners.length, o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
    const kor = o('KOR'), prk = o('PRK'), chn = o('CHN'), py = g.regions.find((x) => x.name === 'Pyongyang')!.id;
    sim.player = kor;
    declareWar(s, O, kor, prk);
    for (let k = g.adjStart[py]; k < g.adjStart[py + 1]; k++) {
      const l = g.links[g.adjLink[k]], n = l.a === py ? l.b : l.a;
      if (g.regions[n].kind === 'land') setForce(sim, n, prk, FORCE.troops, 0);
    }
    setForce(sim, py, prk, FORCE.troops, 0);
    setForce(sim, py, kor, FORCE.troops, 100_000);
    s.holder[py] = kor;
    let entered = -1, crossed = -1;
    for (let d = 1; d <= 60 && crossed < 0; d++) {
      sim.advance(1);
      if (entered < 0 && s.stance[chn * O + kor] === STANCE.war) {
        entered = d;
        const rows = stake(read(sim.world, sim.tally, chn, sim.report(), sim.intents, sim.params), chn, kor).reasons.map((x) => x.row);
        expect(rows.some((x) => x === 'treaty' || x === 'invaded')).toBe(true);
      }
      if (g.regions.some((x) => g.homeOwner[x.id] === prk && s.holder[x.id] === kor && forcesAt(sim.tally, O, x.id, chn, TALLY.troops) > 0)) crossed = d;
    }
    expect(entered).toBeGreaterThan(0);
    expect(entered).toBeLessThanOrEqual(14);
    expect(crossed).toBeGreaterThan(0);
  }, 120_000);

  it('with reasons, at a time: Chinese troops land on Taiwan, the US enters in full within a week, and Japan only for its bases once the US fights in full near it', () => {
    const sim = createSim(raw, sites);
    const g = sim.world.geo, s = sim.world.state, O = g.owners.length, o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
    sim.player = o('CHN');
    SCENARIOS['invade-taiwan'].setup(sim);
    const ashore = () => g.regions.some((x) => g.homeOwner[x.id] === o('TWN') && forcesAt(sim.tally, O, x.id, o('CHN'), TALLY.troops) > 0);
    const entries: { day: number; order: Order; note: string }[] = [];
    let landed = -1, usFull = -1;
    for (let d = 0; d < 60; d++) {
      for (const order of decide(sim.world, sim.tally, sim.intents, sim.report(), sim.params, sim.player)) {
        if (order.act.verb !== 'enter') continue;
        const res = sim.order(order);
        expect(res.ok).toBe(true);
        entries.push({ day: s.day, order, note: res.ok ? res.note : '' });
      }
      sim.advance(1);
      if (landed < 0 && ashore()) landed = s.day;
      if (usFull < 0 && s.commit[o('USA') * O + o('CHN')] === COMMIT.full) usFull = s.day;
    }
    expect(landed).toBeGreaterThan(0);
    expect(usFull - landed).toBeLessThanOrEqual(7);
    const us = entries.find((x) => x.order.owner === o('USA'))!;
    expect(us.order.act).toMatchObject({ against: o('CHN'), level: COMMIT.full, beside: o('TWN') });
    const japan = entries.filter((x) => x.order.owner === o('JPN'));
    expect(japan.length).toBeGreaterThan(0);
    expect(japan[0].day).toBeGreaterThanOrEqual(usFull);
    expect(japan[0].order.act).toMatchObject({ against: o('CHN'), level: COMMIT.limited, beside: o('USA') });
    expect(japan[0].order.act.verb === 'enter' && japan[0].order.act.reasons.map((x) => x.row)).toEqual(['host']);
    for (const x of entries) {
      expect(x.order.act.verb === 'enter' && x.order.act.reasons.length, x.note).toBeGreaterThan(0);
      expect(x.note, g.owners[x.order.owner].iso).toMatch(/: .+/);
    }
    expect(us.note).toContain('Taiwan');
    expect(japan[0].note).toContain('United States');
  }, 240_000);
});

/** Two untouched years of one seed: China's presses as it decided them, when Taiwan first saw a gathering after each, and the war China started. */
function crisis(seed: number, days = 730) {
  const sim = createSim(raw, sites, { seed });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length, o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const chn = o('CHN'), twn = o('TWN');
  const presses: { day: number; p: Press }[] = [];
  const downs: { day: number; p: Press; calm: number }[] = [];
  let aimed = -1, seen = -1, war = -1;
  for (let d = 0; d < days && war < 0; d++) {
    if ((s.day + chn) % REVIEW_DAYS === 0) {
      const p = press(read(sim.world, sim.tally, chn, sim.report(), sim.intents, sim.params));
      if (p) presses.push({ day: s.day, p });
      if (p && STOOD_DOWN.includes(p.why)) downs.push({ day: s.day, p, calm: -1 });
    }
    sim.advance(1);
    const down = downs[downs.length - 1];
    if (down && down.calm < 0 && level(s, O, twn, chn) === 'calm') down.calm = s.day;
    if (aimOf(sim.world, chn)?.verb === 'take') {
      if (aimed < 0) aimed = s.day;
      if (seen < 0 && rivalSeen(sim.world, sim.tally, twn, chn)) seen = s.day;
    } else aimed = seen = -1;
    if (s.stance[chn * O + twn] === STANCE.war && s.started[chn * O + twn]) war = s.day;
  }
  return { sim, presses, downs, aimed, seen, war, days };
}

const STOOD_DOWN: readonly Press['why'][] = ['deterred', 'window', 'home'];

describe('wars of choice', () => {
  it('are rare, have a motive and an opening, and come after a buildup the rival sees', () => {
    const runs = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => ({ seed, ...crisis(seed) }));
    const g = runs[0].sim.world.geo, twn = g.owners.findIndex((x) => x.iso === 'TWN');
    const pressed = runs.filter((r) => r.presses.some((x) => x.p.why === 'opening'));
    expect(pressed.length, 'seeds where China presses its claim').toBeGreaterThan(0);
    expect(pressed.length, 'seeds where China never presses').toBeLessThan(runs.length);
    for (const r of runs) {
      for (const { day, p } of r.presses.filter((x) => x.p.why === 'opening')) {
        expect(p.against, `seed ${r.seed} day ${day}`).toBe(twn);
        expect(p.opening.backers.length, `seed ${r.seed} day ${day}: who China expects to fight for Taiwan`).toBeGreaterThan(0);
        for (const b of p.opening.backers) expect(sayReasons(g, twn, b.stake.reasons), `seed ${r.seed}`).toMatch(/\w/);
      }
      if (r.war < 0) continue;
      expect(r.war - r.aimed, `seed ${r.seed}: days from aim to war`).toBeGreaterThanOrEqual(60);
      expect(r.seen, `seed ${r.seed}: Taiwan saw the gathering`).toBeGreaterThanOrEqual(0);
      expect(r.war - r.seen, `seed ${r.seed}: days Taiwan saw it coming`).toBeGreaterThanOrEqual(30);
    }
    expect(runs.filter((r) => r.war >= 0).length, 'seeds with a war').toBeLessThanOrEqual(runs.length / 2);
    const downs = runs.flatMap((r) => r.downs.map((x) => ({ seed: r.seed, end: r.days, ...x })));
    expect(downs.length, 'presses China stood down').toBeGreaterThan(0);
    for (const x of downs) {
      expect(x.p.orders.filter((y) => y.act.verb === 'move').length, `seed ${x.seed} day ${x.day}: gathered troops sent home`).toBeGreaterThan(0);
      if (x.day + COOL_DAYS + REVIEW_DAYS > x.end) continue;
      expect(x.calm, `seed ${x.seed}: Taiwan calm again after the stand-down on day ${x.day}`).toBeGreaterThan(0);
      expect(x.calm - x.day, `seed ${x.seed}: days until Taiwan is calm`).toBeLessThanOrEqual(COOL_DAYS + REVIEW_DAYS);
    }
    const first = pressed[0], again = crisis(first.seed, first.presses[0].day + 30);
    const twice = crisis(first.seed, first.presses[0].day + 30);
    expect(again.sim.fingerprint()).toBe(twice.sim.fingerprint());
  }, 900_000);
});

/**
 * The player is China and gathers 280k troops at Fuzhou and Quanzhou, the nearest garrisons first, and
 * sails its three fleets to Quanzhou (the v3-china playtest's moves).
 */
function buildup() {
  const { sim, o, r } = game();
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length, chn = o('CHN');
  sim.player = chn;
  sim.advance(1);
  const to = [r('Fuzhou'), r('Quanzhou')];
  const from = g.regions.filter((x) => s.holder[x.id] === chn && x.kind === 'land' && !to.includes(x.id) && forcesAt(sim.tally, O, x.id, chn, TALLY.troops) > 5000)
    .sort((a, b) => distanceKm(g, a.id, to[0]) - distanceKm(g, b.id, to[0]));
  let sent = 0;
  for (const x of from) {
    if (sent >= 280_000) break;
    const troops = forcesAt(sim.tally, O, x.id, chn, TALLY.troops);
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, x.id, 'army'), to: to[sent < 140_000 ? 0 : 1] } }).ok).toBe(true);
    sent += troops;
  }
  for (const port of ['Qingdao', 'Ningbo', 'Zhanjiang']) expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, r(port), 'fleet'), to: r('Quanzhou') } }).ok).toBe(true);
  return { sim, o, r, to };
}

describe('a visible buildup', () => {
  it('brings Taiwan to the ready with a warning, a budget and troops toward it, the US to sea, and both back to calm once it goes', () => {
    const { sim, o, r, to } = buildup();
    const g = sim.world.geo, s = sim.world.state, O = g.owners.length, chn = o('CHN'), twn = o('TWN'), usa = o('USA');
    const start = s.day, budget = (x: number) => s.setting[x * SETTINGS + SETTING.militaryBudget];
    const peacetime = budget(twn);
    const words = [];
    let ready = -1;
    for (let d = 0; d < 30; d++) {
      words.push(...sim.advance(1)[0].words);
      if (ready < 0 && level(s, O, twn, chn) === 'ready') ready = s.day;
    }
    expect(ready - start, 'days until Taiwan is ready').toBeLessThanOrEqual(21);
    expect(s.why[twn * O + chn]).toBe(WHY.buildup);
    const warning = words.find((x) => x.owner === twn && x.toward === chn && x.footing === FOOTING.ready);
    expect(warning?.seen, 'Taiwan names what it saw').toMatchObject({ for: twn });
    expect(to).toContain(warning!.seen!.from);
    expect(budget(twn)).toBeGreaterThan(peacetime * 1.1);
    const gatheredAt = warning!.seen!.from;
    const toward = sim.intents.filter((it) => it.owner === twn && it.origin === 'habit' && it.verb === 'move' &&
      distanceKm(g, it.path[it.path.length - 1], gatheredAt) < distanceKm(g, it.path[0], gatheredAt));
    expect(toward.length, 'Taiwanese troops sent toward the gathering').toBeGreaterThan(0);
    const us = read(sim.world, sim.tally, usa, sim.report(), sim.intents, sim.params);
    expect(stake(us, usa, chn, { act: 'take', by: chn, on: twn, place: warning!.seen!.at, days: 30 }).level).toBeGreaterThanOrEqual(COMMIT.limited);
    expect(level(s, O, usa, chn)).toBe('ready');
    expect(sim.intents.some((it) => it.owner === usa && it.origin === 'habit' && it.verb === 'move' && it.carry[1] > 0), 'the US sends its fleets').toBe(true);

    while (sim.intents.some((it) => it.owner === chn && it.status === 'moving') && s.day < start + 90) sim.advance(1);
    for (const x of to) expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, x, 'army'), to: r('Nanping') } }).ok).toBe(true);
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, r('Quanzhou'), 'fleet'), to: r('Ningbo') } }).ok).toBe(true);
    sim.advance(COOL_DAYS + REVIEW_DAYS);
    expect(level(s, O, twn, chn)).toBe('calm');
    expect(level(s, O, usa, chn)).toBe('calm');
    expect(budget(twn)).toBeCloseTo(peacetime);
  }, 240_000);

  it('plays out the same way twice', () => {
    const one = buildup(), two = buildup();
    one.sim.advance(30);
    two.sim.advance(30);
    expect(one.sim.fingerprint()).toBe(two.sim.fingerprint());
  }, 240_000);
});
