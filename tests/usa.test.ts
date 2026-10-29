import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { kmToPoint } from '../src/engine/sites';
import { COMMIT, FORCE, FORM, KIND, STANCE, cell, formCell, peopleIn } from '../src/engine/world';
import { LAW_NAMES } from '../src/engine/reactions';
import { SCENARIOS } from '../tools/scenario';
import { TALLY, aircraftCarried, formationsAt } from '../src/engine/formations';
import { raw, sites } from '../tools/data';
import { forces } from '../tools/setup';
import type { DayReport } from '../src/engine/report';
import { canFlyFrom } from '../src/engine/postures';

function game(player = 'CHN') {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  sim.player = o(player);
  const stance = (a: string, b: string) => s.stance[o(a) * O + o(b)];
  const commit = (a: string, b: string) => s.commit[o(a) * O + o(b)];
  const site = (name: string) => g.sites.find((x) => x.name === name)!;
  const planes = (region: number, iso: string) => forces(sim, region, o(iso), TALLY.aircraft);
  const home = (iso: string) => g.regions.find((r) => r.kind === 'home' && g.homeOwner[r.id] === o(iso))!.id;
  /** The formations of a nation standing at its home off the map. */
  const atHome = (iso: string) => s.forms.alive.reduce((n, alive, i) => n + (alive && s.forms.owner[i] === o(iso) && s.forms.region[i] === home(iso) ? 1 : 0), 0);
  let daily: ((sim: Sim, day: number) => void) | undefined;
  /** Sets up a scenario from tools/scenario, whose daily orders `until` then gives. */
  const start = (name: string) => { SCENARIOS[name].setup(sim); daily = SCENARIOS[name].daily; };
  /** Days until the test holds, stepping a day at a time, or -1 within the limit. */
  const until = (test: () => boolean, days: number) => {
    for (let d = 1; d <= days; d++) { daily?.(sim, d); sim.advance(1); if (test()) return d; }
    return -1;
  };
  return { sim, g, s, O, o, stance, commit, site, planes, home, atHome, start, until };
}

/** The player's air bases within range of a point, biggest wing first. */
function basesInRange(sim: Sim, lon: number, lat: number): number[] {
  const g = sim.world.geo, s = sim.world.state, me = sim.player;
  return g.regions.filter((r) => s.holder[r.id] === me && forces(sim, r.id, me, TALLY.aircraft) > 0 && kmToPoint(g, r.id, lon, lat) <= sim.params.airRangeKm)
    .sort((a, b) => forces(sim, b.id, me, TALLY.aircraft) - forces(sim, a.id, me, TALLY.aircraft)).map((r) => r.id);
}

/** US strikes flown from Japanese soil over the days of these reports. */
const strikesFromJapan = (sim: Sim, days: readonly DayReport[]) => {
  const g = sim.world.geo, usa = g.owners.findIndex((x) => x.iso === 'USA'), jpn = g.owners.findIndex((x) => x.iso === 'JPN');
  return days.flatMap((r) => r.strikes).filter((x) => x.owner === usa && g.homeOwner[x.from] === jpn).length;
};

describe('a US base', () => {
  it('struck by China puts the United States at war with China at once, and its planes, not Japan\'s, are caught on the ground', () => {
    const { sim, stance, commit, site, planes, o } = game();
    const kadena = site('Kadena Air Base');
    expect(kadena.operator).toBe(o('USA'));
    const us0 = planes(kadena.region, 'USA');
    const from = basesInRange(sim, kadena.lon, kadena.lat);
    expect(from.length).toBeGreaterThan(0);
    for (const b of from) expect(sim.order({ owner: sim.player, origin: 'will', act: { verb: 'fly', forms: sim.pick(sim.player, b, 'air'), to: kadena.region, site: kadena.id } }).ok).toBe(true);
    expect(stance('USA', 'CHN')).toBe(STANCE.war);
    expect(commit('USA', 'CHN')).toBe(COMMIT.full);
    expect(stance('JPN', 'CHN')).toBe(STANCE.war);
    sim.advance(1);
    expect(planes(kadena.region, 'USA')).toBeLessThan(us0);
    // Japan's wings there fight in the air over the base; none of theirs is caught on the ground.
    const g = sim.world.geo, s = sim.world.state, japanese = formationsAt(s.forms, kadena.region, o('JPN'), [FORCE.planes]);
    expect(japanese.length).toBeGreaterThan(0);
    for (const i of japanese) expect(LAW_NAMES[sim.causes.law[formCell(g, i, FORM.aircraft)]]).not.toBe('air strikes');
  }, 30_000);

  it('cannot be struck by a nation allied to the one that runs it', () => {
    const { sim, site, o } = game('KOR');
    const kadena = site('Kadena Air Base');
    const from = basesInRange(sim, kadena.lon, kadena.lat);
    const res = sim.order({ owner: o('KOR'), origin: 'will', act: { verb: 'fly', forms: sim.pick(o('KOR'), from[0], 'air'), to: kadena.region, site: kadena.id } });
    expect(res.ok).toBe(false);
  });
});

describe('the United States decides whether to fight for Taiwan', () => {
  it('stays out of a blockade alone, arming Taiwan at the pace planes are delivered and stopping trade with China (Taiwan Relations Act, 1979)', () => {
    const { sim, g, stance, o, s, O, start, until } = game();
    const usPlanes = () => s.forms.alive.reduce((a, alive, i) => a + (alive && s.forms.owner[i] === o('USA') ? s.amount[formCell(g, i, FORM.aircraft)] : 0), 0);
    const before = usPlanes();
    start('blockade-taiwan');
    until(() => false, 90);
    expect(stance('USA', 'CHN')).toBe(STANCE.peace);
    expect(stance('JPN', 'CHN')).toBe(STANCE.peace);
    expect(sim.intents.some((i) => i.owner === o('USA') && i.verb === 'give')).toBe(true);
    expect(before - usPlanes(), 'a quarter year of a line\'s deliveries, about 12, not wings stripped from the US forces').toBeLessThan(15);
    expect(s.embargo[o('USA') * O + o('CHN')]).toBe(1);
  }, 60_000);

  it('enters a limited war once a blockade has starved Taiwan for months, and not in the first 120 days', () => {
    const { stance, commit, start, until } = game();
    start('blockade-taiwan');
    const entered = until(() => stance('USA', 'CHN') === STANCE.war, 300);
    expect(entered).toBeGreaterThan(120);
    expect(commit('USA', 'CHN')).toBe(COMMIT.limited);
  }, 120_000);

  it('enters in full within a week of Chinese troops landing, as Taiwan\'s ally, and sends what it has at home along its route', () => {
    const { sim, s, stance, commit, home, atHome, planes, until, g, o } = game();
    SCENARIOS['invade-taiwan'].setup(sim);
    expect(atHome('USA')).toBeGreaterThan(0);
    const ashore = () => g.regions.some((r) => g.homeOwner[r.id] === o('TWN') && forces(sim, r.id, o('CHN'), TALLY.troops) > 0);
    const landed = until(ashore, 30);
    expect(landed).toBeGreaterThan(0);
    const entered = until(() => stance('USA', 'CHN') === STANCE.war, 7);
    expect(entered).toBeGreaterThanOrEqual(0);
    expect(commit('USA', 'CHN')).toBe(COMMIT.full);
    expect(stance('USA', 'TWN')).toBe(STANCE.ally);
    const fromHome = () => sim.intents.filter((it) => it.owner === o('USA') && it.verb === 'move' && it.path[0] === home('USA'));
    expect(until(() => fromHome().length > 0, 8)).toBeGreaterThan(0);
    const sent = fromHome(), day = s.day, going = new Set(sent.flatMap((it) => [...it.forms, ...it.split.map((x) => x.slot)]));
    const f = s.forms;
    expect(f.alive.every((alive, i) => !alive || f.owner[i] !== o('USA') || f.region[i] !== home('USA') || going.has(i)), 'everything at home sets out').toBe(true);
    const wings = sent.find((it) => it.carry[2] > 0)!, fleets = sent.find((it) => it.carry[1] > 0)!;
    const kadena = g.sites.find((x) => x.name === 'Kadena Air Base')!.region;
    expect(wings.path[wings.path.length - 1], 'the wings fly to the US base nearest Taiwan').toBe(kadena);
    expect(g.homeOwner[fleets.path[fleets.path.length - 1]], 'the fleets sail for the sea off Taiwan').toBe(-1);
    // 10,316 km by Pearl Harbor to Guam and on: about 9 days' flight at 1,500 km a day, about a month's sail at 400.
    expect(wings.eta.last - day).toBeGreaterThanOrEqual(7);
    expect(wings.eta.last - day).toBeLessThanOrEqual(12);
    expect(fleets.eta.last - day).toBeGreaterThanOrEqual(25);
    expect(fleets.eta.last - day).toBeLessThanOrEqual(40);
    const flown = aircraftCarried(g, s, wings), before = planes(kadena, 'USA');
    sim.advance(wings.eta.last - day);
    expect(wings.status).toBe('arrived');
    expect(planes(kadena, 'USA') - before, 'the wings from home stand at Kadena').toBeGreaterThan(0.5 * flown);
  }, 120_000);

  it('at war in full after the landing it answered is beaten off, still sends its forces at home toward Taiwan, which fights on', () => {
    const { sim, s, g, o, home, until, stance, commit } = game();
    const by = (name: string) => g.regions.find((r) => r.name === name)!.id;
    expect(sim.order({ owner: sim.player, origin: 'will', act: { verb: 'take', forms: sim.pick(sim.player, by('Quanzhou'), 'army'), to: by('Taipei') } }).ok).toBe(true);
    expect(until(() => commit('USA', 'CHN') === COMMIT.full, 7)).toBeGreaterThan(0);
    const fromHome = () => sim.intents.filter((it) => it.owner === o('USA') && it.verb === 'move' && it.path[0] === home('USA'));
    expect(until(() => fromHome().length > 0, 10)).toBeGreaterThan(0);
    expect(sim.intents.some((it) => it.owner === o('CHN') && it.verb === 'take' && it.status === 'moving'), 'the landing is over').toBe(false);
    expect(stance('TWN', 'CHN')).toBe(STANCE.war);
    expect(fromHome().every((it) => g.homeOwner[it.path[it.path.length - 1]] !== o('CHN')), 'toward Taiwan, not China').toBe(true);
    expect(s.day).toBeLessThanOrEqual(17);
  }, 120_000);

  it('answers a bombing campaign with air strikes only: no alliance, no fleet sent, nothing sent from home', () => {
    const { sim, stance, commit, atHome, until, g, o } = game();
    SCENARIOS['strike-taiwan'].setup(sim);
    const home0 = atHome('USA');
    expect(until(() => stance('USA', 'CHN') === STANCE.war, 8)).toBeGreaterThan(0);
    expect(commit('USA', 'CHN')).toBe(COMMIT.limited);
    sim.advance(30);
    expect(stance('USA', 'TWN')).toBe(STANCE.peace);
    expect(atHome('USA')).toBe(home0);
    expect(sim.intents.some((i) => i.owner === o('USA') && i.verb === 'move' && g.regions[i.path[i.path.length - 1]].kind === 'sea')).toBe(false);
  }, 60_000);
});

describe('Japan decides whether US bases on its soil may be used', () => {
  it('lets them be used once the US fights in full near its shores, and is then a belligerent; Korea, out of range, stays out', () => {
    const { sim, stance, commit, until, g, s, o, planes } = game();
    const bases = g.regions.filter((r) => g.homeOwner[r.id] === o('JPN') && planes(r.id, 'USA') > 0).map((r) => r.id);
    const usable = () => bases.filter((r) => canFlyFrom(g, s, o('USA'), r)).length;
    expect(bases.length).toBeGreaterThan(0);
    SCENARIOS['invade-taiwan'].setup(sim);
    expect(until(() => commit('USA', 'CHN') === COMMIT.full, 30)).toBeGreaterThan(0);
    expect(stance('JPN', 'CHN')).toBe(STANCE.peace);
    expect(usable()).toBe(0);
    expect(until(() => stance('JPN', 'CHN') === STANCE.war, 8)).toBeGreaterThan(0);
    expect(commit('JPN', 'CHN')).toBe(COMMIT.limited);
    expect(usable()).toBe(bases.length);
    sim.advance(30);
    expect(stance('KOR', 'CHN')).toBe(STANCE.peace);
  }, 60_000);

  it('keeps them grounded when its public has turned against war, and the US flies from the sea alone', () => {
    const { sim, stance, commit, until, g, s, o } = game();
    for (const r of g.regions) if (g.homeOwner[r.id] === o('JPN')) s.amount[cell(r.id, KIND.war)] = 0.3 * peopleIn(s, r.id);
    SCENARIOS['invade-taiwan'].setup(sim);
    expect(until(() => commit('USA', 'CHN') === COMMIT.full, 30)).toBeGreaterThan(0);
    const days = sim.advance(30);
    expect(stance('JPN', 'CHN')).toBe(STANCE.peace);
    expect(strikesFromJapan(sim, days)).toBe(0);
  }, 60_000);
});

describe('the United States decides whether to fight for South Korea', () => {
  it('when South Korea started the war, and China entered it for its treaty, enters in full only once China strikes where US troops stand (Combined Forces Command)', () => {
    const { sim, stance, commit, until, g, o } = game('KOR');
    const py = g.regions.find((r) => r.name === 'Pyongyang')!, suwon = g.regions.find((r) => r.name === 'Suwon')!;
    const from = basesInRange(sim, py.lon, py.lat)[0];
    expect(sim.order({ owner: o('KOR'), origin: 'will', act: { verb: 'fly', forms: sim.pick(o('KOR'), from, 'air'), to: py.id } }).ok).toBe(true);
    expect(stance('KOR', 'CHN')).toBe(STANCE.peace);
    expect(until(() => stance('KOR', 'CHN') === STANCE.war, 8)).toBeGreaterThan(0);
    expect(stance('USA', 'CHN')).toBe(STANCE.peace);
    sim.advance(14);
    expect(stance('USA', 'CHN')).toBe(STANCE.peace);
    sim.player = o('CHN');
    expect(forces(sim, suwon.id, o('USA'), TALLY.troops)).toBeGreaterThan(0);
    for (const b of basesInRange(sim, suwon.lon, suwon.lat)) sim.order({ owner: o('CHN'), origin: 'will', act: { verb: 'fly', forms: sim.pick(o('CHN'), b, 'air'), to: suwon.id } });
    expect(until(() => stance('USA', 'CHN') === STANCE.war, 7)).toBeGreaterThan(0);
    expect(commit('USA', 'CHN')).toBe(COMMIT.full);
  }, 120_000);
});
