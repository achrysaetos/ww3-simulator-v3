import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { declareWar, findPath, findSafePath } from '../src/engine/orders';
import { reservistsLeft } from '../src/engine/laws/convert';
import { distanceKm } from '../src/engine/laws/shared';
import { FORCE, KIND, SETTING, SETTINGS, STANCE, cell, debtYears, depthKm, gdp0, shareOf, seatHolder, peopleIn } from '../src/engine/world';
import { EQUIP_LIST } from '../src/engine/kit';
import { TALLY, forceTotal, formationsAt } from '../src/engine/formations';
import { raw, sites } from '../tools/data';
import { clearForces, kit, recount, setForce, setKit, forces as tallied } from '../tools/setup';

/** China's biggest air wing within range of a target: real bases, wherever the data puts them. */
function airBase(sim: Sim, target: number): number {
  const g = sim.world.geo, s = sim.world.state, chn = g.owners.findIndex((o) => o.iso === 'CHN');
  return g.regions.filter((r) => s.holder[r.id] === chn && distanceKm(g, r.id, target) <= sim.params.airRangeKm)
    .sort((a, b) => tallied(sim, b.id, chn, TALLY.airmen) - tallied(sim, a.id, chn, TALLY.airmen))[0].id;
}


function china(): { sim: Sim; chn: number; twn: number; id: (name: string) => number } {
  const sim = createSim(raw, sites);
  const g = sim.world.geo;
  const chn = g.owners.findIndex((o) => o.iso === 'CHN'), twn = g.owners.findIndex((o) => o.iso === 'TWN');
  sim.player = chn;
  return { sim, chn, twn, id: (name) => g.regions.find((r) => r.name === name)!.id };
}

const stance = (sim: Sim, a: number, b: number) => sim.world.state.stance[a * sim.world.geo.owners.length + b];

describe('a blockade', () => {
  it('closes most of Taiwan\'s trade within three weeks and starts a war', () => {
    const { sim, chn, twn, id } = china();
    for (const port of ['Quanzhou', 'Shanghai', 'Zhanjiang']) {
      expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, id(port), 'fleet'), coast: id('Kaohsiung') } }).ok).toBe(true);
    }
    expect(stance(sim, chn, twn)).toBe(STANCE.war);
    const reports = sim.advance(21);
    expect(reports[reports.length - 1].exportAccess[twn]).toBeLessThan(0.3);
  }, 30_000);

  it('drains Taiwan\'s gas: shippers will not run a mostly closed lane at double volume', () => {
    const { sim, chn, twn, id } = china();
    const g = sim.world.geo, s = sim.world.state;
    const energy = () => g.regions.reduce((a, r) => a + (s.holder[r.id] === twn && r.kind === 'land' ? s.amount[cell(r.id, KIND.gas)] : 0), 0);
    const e0 = energy();
    for (const port of ['Quanzhou', 'Shanghai', 'Zhanjiang']) sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, id(port), 'fleet'), coast: id('Kaohsiung') } });
    sim.advance(90);
    expect(energy() / e0).toBeLessThan(0.75);
  }, 60_000);
});

describe('peace', () => {
  it('needs both sides: an offer alone keeps the war', () => {
    const { sim, chn, twn, id } = china();
    sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, id('Quanzhou'), 'fleet'), coast: id('Kaohsiung') } });
    const offer = sim.order({ owner: chn, origin: 'will', act: { verb: 'peace', with: twn } });
    expect(offer.ok).toBe(true);
    expect(stance(sim, chn, twn)).toBe(STANCE.war);
    sim.order({ owner: twn, origin: 'will', act: { verb: 'peace', with: chn } });
    expect(stance(sim, chn, twn)).toBe(STANCE.peace);
  });
});

describe('an air strike', () => {
  it('destroys capacity where no forces stand, every day, until told otherwise', () => {
    const { sim, chn, id } = china();
    const target = id('Taichung'), s = sim.world.state;
    clearForces(sim, target);
    const cap0 = s.amount[cell(target, KIND.capacity)];
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', forms: sim.pick(chn, airBase(sim, target), 'air'), to: target } }).ok).toBe(true);
    sim.advance(10);
    expect(s.amount[cell(target, KIND.capacity)]).toBeLessThan(cap0 * 0.98);
    expect(sim.intents.some((i) => i.verb === 'strike' && i.status === 'striking')).toBe(true);
  }, 30_000);
});

describe('a landing', () => {
  it('ends one way or another within a month instead of fighting forever', () => {
    const { sim, chn, id } = china();
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, id('Quanzhou'), 'army'), to: id('Taipei') } }).ok).toBe(true);
    const reports = sim.advance(45);
    const stillFighting = reports.slice(-5).some((r) => r.battles.some((b) => g(sim).regions[b.region].name === 'Zhongli'));
    const landing = sim.intents.find((i) => i.owner === chn && i.origin === 'will')!;
    expect(stillFighting && landing.status === 'moving').toBe(false);
  }, 30_000);
});

const g = (sim: Sim) => sim.world.geo;

describe('occupation', () => {
  it('raises fighters for the home nation among people loyal to it who back its war, while the war lasts', () => {
    const { sim, chn, twn, id } = china();
    const s = sim.world.state, gg = sim.world.geo, r = id('Taichung');
    sim.order({ owner: chn, origin: 'will', act: { verb: 'peace', with: twn } });
    s.stance[chn * gg.owners.length + twn] = s.stance[twn * gg.owners.length + chn] = STANCE.war;
    for (let o = 0; o < gg.owners.length; o++) for (const f of [FORCE.troops, FORCE.ships, FORCE.planes]) setForce(sim, r, o, f, 0);
    s.holder[r] = chn;
    const twin = createSim(raw, sites, { habits: false });
    twin.world.state.amount.set(s.amount);
    twin.world.state.holder.set(s.holder);
    twin.world.state.stance.set(s.stance);
    twin.world.state.amount[cell(r, KIND.loyalty)] = 0;
    recount(twin);
    sim.advance(1);
    twin.advance(1);
    expect(tallied(sim, r, twn, TALLY.troops)).toBeGreaterThan(0);
    expect(tallied(twin, r, twn, TALLY.troops)).toBe(0);
  });

  it('frees a region its occupier has left without a garrison', () => {
    const { sim, chn, twn, id } = china();
    const s = sim.world.state, gg = sim.world.geo, r = id('Taichung');
    s.stance[chn * gg.owners.length + twn] = s.stance[twn * gg.owners.length + chn] = STANCE.war;
    for (let o = 0; o < gg.owners.length; o++) for (const f of [FORCE.troops, FORCE.ships, FORCE.planes]) setForce(sim, r, o, f, 0);
    s.holder[r] = chn;
    sim.advance(1);
    expect(s.holder[r]).toBe(chn);
    sim.advance(Math.ceil(depthKm(gg, r) / (sim.params.marchKmPerDay / sim.params.hostileGround)));
    expect(s.holder[r]).toBe(twn);
  });
});

describe('a gift', () => {
  it('hands the forces over on arrival and leaves the giver at peace', () => {
    const { sim, twn, id } = china();
    const g = sim.world.geo;
    const usa = g.owners.findIndex((o) => o.iso === 'USA');
    const base = g.regions.find((r) => tallied(sim, r.id, usa, TALLY.airmen) > 0)!.id;
    const sent = tallied(sim, base, usa, TALLY.airmen);
    const field = id('Taichung');
    const before = tallied(sim, field, twn, TALLY.airmen);
    expect(sim.order({ owner: usa, origin: 'will', act: { verb: 'give', forms: sim.pick(usa, base, 'air'), to: field } }).ok).toBe(true);
    sim.advance(10);
    expect(tallied(sim, field, twn, TALLY.airmen)).toBeCloseTo(before + sent, 0);
    expect(tallied(sim, field, usa, TALLY.airmen)).toBe(0);
    expect(stance(sim, usa, twn)).toBe(STANCE.peace);
  }, 30_000);

  it('flows from a partner at peace to a nation at war', () => {
    const { sim, chn, id } = china();
    const g = sim.world.geo;
    const usa = g.owners.findIndex((o) => o.iso === 'USA');
    sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, id('Quanzhou'), 'fleet'), coast: id('Kaohsiung') } });
    sim.advance(30);
    // Taiwan's own strikes on the blockade, flown on what US imagery shows it, cost it planes, so count what the gifts delivered.
    const delivered = sim.intents.filter((i) => i.owner === usa && i.verb === 'give' && i.status === 'arrived').reduce((a, i) => a + i.carry[FORCE.planes], 0);
    expect(delivered).toBeGreaterThan(0);
    expect(stance(sim, usa, chn)).not.toBe(STANCE.war);
  }, 30_000);
});

describe('people under fire', () => {
  it('flee a fought-over region toward their own nation, but not all of them', () => {
    const { sim, chn, id } = china();
    const s = sim.world.state, gg = sim.world.geo, r = id('Zhongli'), twn = gg.owners.findIndex((o) => o.iso === 'TWN');
    // A landed force as strong as the defenders, so the region stays fought over.
    declareWar(s, gg.owners.length, chn, twn);
    setForce(sim, r, chn, FORCE.troops, 3 * tallied(sim, r, twn, TALLY.troops));
    for (const e of EQUIP_LIST) setKit(sim, r, chn, e, 3 * kit(sim, r, twn, e));
    sim.advance(120);
    const left = peopleIn(s, r) / gg.regions[r].people0;
    expect(left).toBeLessThan(0.9);
    expect(left).toBeGreaterThan(0.25);
  }, 30_000);
});

describe('a war budget', () => {
  it('raises new forces at home, no faster than a nation can train them', () => {
    const { sim, chn } = china();
    const gg = sim.world.geo, s = sim.world.state;
    s.amount[cell(seatHolder(gg, chn), KIND.reservists)] = 0;
    const forces = () => gg.regions.reduce((a, r) => a + forceTotal(sim.tally, gg.owners.length, r.id, chn), 0);
    const start = forces();
    const base = gg.owners[chn].facts.militaryUsd!.value / 365;
    sim.order({ owner: chn, origin: 'will', act: { verb: 'change', setting: SETTING.militaryBudget, value: base * 3 } });
    sim.advance(30);
    const grown = forces() / start - 1;
    expect(grown).toBeGreaterThan(0.01);
    expect(grown).toBeLessThan(30 * 0.001 * 1.05);
  }, 30_000);

  it('calls up reservists first, as many as the budget pays for', () => {
    const { sim, twn } = china();
    sim.player = twn;
    const gg = sim.world.geo, s = sim.world.state, pool = cell(seatHolder(gg, twn), KIND.reservists);
    const troops = () => gg.regions.reduce((a, r) => a + tallied(sim, r.id, twn, TALLY.troops), 0);
    const start = troops(), reservists = s.amount[pool];
    const base = gg.owners[twn].facts.militaryUsd!.value / 365;
    sim.order({ owner: twn, origin: 'will', act: { verb: 'change', setting: SETTING.militaryBudget, value: base * 2 } });
    sim.advance(30);
    const called = reservists - s.amount[pool];
    expect(called).toBeCloseTo((30 * base) / sim.params.reservistCostUsd, -3);
    expect(troops() - start).toBeCloseTo(called, -3);
  }, 30_000);

  it('raises nothing at the peacetime budget', () => {
    const { sim, chn } = china();
    const gg = sim.world.geo;
    const forces = () => gg.regions.reduce((a, r) => a + forceTotal(sim.tally, gg.owners.length, r.id, chn), 0);
    const start = forces();
    sim.advance(30);
    expect(forces()).toBeCloseTo(start, 0);
  }, 30_000);
});

describe('a gift in flight', () => {
  it('stays with the giver when the place changes hands before it lands', () => {
    const { sim, chn, id } = china();
    const g = sim.world.geo, s = sim.world.state;
    const jpn = g.owners.findIndex((o) => o.iso === 'JPN');
    const base = g.regions.find((r) => g.homeOwner[r.id] === jpn && tallied(sim, r.id, jpn, TALLY.airmen) > 0)!.id;
    const field = id('Taichung');
    const gift = sim.order({ owner: jpn, origin: 'will', act: { verb: 'give', forms: sim.pick(jpn, base, 'air'), to: field } });
    expect(gift.ok).toBe(true);
    s.holder[field] = chn;
    sim.advance(10);
    const it = sim.intents.find((i) => i.verb === 'give')!;
    expect(it.status).toBe('impossible');
    expect(tallied(sim, field, chn, TALLY.airmen)).toBe(0);
  }, 30_000);
});

describe('a fleet', () => {
  it('never sails across land on its way', () => {
    const { sim } = china();
    const g = sim.world.geo, s = sim.world.state;
    const fleets = g.regions.filter((r) => r.kind === 'land' && g.owners.some((_, o) => tallied(sim, r.id, o, TALLY.sailors) > 0));
    const ports = g.regions.filter((r) => r.kind === 'land' && r.ports > 0);
    let checked = 0;
    for (const from of fleets) {
      const o = g.owners.findIndex((_, x) => tallied(sim, from.id, x, TALLY.sailors) > 0);
      for (const to of ports.slice(0, 40)) {
        const path = findPath(g, s, sim.tally, o, from.id, to.id, 'fleet');
        if (!path) continue;
        checked++;
        expect(path.slice(1, -1).every((r) => g.regions[r].kind === 'sea')).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(50);
  }, 30_000);
});

describe('an occupied city', () => {
  function occupy() {
    const { sim, chn, twn, id } = china();
    const g = sim.world.geo, s = sim.world.state, r = id('Taichung');
    sim.player = -1;
    s.stance[chn * g.owners.length + twn] = s.stance[twn * g.owners.length + chn] = STANCE.war;
    setForce(sim, r, chn, FORCE.troops, 40_000);
    s.holder[r] = chn;
    return { sim, chn, twn, id, g, s, r };
  }

  it('is marched around, not through, when there is a way around', () => {
    const { sim, twn, id, g, s, r } = occupy();
    const path = findSafePath(g, s, sim.tally, twn, id('Chiayi'), id('Zhubei'), 'army');
    expect(path).not.toBeNull();
    expect(path).not.toContain(r);
  });

  it('is retaken by the formations around it on counter when they gather the odds', () => {
    const { sim, g, s, r, chn, twn } = occupy();
    setForce(sim, r, chn, FORCE.troops, 8_000);
    const f = s.forms, around: { slot: number; gen: number }[] = [];
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], n = l.a === r ? l.b : l.a;
      if (l.kind === 'land' && s.holder[n] === twn) for (const i of formationsAt(f, n, twn, [FORCE.troops])) around.push({ slot: i, gen: f.gen[i] });
    }
    expect(sim.order({ owner: twn, origin: 'will', act: { verb: 'posture', forms: around, posture: 'counter' } }).ok).toBe(true);
    let captured: { order: number } | undefined;
    for (let d = 0; d < 60 && !captured; d++) captured = sim.advance(1)[0].captures.find((c) => c.region === r && c.to === twn);
    expect(s.holder[r]).toBe(twn);
    const by = sim.intents.find((it) => it.id === captured?.order);
    expect(by).toMatchObject({ owner: twn, origin: 'posture', verb: 'take' });
  }, 30_000);

  it('gathers troops at its edges even with an enemy fleet offshore, as those in it fall back there', () => {
    const { sim, chn, twn, id, g, s, r } = occupy();
    sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, id('Quanzhou'), 'fleet'), coast: r } });
    const edges: number[] = [];
    for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
      const l = g.links[g.adjLink[k]], n = l.a === r ? l.b : l.a;
      if (g.regions[n].kind === 'land' && s.holder[n] === twn) edges.push(n);
    }
    const troops = () => edges.reduce((a, n) => a + tallied(sim, n, twn, TALLY.troops), 0);
    const before = troops();
    sim.advance(30);
    expect(troops()).toBeGreaterThan(1.5 * before);
  }, 30_000);
});

describe('the treasury', () => {
  const taipeiBacking = (sim: Sim) => shareOf(sim.world.state, sim.world.geo.regions.find((r) => r.name === 'Taipei')!.id, KIND.backing);
  const money = (sim: Sim, o: number) => sim.world.state.amount[cell(seatHolder(sim.world.geo, o), KIND.money)];

  it('makes debt cost interest and, past what lenders take, sours the public', () => {
    const calm = china(), owing = china();
    const debt = -0.6 * gdp0(owing.sim.world.geo, owing.twn);
    owing.sim.world.state.amount[cell(seatHolder(owing.sim.world.geo, owing.twn), KIND.money)] = debt;
    calm.sim.advance(60);
    owing.sim.advance(60);
    expect(money(owing.sim, owing.twn)).toBeLessThan(debt);
    expect(taipeiBacking(owing.sim)).toBeLessThan(taipeiBacking(calm.sim) - 0.05);
  }, 30_000);

  it('pays to rebuild what was destroyed', () => {
    const calm = china(), struck = china();
    const g = struck.sim.world.geo, taipei = struck.id('Taipei');
    const half = 0.5 * struck.sim.world.state.amount[cell(taipei, KIND.capacity)];
    struck.sim.world.state.amount[cell(taipei, KIND.capacity)] -= half;
    struck.sim.world.state.amount[cell(taipei, KIND.wrecked)] += half;
    calm.sim.advance(10);
    struck.sim.advance(10);
    const lostRevenue = 10 * 0.5 * g.regions[taipei].output0 * g.revenueShare[struck.twn];
    // Lost taxes, a little more for the workers away rebuilding, plus the public share of rebuilding as
    // fast as a fifth of Taipei's workers can at three years of output: about 1.2 + 1.3.
    const ratio = (money(calm.sim, calm.twn) - money(struck.sim, struck.twn)) / lostRevenue;
    expect(ratio).toBeGreaterThan(2);
    expect(ratio).toBeLessThan(3.5);
  });

  it('keeps no books for a nation modelled only in part', () => {
    const { sim } = china();
    const g = sim.world.geo, rus = g.owners.findIndex((o) => o.iso === 'RUS');
    sim.world.state.amount[cell(seatHolder(g, rus), KIND.money)] = -gdp0(g, rus);
    expect(debtYears(g, sim.world.state, rus)).toBe(0);
  });

  it('leaves the player\'s war budget to the player', () => {
    const { sim, chn, id } = china();
    sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, id('Quanzhou'), 'fleet'), coast: id('Kaohsiung') } });
    const base = (sim.world.geo.owners[chn].facts.militaryUsd?.value ?? 0) / 365;
    sim.order({ owner: chn, origin: 'will', act: { verb: 'change', setting: SETTING.militaryBudget, value: 3 * base } });
    sim.advance(14);
    expect(sim.world.state.setting[chn * SETTINGS + SETTING.militaryBudget]).toBeCloseTo(3 * base);
  }, 30_000);

  it('collects more from higher taxes, at a cost in backing for the government', () => {
    const calm = china(), taxed = china();
    const s = taxed.sim.world.state;
    taxed.sim.order({ owner: taxed.twn, origin: 'will', act: { verb: 'change', setting: SETTING.taxRate, value: 2 * s.setting[taxed.twn * SETTINGS + SETTING.taxRate] } });
    calm.sim.advance(60);
    taxed.sim.advance(60);
    expect(money(taxed.sim, taxed.twn)).toBeGreaterThan(money(calm.sim, calm.twn));
    expect(taipeiBacking(taxed.sim)).toBeLessThan(taipeiBacking(calm.sim) - 0.05);
  }, 30_000);
});

describe('a blockade by many fleets', () => {
  it('sends its fleets mostly whole, one zone each, and still covers every zone', () => {
    const { sim, chn, id } = china();
    const forms = ['Shanghai', 'Ningbo', 'Zhanjiang', 'Sanya', 'Quanzhou'].flatMap((p) => sim.pick(chn, id(p), 'fleet'));
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms, coast: id('Kaohsiung') } });
    if (!res.ok) throw new Error(res.reason);
    const zones = Number(/from (\d+) sea zones/.exec(res.note)![1]);
    sim.advance(1);
    const moves = sim.intents.filter((it) => it.status === 'moving' && it.owner === chn);
    const slots = new Set(moves.flatMap((it) => it.forms));
    expect(forms.length).toBeGreaterThan(zones);
    expect(new Set(moves.map((it) => it.path[it.path.length - 1])).size).toBe(zones);
    expect(slots.size).toBeLessThan(2 * forms.length);
  }, 30_000);
});

describe('a second order for the same forces', () => {
  it('redirects them instead of splitting them between two orders', () => {
    const { sim, chn, id } = china();
    const forms = sim.pick(chn, id('Quanzhou'), 'army');
    const first = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms, to: id('Taichung') } });
    const second = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms, to: id('Taipei') } });
    if (!first.ok || !second.ok) throw new Error('both orders should be accepted');
    expect(first.intent?.status).toBe('cancelled');
    expect(second.intent?.status).toBe('moving');
    expect(second.note).toBe('redirected from Taichung');
  });
});

describe('a strike', () => {
  it('is flown by the wings it names: a second strike by one wing replaces its first, and another wing at the base flies on', () => {
    const { sim, chn, twn, id } = china();
    const g = sim.world.geo, f = sim.world.state.forms, base = id('Zhangpingxian');
    const [one, two] = formationsAt(f, base, chn, [FORCE.planes]);
    const wing = (i: number, people?: number) => [{ slot: i, gen: f.gen[i], ...(people === undefined ? {} : { people }) }];
    const [x, y] = g.sites.filter((t) => t.kind === 'airbase' && sim.world.state.holder[t.region] === twn).slice(0, 2);
    const strike = (forms: ReturnType<typeof wing>, t: typeof x) => sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', forms, to: t.region, site: t.id } });
    const first = strike(wing(one), x), second = strike(wing(one), y), other = strike(wing(two), x);
    if (!first.ok || !second.ok || !other.ok) throw new Error('every strike should be accepted');
    expect(first.intent?.status).toBe('cancelled');
    expect(second.note).toBe(`redirected from ${x.name}`);
    expect(second.intent?.status).toBe('striking');
    expect(other.intent?.forms).toEqual([two]);
    expect(other.note).toBe('');
    const planes = second.intent!.carry[FORCE.planes];
    const half = strike(wing(one, planes / 2), x);
    if (!half.ok) throw new Error('half the wing should strike');
    expect(half.note).toBe('');
    expect(second.intent?.status).toBe('striking');
    expect(second.intent!.carry[FORCE.planes]).toBeCloseTo(planes / 2);
    expect(other.intent?.status).toBe('striking');
  });
});

describe('trade', () => {
  const lost = (sim: Sim, o: number) => sim.report().marketsLost[o];
  const share = (sim: Sim, a: number, b: number) => sim.world.geo.tradeShare[a * sim.world.geo.owners.length + b];

  it('stops between nations at war', () => {
    const { sim, chn, twn } = china();
    declareWar(sim.world.state, sim.world.geo.owners.length, chn, twn);
    sim.advance(1);
    expect(share(sim, twn, chn)).toBeGreaterThan(0.3);
    expect(lost(sim, twn)).toBeCloseTo(share(sim, twn, chn));
  });

  it('stops both ways when one nation stops trading with another', () => {
    const { sim, chn } = china();
    const jpn = sim.world.geo.owners.findIndex((o) => o.iso === 'JPN');
    const res = sim.order({ owner: jpn, origin: 'will', act: { verb: 'trade', with: chn, open: false } });
    expect(res.ok).toBe(true);
    sim.advance(1);
    expect(lost(sim, jpn)).toBeCloseTo(share(sim, jpn, chn));
    expect(lost(sim, chn)).toBeCloseTo(share(sim, chn, jpn));
    sim.order({ owner: jpn, origin: 'will', act: { verb: 'trade', with: chn, open: true } });
    sim.advance(1);
    expect(lost(sim, jpn)).toBe(0);
  });

  it('is cut with an attacker by the victim\'s partners and their allies, and only while the war lasts', () => {
    const { sim, chn, twn } = china();
    const g = sim.world.geo, O = g.owners.length, s = sim.world.state;
    const usa = g.owners.findIndex((o) => o.iso === 'USA'), jpn = g.owners.findIndex((o) => o.iso === 'JPN');
    declareWar(s, O, chn, twn);
    sim.advance(14);
    expect(s.embargo[usa * O + chn]).toBe(1);
    expect(s.embargo[jpn * O + chn]).toBe(1);
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.peace;
    sim.advance(14);
    expect(s.embargo[usa * O + chn]).toBe(0);
    expect(s.embargo[jpn * O + chn]).toBe(0);
  }, 30_000);
});

describe('politics', () => {
  const iso = (sim: Sim, code: string) => sim.world.geo.owners.findIndex((o) => o.iso === code);

  it('holds an election on its real date, and a government the public has turned on loses it', () => {
    for (const [swing, kind] of [[0.1, 'held'], [-1, 'lost']] as const) {
      const sim = createSim(raw, sites, { params: { electionSwing: swing } });
      const jpn = iso(sim, 'JPN');
      const events = sim.advance(201).flatMap((rep, day) => rep.politics.map((e) => ({ ...e, day })));
      expect(events).toEqual([{ owner: jpn, kind, day: 200 }]);
      expect(sim.world.state.nextElection[jpn]).toBe(200 + 1096);
    }
  }, 30_000);

  it('brings down a government its people stay turned against; the new one offers peace, even for the player, but never accepts for them', () => {
    const run = (collapseLine: number) => {
      const sim = createSim(raw, sites, { params: { collapseLine, collapseDays: 10 } });
      const g = sim.world.geo, O = g.owners.length, s = sim.world.state;
      const chn = iso(sim, 'CHN'), twn = iso(sim, 'TWN');
      sim.player = twn;
      const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
      for (const port of ['Quanzhou', 'Shanghai', 'Zhanjiang']) sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, id(port), 'fleet'), coast: id('Kaohsiung') } });
      // Read the table a few days after the fall: later, war with the US can bring China's government down too.
      let toppled = false;
      for (let d = 0; d < 40 && !toppled; d++) toppled = sim.advance(1)[0].politics.some((e) => e.owner === twn && e.kind === 'toppled');
      if (toppled) sim.advance(3);
      return { toppled, offered: s.offers[twn * O + chn] === 1, peaceOnTable: s.offers[twn * O + chn] + s.offers[chn * O + twn] > 0, war: s.stance[twn * O + chn] === STANCE.war };
    };
    expect(run(0)).toMatchObject({ toppled: false, offered: false, war: true });
    expect(run(0.55)).toMatchObject({ toppled: true, peaceOnTable: true, war: true });
  }, 60_000);
});

describe('reservists and sanctions, by who started it', () => {
  const iso = (sim: Sim, code: string) => sim.world.geo.owners.findIndex((o) => o.iso === code);

  it('call up every reservist the nation can arm within callUpDays when money is no object, and no more', () => {
    const sim = createSim(raw, sites, { params: { reservistCostUsd: 1 } });
    const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
    const twn = iso(sim, 'TWN'), chn = iso(sim, 'CHN');
    sim.player = twn;
    declareWar(s, O, chn, twn);
    s.setting[twn * SETTINGS + SETTING.militaryBudget] *= 4;
    const paper = s.amount[cell(seatHolder(g, twn), KIND.reservists)];
    expect(reservistsLeft(g, s, sim.params, twn)).toBeCloseTo(sim.params.reserveKit * paper, -1);
    sim.advance(sim.params.callUpDays + 5);
    expect(reservistsLeft(g, s, sim.params, twn)).toBeLessThan(1);
    expect(s.amount[cell(seatHolder(g, twn), KIND.reservists)]).toBeCloseTo((1 - sim.params.reserveKit) * paper, -1);
  }, 30_000);

  it('do not sanction the victim when the partner is the one who attacked', () => {
    const sim = createSim(raw, sites);
    const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
    const twn = iso(sim, 'TWN'), chn = iso(sim, 'CHN'), usa = iso(sim, 'USA');
    sim.player = twn;
    declareWar(s, O, twn, chn);
    sim.advance(14);
    expect(s.embargo[usa * O + chn]).toBe(0);
  }, 30_000);
});

describe('supply', () => {
  it('keeps a force on its own ground ready and lets one out of reach of friendly ground run down', () => {
    const { sim, twn, id } = china();
    const g = sim.world.geo, O = g.owners.length;
    const home = id('Taipei'), away = id('Changsha');
    setForce(sim, away, twn, FORCE.troops, 5000);
    const reports = sim.advance(60);
    expect(reports[59].supplied[home * O + twn]).toBe(1);
    expect(reports[59].supplied[away * O + twn]).toBe(sim.params.forage);
    expect(sim.tally.readiness[away * O + twn]).toBeLessThan(0.4);
    expect(sim.tally.readiness[home * O + twn]).toBeGreaterThan(0.8);
  }, 30_000);
});

describe('people in uniform', () => {
  it('come out of the working-age civilians of the regions they join in, so a call-up leaves the nation\'s people unchanged', () => {
    const count = (raise: boolean) => {
      const sim = createSim(raw, sites, { habits: false });
      const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
      const twn = g.owners.findIndex((o) => o.iso === 'TWN'), chn = g.owners.findIndex((o) => o.iso === 'CHN');
      declareWar(s, O, chn, twn);
      if (raise) s.setting[twn * SETTINGS + SETTING.militaryBudget] *= 4;
      sim.advance(30);
      let working = 0, forces = 0;
      for (const r of g.regions) {
        if (g.homeOwner[r.id] === twn) working += s.amount[cell(r.id, KIND.working)];
        for (const k of [TALLY.troops, TALLY.sailors, TALLY.airmen]) forces += tallied(sim, r.id, twn, k);
      }
      return { working, forces };
    };
    const calm = count(false), raised = count(true);
    const joined = raised.forces - calm.forces;
    expect(joined).toBeGreaterThan(10_000);
    expect(calm.working - raised.working).toBeCloseTo(joined, -3);
  }, 30_000);
});
