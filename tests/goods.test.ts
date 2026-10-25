import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { strengthOf } from '../src/engine/laws/shared';
import { kmToPoint } from '../src/engine/sites';
import { whyGood } from '../src/engine/why';
import { declareWar } from '../src/engine/orders';
import { EQUIP, FORCE, GOOD, GOODS, KIND, MUNITION, MUNITIONS, cell, equipCell, forceCell, goodKind, munitionKind, seatHolder, siteCell } from '../src/engine/world';
import { raw, sites } from '../tools/data';

/** A world with no habits, so the only difference between twins is what a test does to one of them. */
function world() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state;
  const own = (iso: string) => g.owners.findIndex((o) => o.iso === iso);
  const land = (o: number) => g.regions.filter((r) => r.kind === 'land' && s.holder[r.id] === o).map((r) => r.id);
  return {
    sim, g, s, chn: own('CHN'), twn: own('TWN'), jpn: own('JPN'),
    region: (name: string) => g.regions.find((r) => r.name === name)!.id,
    stock: (o: number, k: number) => land(o).reduce((a, r) => a + s.amount[cell(r, goodKind(k))], 0),
    munition: (o: number, m: number) => cell(seatHolder(g, o), munitionKind(m)),
  };
}
type World = ReturnType<typeof world>;

/** Every Chinese air wing within range of a region strikes it each day. */
function strikeFromEverywhere(w: World, target: number) {
  const { sim, g, s, chn } = w, t = g.regions[target];
  for (const r of g.regions) {
    if (s.holder[r.id] !== chn || s.amount[forceCell(g, r.id, chn, FORCE.planes)] <= 0) continue;
    if (kmToPoint(g, r.id, t.lon, t.lat) > sim.params.airRangeKm) continue;
    sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', from: r.id, to: target } });
  }
}

describe('LNG terminals', () => {
  it('wrecked, stop gas landing: gas runs out in about two weeks while oil holds', () => {
    const hit = world(), control = world();
    for (const t of hit.g.sites.filter((x) => x.kind === 'terminal' && hit.s.holder[x.region] === hit.twn)) hit.s.amount[siteCell(hit.g, t.id)] = 0;
    const gasIn = (w: World) => w.sim.advance(14).reduce((a, rep) => a + rep.imports[w.twn * GOODS + GOOD.gas], 0);
    expect(gasIn(hit)).toBeLessThan(0.1 * gasIn(control));
    expect(hit.stock(hit.twn, GOOD.gas)).toBeLessThan(0.25 * control.stock(control.twn, GOOD.gas));
    expect(hit.stock(hit.twn, GOOD.fuel)).toBeGreaterThan(0.9 * control.stock(control.twn, GOOD.fuel));
    // The why-chain under Taiwan's gas names a wrecked terminal.
    const taoyuan = hit.g.sites.find((x) => x.kind === 'terminal' && hit.s.holder[x.region] === hit.twn)!.region;
    const chain = whyGood(hit.sim.world, hit.sim.params, hit.sim.causes, hit.sim.report(), hit.sim.intents, taoyuan, GOOD.gas).map((x) => x.text).join(' ');
    expect(chain).toMatch(/LNG terminals at .* are damaged/);
  }, 30_000);
});

describe('prices', () => {
  it('follow scarcity: a world market short of gas raises what importers pay and the bill they run up', () => {
    const hit = world(), control = world();
    const wseat = seatHolder(hit.g, hit.g.goods.world);
    hit.s.amount[cell(wseat, KIND.gas)] *= 0.25;
    for (const w of [hit, control]) w.sim.advance(1);
    const tokyo = hit.region('Tokyo');
    const price = (w: World) => w.sim.report().price[tokyo * GOODS + GOOD.gas];
    expect(hit.sim.report().worldPrice[GOOD.gas]).toBeCloseTo(4 * control.sim.report().worldPrice[GOOD.gas], 1);
    expect(price(hit)).toBeGreaterThan(1.5 * price(control));
    const money = (w: World) => w.s.amount[cell(seatHolder(w.g, w.jpn), KIND.money)];
    expect(money(hit)).toBeLessThan(money(control));
  }, 30_000);
});

describe('munitions', () => {
  it('without missiles, a strike does less damage, by the missile share', () => {
    const hit = world(), control = world();
    hit.s.amount[hit.munition(hit.chn, MUNITION.missiles)] = 0;
    hit.s.ammo[hit.chn * MUNITIONS + MUNITION.missiles] = 0;
    const target = hit.region('Taichung');
    for (const w of [hit, control]) strikeFromEverywhere(w, target);
    const damage = (w: World) => w.sim.advance(1)[0].strikes.reduce((a, x) => a + (x.owner === w.chn ? x.damage : 0), 0);
    expect(damage(hit) / damage(control)).toBeCloseTo(1 - hit.sim.params.missileShare, 6);
  }, 30_000);

  it('without interceptors, air defence lets more of a strike through', () => {
    const hit = world(), control = world();
    hit.s.amount[hit.munition(hit.twn, MUNITION.interceptors)] = 0;
    hit.s.ammo[hit.twn * MUNITIONS + MUNITION.interceptors] = 0;
    const target = hit.region('Taipei');
    for (const w of [hit, control]) strikeFromEverywhere(w, target);
    const damage = (w: World) => w.sim.advance(1)[0].strikes.reduce((a, x) => a + (x.owner === w.chn ? x.damage : 0), 0);
    expect(damage(hit)).toBeGreaterThan(damage(control));
  }, 30_000);

  it('without shells, guns keep only their dry-fire share and an army fights weaker', () => {
    const hit = world(), control = world();
    const r = hit.region('Taichung');
    for (const w of [hit, control]) {
      declareWar(w.s, w.g.owners.length, w.chn, w.twn);
      w.s.amount[equipCell(w.g, r, w.twn, EQUIP.artillery)] = 1000;
    }
    hit.s.ammo[hit.twn * MUNITIONS + MUNITION.shells] = 0;
    const strength = (w: World) => strengthOf(w.g, w.s, w.sim.params, r, w.twn, true);
    expect(strength(hit)).toBeLessThan(strength(control));
  });

  it('fired, run down the stock: heavy strikes empty China\'s missiles in weeks', () => {
    const w = world();
    const target = w.region('Taipei');
    strikeFromEverywhere(w, target);
    const start = w.s.amount[w.munition(w.chn, MUNITION.missiles)];
    const firstDay = w.sim.advance(1);
    const perDay = start - w.s.amount[w.munition(w.chn, MUNITION.missiles)];
    expect(firstDay[0].strikes.length).toBeGreaterThan(0);
    expect(start / perDay).toBeGreaterThan(14);
    expect(start / perDay).toBeLessThan(120);
  }, 30_000);
});
