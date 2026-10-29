import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { COMMIT, FORCE, FORM, MAX_FORMATIONS, STANCE, formCell, siteCell } from '../src/engine/world';
import { TALLY, firesSalvos, formationName, formationsAt, heldBy } from '../src/engine/formations';
import { condition, restOf } from '../src/engine/sites';
import { distanceKm } from '../src/engine/laws/shared';
import { raw, sites } from '../tools/data';
import { SCENARIOS, coverSeas } from '../tools/scenario';
import { forces } from '../tools/setup';

function game() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  return { sim, g, s, O, o, id, chn: o('CHN'), twn: o('TWN') };
}

/** The month of strike-taiwan as China, day by day: aircraft, casualties, and the target districts' batteries. */
function strikeMonth(days = 30) {
  const { sim, g, s, chn, twn } = game();
  sim.player = chn;
  SCENARIOS['strike-taiwan'].setup(sim);
  const targets = new Set(sim.intents.filter((i) => i.verb === 'fly').map((i) => i.path[1]));
  const batteries = () => {
    let x = 0;
    for (let i = 0; i < MAX_FORMATIONS; i++) {
      if (s.forms.alive[i] && s.forms.owner[i] === twn && targets.has(s.forms.region[i]) && s.amount[formCell(g, i, FORM.airDefence)] > 0) x += s.amount[formCell(g, i, FORM.interceptors)];
    }
    return x;
  };
  const day = (cas: number) => ({ chn: heldBy(g, s, chn, FORM.aircraft), twn: heldBy(g, s, twn, FORM.aircraft), batteries: batteries(), cas });
  const out = [day(0)];
  let cas = 0;
  const flown: number[] = [];
  for (let d = 1; d <= days; d++) {
    const [rep] = sim.advance(1);
    cas += rep.casualties[chn];
    const mine = rep.strikes.filter((x) => x.owner === chn);
    flown.push(mine.reduce((a, x) => a + x.planes, 0));
    out.push(day(cas));
  }
  return { days: out, flown };
}

describe('the air war', () => {
  const month = strikeMonth();
  const lost = (k: 'chn' | 'twn') => month.days[0][k] - month.days[month.days.length - 1][k];

  // Catches strength counted in people: a wing with more ground crew must not fight harder.
  it('counts a plane as a plane: a wing with ten times the people per aircraft loses the same aircraft and does the same damage', () => {
    const play = (crew: number) => {
      const { sim, g, s, O, chn, twn, id } = game();
      s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
      const target = id('Taichung');
      const base = g.regions.filter((r) => s.holder[r.id] === chn && forces(sim, r.id, chn, TALLY.aircraft) > 0 && distanceKm(g, r.id, target) <= sim.params.airRangeKm)
        .sort((a, b) => forces(sim, b.id, chn, TALLY.aircraft) - forces(sim, a.id, chn, TALLY.aircraft))[0].id;
      for (const i of formationsAt(s.forms, base, chn, [FORCE.planes])) s.amount[formCell(g, i, FORM.people)] = crew * s.amount[formCell(g, i, FORM.aircraft)];
      sim.player = chn;
      expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, base, 'air'), to: target } }).ok).toBe(true);
      const before = forces(sim, base, chn, TALLY.aircraft);
      const [rep] = sim.advance(1);
      return { lost: before - forces(sim, base, chn, TALLY.aircraft), damage: rep.strikes[0].damage };
    };
    const lean = play(20), heavy = play(200);
    expect(lean.lost).toBeGreaterThan(0);
    expect(heavy.lost).toBeCloseTo(lean.lost, 6);
    expect(heavy.damage).toBeCloseTo(lean.damage, 6);
  }, 60_000);

  // Catches a lost plane killing its whole ground crew.
  it('loses aircrew with the planes it loses, not ground crews: at most 3 dead per aircraft lost in a month of strikes on Taiwan', () => {
    expect(lost('chn')).toBeGreaterThan(0);
    expect(month.days[month.days.length - 1].cas).toBeLessThanOrEqual(3 * lost('chn'));
  });

  // Catches defending fighters that never die.
  it('bleeds the defenders too: Taiwan loses at least a fifth of the aircraft China loses over its cities', () => {
    expect(lost('twn')).toBeGreaterThanOrEqual(lost('chn') / 5);
  });

  // Catches batteries that never run dry, or that empty in an hour.
  it('empties the target districts\' batteries in days, not hours or months', () => {
    const start = month.days[0].batteries;
    const dry = month.days.findIndex((d) => d.batteries < 0.1 * start);
    expect(start).toBeGreaterThan(0);
    expect(dry).toBeGreaterThanOrEqual(1);
    expect(dry).toBeLessThanOrEqual(15);
  });

  // Anchors (sourced): Desert Storm about 0.03% of sorties lost, Linebacker II about 2%. Against Taiwan's integrated defence the upper half is plausible.
  it('loses between 0.1% and 5% of the aircraft it flies a day in the first week', () => {
    for (let d = 1; d <= 7; d++) {
      const rate = (month.days[d - 1].chn - month.days[d].chn) / month.flown[d - 1];
      expect(rate, `day ${d}`).toBeGreaterThanOrEqual(0.001);
      expect(rate, `day ${d}`).toBeLessThanOrEqual(0.05);
    }
  });

  // Catches air defence that does nothing or everything (AGENTS: air defence alone halves casualties).
  it('lets launchers with interceptors cut the first day of strike-taiwan on Taipei to between a quarter and two thirds of what it does against empty ones', () => {
    const raid = (empty: boolean) => {
      const { sim, g, s, chn, twn, id } = game();
      if (empty) for (let i = 0; i < MAX_FORMATIONS; i++) if (s.forms.alive[i] && s.forms.owner[i] === twn) s.amount[formCell(g, i, FORM.interceptors)] = 0;
      sim.player = chn;
      SCENARIOS['strike-taiwan'].setup(sim);
      return sim.advance(1)[0].strikes.filter((x) => x.to === id('Taipei')).reduce((a, x) => a + x.damage, 0);
    };
    const full = raid(false), empty = raid(true);
    expect(full / empty).toBeGreaterThanOrEqual(0.25);
    expect(full / empty).toBeLessThanOrEqual(2 / 3);
  }, 60_000);

  // Catches a wing that strikes and still covers its base.
  it('takes a wing out on a strike off its base\'s cover: a Taiwanese raid on that base meets less', () => {
    const play = (away: boolean) => {
      const { sim, g, s, O, chn, twn, id } = game();
      s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
      const from = g.regions.filter((r) => s.holder[r.id] === twn && forces(sim, r.id, twn, TALLY.aircraft) > 0)
        .sort((a, b) => forces(sim, b.id, twn, TALLY.aircraft) - forces(sim, a.id, twn, TALLY.aircraft))[0].id;
      const base = g.regions.filter((r) => s.holder[r.id] === chn && forces(sim, r.id, chn, TALLY.aircraft) > 0 && distanceKm(g, r.id, from) <= sim.params.airRangeKm)
        .sort((a, b) => distanceKm(g, a.id, from) - distanceKm(g, b.id, from))[0].id;
      if (away) {
        sim.player = chn;
        expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, base, 'air'), to: id('Taipei') } }).ok).toBe(true);
      }
      sim.player = twn;
      expect(sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: sim.pick(twn, from, 'air'), to: base } }).ok).toBe(true);
      const raid = sim.advance(1)[0].strikes.find((x) => x.owner === twn)!;
      return raid;
    };
    const home = play(false), away = play(true);
    expect(away.byFighters).toBeLessThan(home.byFighters);
    expect(away.damage).toBeGreaterThan(home.damage);
  }, 60_000);

  // Catches cover that is a strike by another name, or that never puts the wing over the sea it was sent to.
  it('covers a sea zone it is dragged onto: the wing is over it the next day, strikes nothing, and stands down on hold', () => {
    const { sim, g, s, O, chn, twn, id } = game();
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
    sim.player = chn;
    const zone = id('Taiwan Strait off Magong');
    const base = g.regions.filter((r) => s.holder[r.id] === chn && forces(sim, r.id, chn, TALLY.aircraft) > 0 && distanceKm(g, r.id, zone) <= 400)
      .sort((a, b) => forces(sim, b.id, chn, TALLY.aircraft) - forces(sim, a.id, chn, TALLY.aircraft))[0].id;
    const forms = sim.pick(chn, base, 'air');
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms, to: zone } });
    expect(res.ok && res.note).toMatch(/^covering Taiwan Strait off Magong/);
    const day = sim.advance(1)[0];
    expect(day.skyAir[zone * O + chn]).toBeGreaterThan(0.5 * forces(sim, base, chn, TALLY.aircraft) * g.quality[chn]);
    expect(day.strikes.filter((x) => x.owner === chn)).toHaveLength(0);
    const it = sim.intents.find((x) => x.owner === chn && x.verb === 'fly')!;
    expect(it.status).toBe('flying');
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'hold', forms } }).ok).toBe(true);
    expect(it.status).toBe('cancelled');
    expect(it.reason).toBe('stood down');
  }, 60_000);

  // Catches a wrecked runway that still launches every sortie, or one that grounds the wing outright.
  it('lets a wing at a base wrecked to 40% put 40% of its aircraft over its target', () => {
    const over = (share: number) => {
      const { sim, g, s, O, chn, twn, id } = game();
      s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
      const zone = id('Taiwan Strait off Magong');
      const base = g.regions.filter((r) => s.holder[r.id] === chn && forces(sim, r.id, chn, TALLY.aircraft) > 0 && distanceKm(g, r.id, zone) <= 400 && restOf(g, r.id, 'airbase') === 0 && g.sites.some((x) => x.region === r.id && x.kind === 'airbase'))
        .sort((a, b) => forces(sim, b.id, chn, TALLY.aircraft) - forces(sim, a.id, chn, TALLY.aircraft))[0].id;
      for (const x of g.sites) if (x.region === base && x.kind === 'airbase') s.amount[siteCell(g, x.id)] = share;
      expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, base, 'air'), to: zone } }).ok).toBe(true);
      return sim.advance(1)[0].skyAir[zone * O + chn];
    };
    const whole = over(1), wrecked = over(0.4);
    expect(whole).toBeGreaterThan(0);
    expect(wrecked / whole).toBeGreaterThan(0.38);
    expect(wrecked / whole).toBeLessThan(0.45);
  }, 60_000);

  // Catches a salvo that needs a sky it cannot win (no aircraft, so no damage), or one that puts planes at risk.
  it('fires a rocket brigade\'s salvo at Hsinchu air base: no aircraft lost, the base wrecked, Taiwan\'s planes on the ground there lost', () => {
    const run = (fire: boolean) => {
      const { sim, g, s, O, chn, twn } = game();
      sim.player = chn;
      const base = g.sites.find((x) => x.kind === 'airbase' && x.name === 'Hsinchu Air Base')!;
      const brigade = [...Array(MAX_FORMATIONS).keys()].find((i) => s.forms.alive[i] && formationName(g, s.forms, i).startsWith('613 Brigade'))!;
      expect(firesSalvos(s, brigade)).toBe(true);
      const held = s.amount[formCell(g, brigade, FORM.missiles)], aircraft = heldBy(g, s, chn, FORM.aircraft);
      if (fire) {
        const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: [{ slot: brigade, gen: s.forms.gen[brigade] }], to: base.region, site: base.id } });
        expect(res.ok).toBe(true);
      } else s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
      const reports = sim.advance(2);
      return {
        fired: held - s.amount[formCell(g, brigade, FORM.missiles)], lost: aircraft - heldBy(g, s, chn, FORM.aircraft),
        base: condition(g, s, base.id), planes: forces(sim, base.region, twn, TALLY.aircraft), caught: reports.flatMap((r) => r.strikes).reduce((a, x) => a + x.caught, 0),
      };
    };
    const hit = run(true), still = run(false);
    expect(hit.fired).toBeGreaterThan(0);
    expect(hit.lost).toBe(0);
    expect(hit.base).toBeLessThan(0.5 * still.base);
    expect(hit.planes).toBeLessThan(still.planes - 1);
    expect(hit.caught).toBeCloseTo(still.planes - hit.planes, 0);
  }, 60_000);

  // Catches an air war off by several times: CSIS's base case (The First Battle of the Next War, January 2023) has
  // China lose about 155 aircraft in the war's first weeks, and the US and Japan hundreds, mostly on the ground.
  it('loses between 50 and 1,000 Chinese aircraft in the first month of invade-taiwan, its will flying the air war, the US in full', () => {
    const sim = createSim(raw, sites, {}), g = sim.world.geo, s = sim.world.state, O = g.owners.length;
    const chn = g.owners.findIndex((x) => x.iso === 'CHN'), usa = g.owners.findIndex((x) => x.iso === 'USA');
    sim.player = chn;
    SCENARIOS['invade-taiwan'].setup(sim);
    sim.player = -1;
    const before = heldBy(g, s, chn, FORM.aircraft);
    let full = false;
    for (let d = 1; d <= 30; d++) {
      sim.advance(1);
      full ||= s.commit[usa * O + chn] === COMMIT.full;
    }
    expect(full, 'the US fights in full').toBe(true);
    const lost = before - heldBy(g, s, chn, FORM.aircraft);
    expect(lost).toBeGreaterThan(50);
    expect(lost).toBeLessThan(1000);
  }, 120_000);

  // Catches cover that does not reach the crossing: the same landing must do worse under the enemy's sky.
  it('lets the sky decide the crossing: fewer troops get ashore under Taiwan\'s cover of the sea off the beach than under China\'s', () => {
    const land = (coverer: 'CHN' | 'TWN') => {
      const { sim, g, s, O, o, chn, twn, id } = game();
      s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
      sim.player = chn;
      const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, id('Quanzhou'), 'landing'), to: id('Taichung') } });
      if (!res.ok || !res.intent) throw new Error('the landing did not sail');
      const zone = res.intent.path[res.intent.path.indexOf(res.intent.beach) - 1];
      coverSeas(sim, o(coverer), [zone]);
      const home = new Set(g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === twn).map((r) => r.id));
      let most = 0, held = 0;
      for (let d = 0; d < 8; d++) {
        const rep = sim.advance(1)[0];
        held = Math.max(held, rep.skyLead[zone] >= 0 && rep.skyShare[zone] >= sim.params.skyHold && rep.skyLead[zone] === o(coverer) ? 1 : 0);
        let n = 0;
        for (let i = 0; i < MAX_FORMATIONS; i++) if (s.forms.alive[i] && s.forms.owner[i] === chn && s.forms.arm[i] === FORCE.troops && home.has(s.forms.region[i])) n += s.amount[formCell(g, i, FORM.people)];
        most = Math.max(most, n);
      }
      return { most, held };
    };
    const ours = land('CHN'), theirs = land('TWN');
    expect(ours.held).toBe(1);
    expect(theirs.held).toBe(1);
    expect(ours.most).toBeGreaterThan(500);
    expect(theirs.most).toBeLessThan(ours.most / 2);
  }, 90_000);

  // Catches an island's sky read off its links alone: Kinmen borders only the sea, so the fighters and
  // launchers of the coast 2 to 10 km away counted for nothing and Taiwan's wings struck the beach at will.
  it('puts Kinmen under the mainland\'s sky: with the strait off Xiamen covered, the Quanzhou landing takes it', () => {
    const sim = createSim(raw, sites, {});
    const g = sim.world.geo, s = sim.world.state, chn = g.owners.findIndex((x) => x.iso === 'CHN');
    const id = (name: string) => g.regions.find((r) => r.name === name)!.id, jinhu = id('Jinhu');
    sim.player = chn;
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, id('Quanzhou'), 'landing'), to: jinhu } });
    if (!res.ok || !res.intent) throw new Error('the landing did not sail');
    coverSeas(sim, chn, [id('Taiwan Strait off Xiamen')]);
    let taken = -1;
    for (let d = 1; d <= 12 && taken < 0; d++) {
      sim.advance(1);
      if (s.holder[jinhu] === chn) taken = d;
    }
    expect(taken).toBeGreaterThan(0);
  }, 120_000);
  // Catches a fixed toll per hit at sea: the troops aboard were spread over the hulls, so a laden convoy lost fewer ships per hit and its troops barely any.
  it('sinks the same hulls at sea whether they carry troops or not, and the troops aboard go down with them', () => {
    const hit = (troops: boolean) => {
      const { sim, g, s, O, chn, twn, id } = game();
      s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
      const q = id('Quanzhou');
      const fleet = formationsAt(s.forms, q, chn, [FORCE.ships]).sort((a, b) => s.amount[formCell(g, b, FORM.lift)] - s.amount[formCell(g, a, FORM.lift)])[0];
      const warships = s.amount[formCell(g, fleet, FORM.warships)] = 50;
      const aboard = [fleet, ...(troops ? formationsAt(s.forms, q, chn, [FORCE.troops]) : [])];
      for (const i of aboard) s.forms.region[i] = id('Taiwan Strait off Magong');
      for (const i of aboard.slice(1)) s.amount[formCell(g, i, FORM.interceptors)] = 0;
      sim.advance(1);
      const zone = s.forms.region[fleet];
      const people = () => aboard.reduce((a, i) => a + (s.forms.alive[i] ? s.amount[formCell(g, i, FORM.people)] : 0), 0);
      const people0 = people();
      const base = g.regions.filter((r) => s.holder[r.id] === twn && forces(sim, r.id, twn, TALLY.aircraft) > 0 && distanceKm(g, r.id, zone) <= sim.params.airRangeKm)
        .sort((a, b) => forces(sim, b.id, twn, TALLY.aircraft) - forces(sim, a.id, twn, TALLY.aircraft))[0].id;
      expect(sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: sim.pick(twn, base, 'air'), to: zone } }).ok).toBe(true);
      sim.advance(1);
      return { aboard: people0, people: people0 - people(), hulls: warships - s.amount[formCell(g, fleet, FORM.warships)] };
    };
    const empty = hit(false), laden = hit(true);
    expect(laden.aboard, 'the troops are aboard').toBeGreaterThan(2 * empty.aboard);
    expect(empty.hulls, 'the strike sinks something').toBeGreaterThan(0);
    expect(laden.hulls / empty.hulls, 'the same hulls sunk').toBeGreaterThan(0.8);
    expect(laden.people / laden.aboard, 'the same share of those aboard lost').toBeGreaterThan(0.8 * (empty.people / empty.aboard));
  }, 120_000);
});
