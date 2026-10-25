import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { throughput } from '../src/engine/laws/contest';
import { SITE_KINDS, kmToPoint } from '../src/engine/sites';
import { why, whyOutput } from '../src/engine/why';
import { FORCE, GOOD, GOODS, KIND, cell, forceCell, seatHolder, siteCell, type SiteKind } from '../src/engine/world';
import type { Params } from '../src/engine/rules';
import { raw, sites } from '../tools/data';

/** A world with no habits, so the only difference between twins is what a test does to one of them. */
function world(params: Partial<Params> = {}) {
  const sim = createSim(raw, sites, { habits: false, params });
  const g = sim.world.geo, s = sim.world.state;
  const own = (iso: string) => g.owners.findIndex((o) => o.iso === iso);
  return {
    sim, g, s, chn: own('CHN'), twn: own('TWN'),
    region: (name: string) => g.regions.find((r) => r.name === name)!.id,
    site: (name: string) => g.sites.find((x) => x.name === name)!,
    sitesOf: (iso: string, kind: SiteKind) => g.sites.filter((x) => x.kind === kind && s.holder[x.region] === own(iso)),
    wreck: (id: number) => { s.amount[siteCell(g, id)] = 0; },
    condition: (id: number) => s.amount[siteCell(g, id)],
  };
}

/** Every Chinese air base within range of a site strikes it. */
function strikeFromEverywhere(w: ReturnType<typeof world>, siteId: number) {
  const { sim, g, s, chn } = w, site = g.sites[siteId];
  for (const r of g.regions) {
    if (s.holder[r.id] !== chn || s.amount[forceCell(g, r.id, chn, FORCE.planes)] <= 0) continue;
    if (kmToPoint(g, r.id, site.lon, site.lat) > sim.params.airRangeKm) continue;
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', from: r.id, to: site.region, site: siteId } }).ok).toBe(true);
  }
}

const outputOf = (w: ReturnType<typeof world>, o: number) =>
  w.g.regions.reduce((a, r) => a + (w.s.holder[r.id] === o ? w.sim.report().output[r.id] : 0), 0);

describe('a power plant', () => {
  it('wrecked by strikes, cuts output across its supply network, and the output why-chain names it', () => {
    const hit = world(), control = world({ powerDependence: 0 });
    const plant = hit.site('Taizhong Taichung').id;
    strikeFromEverywhere(hit, plant);
    strikeFromEverywhere(control, plant);
    hit.sim.advance(10);
    control.sim.advance(10);
    expect(hit.condition(plant)).toBe(0);
    const taipei = hit.region('Taipei');
    expect(hit.sim.report().output[taipei] / control.sim.report().output[taipei]).toBeLessThan(0.93);
    expect(outputOf(hit, hit.twn) / outputOf(control, control.twn)).toBeLessThan(0.93);
    const steps = (sim: Sim, f: typeof why | typeof whyOutput, at: number) => f(sim.world, sim.params, sim.causes, sim.report(), sim.intents, at).map((x) => x.text).join(' ');
    expect(steps(hit.sim, whyOutput, taipei)).toContain('Taizhong Taichung');
    expect(steps(hit.sim, why, siteCell(hit.g, plant))).toMatch(/China ordered an air strike on Taizhong Taichung/);
  }, 60_000);
});

describe('repairs', () => {
  it('restore a wrecked site over months, paid from the treasury', () => {
    const hit = world(), control = world(), still = world({ repairPerDay: 0 });
    const base = hit.site('Zuoying, Kaohsiung');
    for (const w of [hit, still]) w.wreck(base.id);
    for (const w of [hit, control, still]) w.sim.advance(60);
    expect(hit.condition(base.id)).toBeCloseTo(60 * hit.sim.params.repairPerDay, 9);
    expect(still.condition(base.id)).toBe(0);
    const treasury = (w: ReturnType<typeof world>) => w.s.amount[cell(seatHolder(w.g, w.twn), KIND.money)];
    const cost = 60 * hit.sim.params.repairPerDay * base.size * SITE_KINDS.navalbase.repairUsd.value;
    expect(treasury(control) - treasury(hit)).toBeCloseTo(cost, -3);
  }, 60_000);
});

describe('a port', () => {
  it('wrecked, closes the sea lanes that end there and slows landings through it', () => {
    const hit = world(), control = world();
    const kaohsiung = hit.region('Kaohsiung');
    hit.wreck(hit.site('Kao-Hsiung').id);
    hit.sim.advance(1);
    control.sim.advance(1);
    const lanes = hit.g.lanes.filter((l) => l.to === kaohsiung);
    expect(lanes.length).toBeGreaterThan(0);
    for (const l of lanes) {
      expect(hit.sim.report().laneOpen[l.id]).toBe(0);
      expect(control.sim.report().laneOpen[l.id]).toBe(1);
    }
    const coast = hit.g.links.findIndex((l) => l.kind === 'coast' && (l.a === kaohsiung || l.b === kaohsiung));
    expect(throughput(hit.g, hit.s, hit.sim.params, coast)).toBeLessThan(throughput(control.g, control.s, control.sim.params, coast));
  }, 30_000);
});

describe('refineries', () => {
  it('wrecked, stop turning crude into fuel: the nation stops buying crude and its fuel runs down', () => {
    const hit = world(), control = world();
    for (const r of hit.sitesOf('TWN', 'refinery')) hit.wreck(r.id);
    const crudeIn = (w: ReturnType<typeof world>) => w.sim.advance(10).reduce((a, rep) => a + rep.imports[w.twn * GOODS + GOOD.crude], 0);
    expect(crudeIn(hit)).toBeLessThan(0.5 * crudeIn(control));
    const fuel = (w: ReturnType<typeof world>) => w.g.regions.reduce((a, r) => a + (w.s.holder[r.id] === w.twn ? w.s.amount[cell(r.id, KIND.fuel)] : 0), 0);
    expect(fuel(hit)).toBeLessThan(fuel(control));
  }, 30_000);
});

describe('air bases', () => {
  it('launch the sorties: a wing whose bases are wrecked does no damage', () => {
    const hit = world(), control = world();
    const target = hit.region('Taichung');
    const base = hit.g.regions.filter((r) => hit.s.holder[r.id] === hit.chn && kmToPoint(hit.g, r.id, r.lon, r.lat) >= 0 && hit.g.siteStart[r.id + 1] > hit.g.siteStart[r.id])
      .filter((r) => kmToPoint(hit.g, r.id, hit.g.regions[target].lon, hit.g.regions[target].lat) <= hit.sim.params.airRangeKm)
      .sort((a, b) => hit.s.amount[forceCell(hit.g, b.id, hit.chn, FORCE.planes)] - hit.s.amount[forceCell(hit.g, a.id, hit.chn, FORCE.planes)])[0].id;
    for (const id of hit.g.sites.filter((x) => x.region === base && x.kind === 'airbase').map((x) => x.id)) hit.wreck(id);
    for (const w of [hit, control]) {
      expect(w.sim.order({ owner: w.chn, origin: 'will', act: { verb: 'strike', from: base, to: target } }).ok).toBe(true);
      w.sim.advance(2);
    }
    const damage = (w: ReturnType<typeof world>) => w.sim.report().strikes.reduce((a, x) => a + (x.from === base ? x.damage : 0), 0);
    expect(damage(control)).toBeGreaterThan(0);
    // Repairs since yesterday's wreck let it fly a sliver of its sorties.
    expect(damage(hit)).toBeLessThan(0.01 * damage(control));
  }, 30_000);

  it('struck, lose planes caught on the ground', () => {
    const hit = world(), control = world({ planesOnGround: 0 });
    const field = hit.site('Taichung International Airport / Ching Chuang Kang Air Base');
    for (const w of [hit, control]) {
      strikeFromEverywhere(w, field.id);
      w.sim.advance(5);
    }
    const planes = (w: ReturnType<typeof world>) => w.s.amount[forceCell(w.g, field.region, w.twn, FORCE.planes)];
    expect(planes(hit)).toBeLessThan(0.95 * planes(control));
  }, 60_000);
});

describe('naval bases', () => {
  it('wrecked, keep a navy\'s ships from recovering their readiness', () => {
    const hit = world(), control = world();
    for (const b of hit.sitesOf('CHN', 'navalbase')) hit.wreck(b.id);
    hit.sim.advance(40);
    control.sim.advance(40);
    const qingdao = hit.region('Qingdao'), i = qingdao * hit.g.owners.length + hit.chn;
    expect(hit.s.readiness[i]).toBeLessThan(control.s.readiness[i] - 0.05);
  }, 60_000);
});

describe('a strike order on a site', () => {
  it('is refused when malformed, mismatched, on your own ground or out of range', () => {
    const w = world();
    const plant = w.site('Taizhong Taichung');
    const quanzhou = w.region('Quanzhou'), harbin = w.region('Harbin');
    const order = (act: { from: number; to: number; site: number }, owner = w.chn) => w.sim.order({ owner, origin: 'will', act: { verb: 'strike', ...act } });
    expect(order({ from: quanzhou, to: plant.region, site: 99_999 })).toEqual({ ok: false, reason: 'no such site' });
    expect(order({ from: quanzhou, to: quanzhou, site: plant.id })).toEqual({ ok: false, reason: 'that site is not in that place' });
    const mine = w.sitesOf('CHN', 'power').find((x) => x.region === quanzhou)!;
    expect(order({ from: quanzhou, to: mine.region, site: mine.id })).toEqual({ ok: false, reason: 'it is your own' });
    expect(order({ from: harbin, to: plant.region, site: plant.id })).toEqual({ ok: false, reason: 'the target is out of range of that air base' });
  });
});
