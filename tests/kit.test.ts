import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { EQUIP, FORCE, FORM, KIND, SETTING, SETTINGS, STANCE, cell, formCell, seatHolder, type EquipKind } from '../src/engine/world';
import { TALLY, formationsAt } from '../src/engine/formations';
import { EQUIP_LIST, KIT } from '../src/engine/kit';
import { why } from '../src/engine/why';
import { panelHtml } from '../src/ui/panel';
import { distanceKm } from '../src/engine/laws/shared';
import { raw, sites } from '../tools/data';
import { clearKit, forces, kit as kitOf, leadCell, setForce, setKit as placeKit, setReadiness } from '../tools/setup';


function world() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state;
  // Each test places the kit and arms works it needs, so the real ones are cleared first.
  for (const r of g.regions) s.amount[cell(r.id, KIND.arms)] = 0;
  clearKit(sim);
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const kit = (r: number, o: number, e: EquipKind) => kitOf(sim, r, o, e);
  const setKit = (r: number, o: number, e: EquipKind, n: number) => placeKit(sim, r, o, e, n);
  return { sim, g, s, iso, id, kit, setKit, chn: iso('CHN'), twn: iso('TWN') };
}

/** China's biggest air wing within range of a target: real bases, wherever the data puts them. */
function airBase(sim: Sim, target: number): number {
  const g = sim.world.geo, s = sim.world.state, chn = g.owners.findIndex((o) => o.iso === 'CHN');
  return g.regions.filter((r) => s.holder[r.id] === chn && distanceKm(g, r.id, target) <= sim.params.airRangeKm)
    .sort((a, b) => forces(sim, b.id, chn, TALLY.aircraft) - forces(sim, a.id, chn, TALLY.aircraft))[0].id;
}

const war = (sim: Sim, a: number, b: number) => {
  const O = sim.world.geo.owners.length;
  sim.world.state.stance[a * O + b] = sim.world.state.stance[b * O + a] = STANCE.war;
};

describe('equipment', () => {
  it('moves with its troops, in the same share', () => {
    const { sim, g, id, kit, setKit, twn } = world();
    const from = id('Taipei'), to = id('New Taipei');
    expect(g.adjStart[from + 1] > g.adjStart[from]).toBe(true);
    setKit(from, twn, EQUIP.armour, 200);
    setKit(from, twn, EQUIP.artillery, 80);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'move', forms: sim.pick(twn, from, 'army', 0.5), to } });
    expect(res.ok).toBe(true);
    sim.advance(10);
    expect(res.ok && res.intent?.status).toBe('arrived');
    expect(kit(to, twn, EQUIP.armour)).toBeCloseTo(100, 6);
    expect(kit(from, twn, EQUIP.armour)).toBeCloseTo(100, 6);
    expect(kit(to, twn, EQUIP.artillery)).toBeCloseTo(40, 6);
  }, 30_000);

  it('travels with a take and fights where it arrives', () => {
    const { sim, g, s, id, kit, setKit, chn, twn } = world();
    const from = id('Changhua'), to = id('Taichung');
    war(sim, chn, twn);
    setForce(sim, from, twn, FORCE.troops, 8_000);
    for (let o = 0; o < g.owners.length; o++) for (const f of [FORCE.troops, FORCE.ships, FORCE.planes]) setForce(sim, to, o, f, 0);
    setForce(sim, to, chn, FORCE.troops, 1_000);
    s.holder[to] = chn;
    setKit(from, twn, EQUIP.armour, 300);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'take', forms: sim.pick(twn, from, 'army'), to } });
    expect(res.ok).toBe(true);
    sim.advance(20);
    expect(s.holder[to]).toBe(twn);
    expect(kit(from, twn, EQUIP.armour)).toBeLessThanOrEqual(sim.params.screenShare * 300 + 1e-6);
    expect(kit(to, twn, EQUIP.armour)).toBeGreaterThan(200);
    expect(kit(to, twn, EQUIP.armour)).toBeLessThanOrEqual(300);
  }, 30_000);
});

describe('a battle', () => {
  /** One day of CHN attacking TWN in a region with equal troops on each side, and the kit given to each. */
  function fight(region: string, attackKit: [EquipKind, number][], defendKit: [EquipKind, number][]) {
    const w = world(), { sim, g, chn, twn, setKit } = w, O = g.owners.length, r = w.id(region);
    war(sim, chn, twn);
    for (let o = 0; o < O; o++) for (const f of [FORCE.troops, FORCE.ships, FORCE.planes]) setForce(sim, r, o, f, 0);
    setForce(sim, r, chn, FORCE.troops, 5_000);
    setForce(sim, r, twn, FORCE.troops, 5_000);
    setReadiness(sim, r, chn, 1);
    setReadiness(sim, r, twn, 1);
    for (const [e, n] of attackKit) setKit(r, chn, e, n);
    for (const [e, n] of defendKit) setKit(r, twn, e, n);
    sim.advance(1);
    const left = (o: number) => forces(sim, r, o, TALLY.troops);
    return { attackerLost: 5_000 - left(chn), defenderLost: 5_000 - left(twn), attackerKit: (e: EquipKind) => w.kit(r, chn, e) };
  }

  it('goes worse for an attacker facing dug-in guns than the same number of tanks', () => {
    const guns = fight('Douliou', [], [[EQUIP.artillery, 60]]);
    const tanks = fight('Douliou', [], [[EQUIP.armour, 60]]);
    const bare = fight('Douliou', [], []);
    expect(tanks.attackerLost).toBeGreaterThan(1.2 * bare.attackerLost);
    expect(guns.attackerLost).toBeGreaterThan(1.4 * tanks.attackerLost);
  }, 30_000);

  it('lets tanks carry an attack in open country more than in a city', () => {
    const gain = (region: string) => fight(region, [[EQUIP.armour, 60]], []).defenderLost / fight(region, [], []).defenderLost;
    expect(gain('Douliou')).toBeGreaterThan(1.3);
    expect(gain('Taipei')).toBeLessThan(gain('Douliou') - 0.1);
  }, 30_000);

  it('destroys kit with its formation, tanks more slowly than the men around them', () => {
    const res = fight('Douliou', [[EQUIP.armour, 60]], [[EQUIP.artillery, 60]]);
    const tanksLost = 1 - res.attackerKit(EQUIP.armour) / 60;
    expect(res.attackerLost).toBeGreaterThan(0);
    expect(tanksLost).toBeGreaterThan(0);
    expect(tanksLost).toBeLessThan(res.attackerLost / 5_000);
  }, 30_000);
});

describe('an air strike', () => {
  /** Days of CHN striking Taichung from its biggest air base in range, held by 1,000 TWN troops crewing this much air defence. */
  function strike(airDefence: number, days: number) {
    const w = world(), { sim, g, s, chn, twn, id, setKit } = w, target = id('Taichung'), base = airBase(sim, target);
    for (let o = 0; o < g.owners.length; o++) for (const f of [FORCE.troops, FORCE.ships, FORCE.planes]) setForce(sim, target, o, f, 0);
    setForce(sim, target, twn, FORCE.troops, 1_000);
    setKit(target, twn, EQUIP.airDefence, airDefence);
    s.amount[cell(target, KIND.arms)] = 1e6;
    const cap0 = s.amount[cell(target, KIND.capacity)], planes0 = forces(sim, base, chn, TALLY.aircraft);
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', forms: sim.pick(chn, base, 'air'), to: target } }).ok).toBe(true);
    sim.advance(days);
    return {
      capacityLost: 1 - s.amount[cell(target, KIND.capacity)] / cap0,
      armsLost: 1 - s.amount[cell(target, KIND.arms)] / 1e6,
      planesLost: planes0 - forces(sim, base, chn, TALLY.aircraft),
    };
  }

  it('does less damage and loses more planes against air defence', () => {
    const open = strike(0, 5), defended = strike(100, 5);
    expect(defended.capacityLost).toBeLessThan(0.8 * open.capacityLost);
    expect(defended.planesLost).toBeGreaterThan(1.5 * open.planesLost);
  }, 30_000);

  it('wrecks arms works in the same proportion as the rest of the place', () => {
    const one = strike(0, 1);
    expect(one.capacityLost).toBeGreaterThan(0.002);
    expect(one.armsLost).toBeCloseTo(one.capacityLost, 3);
  }, 30_000);
});

describe('arms works', () => {
  /** CHN with US$50M a day of arms works in Shanghai, at this multiple of its peacetime budget for ten days. */
  function produce(budget: number) {
    const w = world(), { sim, g, s, chn, id } = w;
    s.amount[cell(id('Shanghai'), KIND.arms)] = 5e7;
    s.amount[cell(seatHolder(g, chn), KIND.reservists)] = 0;
    s.setting[chn * SETTINGS + SETTING.militaryBudget] *= budget;
    sim.advance(10);
    let value = 0;
    for (const r of g.regions) for (const e of EQUIP_LIST) value += kitOf(sim, r.id, chn, e) * KIT[e].cost.value;
    const armour = g.regions.find((r) => kitOf(sim, r.id, chn, EQUIP.armour) > 0)?.id ?? -1;
    return { value, armour, why: armour >= 0 ? why(sim.world, sim.tally, sim.params, sim.causes, sim.report(), sim.intents, leadCell(sim, armour, chn, FORM.armour)) : [] };
  }

  it('turn a war budget into equipment, no faster than the works can make it', () => {
    const war = produce(3);
    expect(war.value).toBeGreaterThan(0.9 * 10 * 5e7);
    expect(war.value).toBeLessThanOrEqual(10 * 5e7 * 1.0001);
  }, 30_000);

  it('make nothing at the peacetime budget', () => {
    expect(produce(1).value).toBe(0);
  }, 30_000);

  it('are named in the why-chain of new equipment', () => {
    const text = produce(3).why.map((st) => st.text).join(' ');
    expect(text).toMatch(/making equipment/);
    expect(text).toMatch(/arms works are making all the equipment they can/);
  }, 30_000);
});

describe('the region panel', () => {
  it('lists equipment exactly on the player\'s own ground, and roughly where its nation only looked', () => {
    const { sim, g, id, setKit, chn, twn } = world();
    const r = id('Taichung');
    setForce(sim, r, chn, FORCE.troops, 1_000);
    setKit(r, twn, EQUIP.armour, 120);
    setKit(r, twn, EQUIP.airDefence, 6);
    setKit(r, chn, EQUIP.artillery, 40);
    sim.player = twn;
    const own = panelHtml(sim, r, -1);
    expect(own).toContain('<span>Equipment</span><span class="">120 armour, 6 air defence</span>');
    expect(own).toContain('<span>Equipment</span><span class="">40 artillery</span>');
    sim.player = g.owners.findIndex((o) => o.iso === 'JPN');
    const seen = panelHtml(sim, r, -1);
    expect(seen).toContain('<span>Equipment</span><span class="">about ');
    expect(seen).not.toContain('120 armour, 6 air defence');
    expect(seen).toContain('<span>Last look</span><span class="faint">open sources, today</span>');
  }, 30_000);
});

describe('supply', () => {
  /** A TWN force fighting deep in China, out of reach of friendly ground, its stores spent, with this many tanks. */
  function cutOff(tanks: number) {
    const w = world(), { sim, g, chn, twn, id, setKit } = w, O = g.owners.length, r = id('Changsha');
    war(sim, chn, twn);
    setForce(sim, r, twn, FORCE.troops, 5_000);
    setKit(r, twn, EQUIP.armour, tanks);
    for (const i of formationsAt(sim.world.state.forms, r, twn)) for (const k of [FORM.food, FORM.fuel]) sim.world.state.amount[formCell(g, i, k)] = 0;
    return sim.advance(1)[0].supplied[r * O + twn];
  }

  it('runs a cut-off armoured force dry before the same troops on foot', () => {
    const foot = cutOff(0), armoured = cutOff(200);
    expect(foot).toBeCloseTo(world().sim.params.forage, 6);
    expect(armoured).toBeLessThan(foot - 0.05);
  }, 30_000);
});
