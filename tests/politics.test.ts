import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { declareWar } from '../src/engine/orders';
import { POLL_MOE, drift, nationalShares, seedOf } from '../src/engine/beliefs';
import { whyBelief, whyOutput } from '../src/engine/why';
import type { Params } from '../src/engine/rules';
import { KIND, SETTING, SETTINGS, STANCE, cell, peopleIn, type Belief } from '../src/engine/world';
import { SCENARIOS } from '../tools/scenario';
import { TALLY } from '../src/engine/formations';
import { raw, sites } from '../tools/data';
import { forces } from '../tools/setup';
import { warPostures } from './war-postures';

function world(params: Partial<Params> = {}, habits = true, seed = 0) {
  const sim = createSim(raw, sites, { params, habits, seed });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const share = (iso: string, b: Belief) => nationalShares(g, s)[o(iso) * 3 + (b === KIND.backing ? 0 : b === KIND.war ? 1 : 2)];
  /** Sets a belief's share in every home region of a nation. */
  const set = (iso: string, b: Belief, x: number) => {
    for (const r of g.regions) if (g.homeOwner[r.id] === o(iso)) s.amount[cell(r.id, b)] = x * peopleIn(s, r.id);
  };
  const troops = (iso: string) => g.regions.reduce((a, r) => a + forces(sim, r.id, o(iso), TALLY.troops), 0);
  const civilians = (iso: string) => g.regions.reduce((a, r) => a + (g.homeOwner[r.id] === o(iso) ? peopleIn(s, r.id) : 0), 0);
  return { sim, g, s, O, o, share, set, troops, civilians };
}

/** Plays a scenario from tools/scenario for some days, recording the watched nation's shares each day; `fighting` nations take their war postures. */
function play(name: string, days: number, iso: string, params: Partial<Params> = {}, fighting: string[] = []) {
  const w = world(params), sc = SCENARIOS[name];
  w.sim.player = w.o(sc.player);
  sc.setup(w.sim);
  warPostures(w.sim, ...fighting);
  const war: number[] = [], backing: number[] = [], calmWar: number[] = [], events: string[] = [];
  for (let d = 1; d <= days; d++) {
    sc.daily?.(w.sim, d);
    for (const e of w.sim.advance(1)[0].politics) if (e.owner === w.o(iso)) events.push(`${d}:${e.kind}`);
    war.push(w.share(iso, KIND.war));
    backing.push(w.share(iso, KIND.backing));
    calmWar.push(seedOf(w.g, w.s, w.o(iso), KIND.war) + drift(w.s, w.sim.params, w.o(iso), KIND.war));
  }
  return { ...w, war, backing, calmWar, events };
}

describe('beliefs at the start', () => {
  it('sit within the polls\' margin, differ by seed, and an untouched season keeps them within the wander band', () => {
    const one = world({}, true, 1), two = world({}, true, 2);
    const poll = (iso: string, b: Belief) => one.g.beliefSeed[one.o(iso) * 3 + (b === KIND.backing ? 0 : b === KIND.war ? 1 : 2)];
    expect(poll('TWN', KIND.backing)).toBe(0.484);
    for (const w of [one, two]) for (const iso of ['TWN', 'JPN', 'KOR', 'CHN', 'PRK']) for (const b of [KIND.backing, KIND.war, KIND.loyalty] as const) {
      expect(Math.abs(w.share(iso, b) - poll(iso, b))).toBeLessThanOrEqual(POLL_MOE.value + 1e-9);
    }
    expect(one.share('TWN', KIND.backing)).not.toBeCloseTo(two.share('TWN', KIND.backing), 3);
    one.sim.advance(120);
    for (const iso of ['TWN', 'JPN', 'KOR', 'CHN', 'PRK']) {
      const start = seedOf(one.g, one.s, one.o(iso), KIND.backing);
      expect(Math.abs(one.share(iso, KIND.backing) - start)).toBeLessThan(0.01 + one.sim.params.wander);
    }
  }, 60_000);

  it('say where they come from when asked why', () => {
    const { sim, g } = world();
    sim.advance(5);
    const taipei = g.regions.find((r) => r.name === 'Taipei')!.id;
    const text = whyBelief(sim.world, sim.tally, sim.params, sim.causes, sim.report(), sim.intents, taipei, KIND.backing).map((x) => x.text).join(' ');
    expect(text).toMatch(/Taiwanese Public Opinion Foundation/);
  }, 30_000);
});

describe('a war\'s casualties', () => {
  it('wear down support for it over months, by the log of the dead and wounded (Mueller): a twin with no casualty aversion keeps more', () => {
    const real = play('invade-taiwan', 150, 'TWN', {}, ['TWN']), twin = play('invade-taiwan', 150, 'TWN', { mueller: 0 }, ['TWN']);
    expect(real.s.casualties[real.o('TWN')]).toBeGreaterThan(10_000);
    expect(real.war[149]).toBeLessThan(real.war[29] - 0.05);
    expect(real.war[149]).toBeLessThan(twin.war[149] - 0.05);
    expect(real.share('CHN', KIND.war)).toBeLessThan(twin.share('CHN', KIND.war) - 0.03);
  }, 120_000);
});

describe('a besieged Taiwan', () => {
  it('rallies when attacked and holds while its food lasts, then turns as hunger bites; its government stands because people blame the attacker, and would fall if they blamed it instead', () => {
    const real = play('blockade-taiwan', 260, 'TWN'), noRally = play('blockade-taiwan', 30, 'TWN', { rally: 0 });
    const seed = seedOf(real.g, real.s, real.o('TWN'), KIND.war), peak = Math.max(...real.war.slice(0, 30));
    expect(peak).toBeGreaterThan(seed + 0.02);
    expect(Math.max(...noRally.war)).toBeLessThan(peak - 0.02);
    expect(real.war[89]).toBeGreaterThan(real.calmWar[89] - 0.1);
    expect(real.war[219]).toBeLessThan(real.war[89] - 0.1);
    expect(real.events.some((e) => e.endsWith(':toppled'))).toBe(false);
    const blaming = play('blockade-taiwan', 260, 'TWN', { blameAttacked: 1 });
    expect(blaming.events.some((e) => e.endsWith(':protests'))).toBe(true);
    expect(blaming.events.some((e) => e.endsWith(':toppled'))).toBe(true);
    expect(real.backing[219]).toBeGreaterThan(blaming.backing[219] + 0.1);
  }, 180_000);
});

describe('a government that falls', () => {
  it('falls once in a crisis that goes on, and the new one changes course: strikes stood down, peacetime taxes and budget, peace offered', () => {
    const run = play('blockade-taiwan', 560, 'TWN', { blameAttacked: 1 });
    const twn = run.o('TWN'), chn = run.o('CHN');
    expect(run.events.filter((e) => e.endsWith(':toppled'))).toHaveLength(1);
    expect(run.sim.intents.filter((i) => i.owner === twn && i.status === 'striking')).toHaveLength(0);
    expect(run.s.setting[twn * SETTINGS + SETTING.taxRate]).toBeCloseTo(run.g.revenueShare[twn], 9);
    expect(run.s.setting[twn * SETTINGS + SETTING.militaryBudget]).toBeCloseTo((run.g.owners[twn].facts.militaryUsd?.value ?? 0) / 365, 3);
    expect(run.s.offers[twn * run.O + chn]).toBe(1);
  }, 180_000);
});

describe('a public turned against its government', () => {
  it('protests and strikes, costing output, and the panel\'s why names it', () => {
    const calm = world({}, false), angry = world({}, false);
    angry.set('TWN', KIND.backing, 0.05);
    calm.sim.advance(1);
    const events = angry.sim.advance(1)[0].politics;
    expect(events).toContainEqual({ owner: angry.o('TWN'), kind: 'protests' });
    const taipei = angry.g.regions.find((r) => r.name === 'Taipei')!.id;
    const ratio = angry.sim.report().output[taipei] / calm.sim.report().output[taipei];
    expect(ratio).toBeLessThan(0.8);
    expect(ratio).toBeGreaterThan(0.7);
    const text = whyOutput(angry.sim.world, angry.sim.tally, angry.sim.params, angry.sim.causes, angry.sim.report(), angry.sim.intents, taipei).map((x) => x.text).join(' ');
    expect(text).toMatch(/back the government, so protests and strikes cost work/);
  }, 30_000);
});

describe('a war its people no longer back', () => {
  it('is ended by the generals where no elections are held, and the new government offers peace; a democracy\'s soldiers desert instead', () => {
    const run = () => {
      const w = world({ collapseDays: 10 });
      declareWar(w.s, w.O, w.o('PRK'), w.o('KOR'));
      // Two publics against the war would make peace in a week; as the player, Korea accepts no offer.
      w.sim.player = w.o('KOR');
      w.set('PRK', KIND.war, 0.1);
      w.set('KOR', KIND.war, 0.1);
      const events: string[] = [];
      for (let d = 1; d <= 14; d++) for (const e of w.sim.advance(1)[0].politics) events.push(`${w.g.owners[e.owner].iso}:${e.kind}`);
      return { ...w, events };
    };
    const { events, s, O, o } = run();
    expect(events).toContain('PRK:coup');
    expect(events.some((e) => e.startsWith('KOR:') && (e.endsWith('coup') || e.endsWith('toppled')))).toBe(false);
    expect(s.offers[o('PRK') * O + o('KOR')] === 1 || s.stance[o('PRK') * O + o('KOR')] === STANCE.peace).toBe(true);
  }, 60_000);

  it('loses soldiers to desertion, who go home as civilians: nobody is lost on the way', () => {
    const run = (war: number) => {
      const w = world({}, false);
      declareWar(w.s, w.O, w.o('CHN'), w.o('TWN'));
      w.set('TWN', KIND.war, war);
      const t0 = w.troops('TWN'), c0 = w.civilians('TWN');
      w.sim.advance(10);
      return { lost: t0 - w.troops('TWN'), gained: w.civilians('TWN') - c0 };
    };
    const willing = run(0.6), weary = run(0.1);
    expect(willing.lost).toBeLessThan(1);
    expect(weary.lost).toBeGreaterThan(500);
    expect(weary.gained - willing.gained).toBeCloseTo(weary.lost - willing.lost, -1);
  }, 60_000);

  it('raises fewer recruits for the same money', () => {
    const run = (war: number) => {
      const w = world({}, false);
      declareWar(w.s, w.O, w.o('CHN'), w.o('TWN'));
      const twn = w.o('TWN');
      w.s.setting[twn * SETTINGS + SETTING.militaryBudget] *= 4;
      w.set('TWN', KIND.war, war);
      const t0 = w.troops('TWN');
      w.sim.advance(5);
      return w.troops('TWN') - t0;
    };
    const keen = run(0.6), reluctant = run(0.32);
    expect(keen).toBeGreaterThan(0);
    expect(reluctant).toBeLessThan(0.9 * keen);
    expect(reluctant).toBeGreaterThan(0.6 * keen);
  }, 60_000);
});
