import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { declareWar } from '../src/engine/orders';
import { decide } from '../src/engine/will/will';
import { distanceKm } from '../src/engine/laws/shared';
import { FORCE, MAX_FORMATIONS, STANCE } from '../src/engine/world';
import { TALLY, formationsAt } from '../src/engine/formations';
import { postureOf, type PostureName } from '../src/engine/postures';
import { raw, sites } from '../tools/data';
import { forces, recount, setForce } from '../tools/setup';

function war(habits: boolean) {
  const sim = createSim(raw, sites, { habits });
  const g = sim.world.geo, s = sim.world.state, f = s.forms, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const chn = iso('CHN'), twn = iso('TWN');
  declareWar(s, O, chn, twn);
  const set = (owner: number, slots: readonly number[], posture: PostureName) =>
    sim.order({ owner, origin: 'will', act: { verb: 'posture', forms: slots.map((i) => ({ slot: i, gen: f.gen[i] })), posture } });
  return { sim, g, s, f, O, chn, twn, id, set };
}

/** Where each live formation stands, by slot and generation. */
const where = (sim: Sim) => {
  const f = sim.world.state.forms, out = new Map<string, number>();
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i]) out.set(`${i}.${f.gen[i]}`, f.region[i]);
  return out;
};

// Catches the player's forces acting unseen (playtest v3-china finding 13): no habit moves or fires
// them, and the default postures give no orders.
describe('postures are the only standing action', () => {
  it('at war on hold, port and defend nothing moves or strikes for 30 days; a wing on support strikes the battle, as a posture order', () => {
    const { sim, f, O, chn, twn, set } = war(false);
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i]) expect(['hold', 'port', 'defend']).toContain(postureOf(f, i));
    const kinmen = raw.orbat.rows.find((x) => x.name === 'Kinmen Defense Command')!.region, held = forces(sim, kinmen, twn, TALLY.troops);
    setForce(sim, kinmen, chn, FORCE.troops, 3 * held);
    const before = where(sim);
    const reports = sim.advance(30);
    expect(reports.some((r) => r.battles.some((b) => b.region === kinmen))).toBe(true);
    expect(sim.intents).toHaveLength(0);
    expect(reports.flatMap((r) => r.strikes)).toHaveLength(0);
    for (const [key, at] of where(sim)) if (before.has(key) && before.get(key) !== kinmen) expect(at, `formation ${key}`).toBe(before.get(key));

    // A fresh landing on Penghu, so a battle is on, and one Taiwanese wing within reach on support. Kinmen's
    // sky takes in the mainland across the water, which one wing does not hold, so support would not fly there.
    const g = sim.world.geo, penghu = g.regions.find((r) => r.name === 'Magong')!.id;
    setForce(sim, penghu, chn, FORCE.troops, 3 * forces(sim, penghu, twn, TALLY.troops) + 20_000);
    const base = g.regions.filter((r) => sim.world.state.holder[r.id] === twn && forces(sim, r.id, twn, TALLY.aircraft) > 0 && distanceKm(g, r.id, penghu) <= sim.params.airRangeKm)
      .sort((a, b) => distanceKm(g, a.id, penghu) - distanceKm(g, b.id, penghu))[0].id;
    const wing = formationsAt(f, base, twn, [FORCE.planes])[0];
    expect(set(twn, [wing], 'support').ok).toBe(true);
    const struck = sim.advance(3).flatMap((r) => r.strikes);
    const order = sim.intents.find((it) => it.owner === twn && it.verb === 'fly');
    expect(order).toMatchObject({ origin: 'posture', path: [base, penghu] });
    expect(struck.some((x) => x.owner === twn && x.to === penghu)).toBe(true);
    expect(sim.intents.filter((it) => it.owner === twn && it.verb !== 'fly')).toHaveLength(0);

    // Back to defend: its strike ends with the posture that gave it.
    expect(set(twn, [wing], 'defend').ok).toBe(true);
    expect(order!.status).toBe('cancelled');
    expect(sim.world.state.stance[chn * O + twn]).toBe(STANCE.war);
  }, 60_000);

  it('the player\'s nation at war gets no orders from the will for 60 days, though the enemy\'s will acts; one wing on support is all that strikes', () => {
    const { sim, f, twn, set } = war(true);
    sim.player = twn;
    const kinmen = raw.orbat.rows.find((x) => x.name === 'Kinmen Defense Command')!.region, held = forces(sim, kinmen, twn, TALLY.troops);
    setForce(sim, kinmen, sim.world.geo.owners.findIndex((o) => o.iso === 'CHN'), FORCE.troops, 3 * held);
    for (let d = 0; d < 60; d++) {
      const told = decide(sim.world, sim.tally, sim.intents, sim.report(), sim.params, sim.player);
      expect(told.filter((x) => x.owner === twn), `day ${sim.world.state.day}`).toEqual([]);
      sim.advance(1);
    }
    expect(sim.intents.filter((it) => it.owner === twn)).toHaveLength(0);
    expect(sim.intents.some((it) => it.owner !== twn)).toBe(true);
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === twn) expect(['hold', 'port', 'defend']).toContain(postureOf(f, i));

    const g = sim.world.geo, penghu = g.regions.find((r) => r.name === 'Magong')!.id;
    setForce(sim, penghu, sim.world.geo.owners.findIndex((o) => o.iso === 'CHN'), FORCE.troops, 3 * forces(sim, penghu, twn, TALLY.troops) + 20_000);
    const base = g.regions.filter((r) => sim.world.state.holder[r.id] === twn && forces(sim, r.id, twn, TALLY.aircraft) > 0 && distanceKm(g, r.id, penghu) <= sim.params.airRangeKm)
      .sort((a, b) => distanceKm(g, a.id, penghu) - distanceKm(g, b.id, penghu))[0].id;
    expect(set(twn, [formationsAt(f, base, twn, [FORCE.planes])[0]], 'support').ok).toBe(true);
    const struck = sim.advance(5).flatMap((r) => r.strikes).filter((x) => x.owner === twn);
    expect(struck.length).toBeGreaterThan(0);
    expect(new Set(sim.intents.filter((it) => it.owner === twn).map((it) => `${it.origin} ${it.verb} ${it.path[0]}`))).toEqual(new Set([`posture fly ${base}`]));
  }, 120_000);

  it('a formation\'s arm decides its postures: a fleet cannot counter-attack', () => {
    const { sim, f, twn, set } = war(false);
    const fleet = [...Array(MAX_FORMATIONS).keys()].find((i) => f.alive[i] && f.owner[i] === twn && f.arm[i] === FORCE.ships)!;
    expect(set(twn, [fleet], 'counter')).toEqual({ ok: false, reason: 'none of them can counter' });
    expect(set(twn, [fleet], 'patrol').ok).toBe(true);
    expect(postureOf(f, fleet)).toBe('patrol');
    expect(sim.order({ owner: twn, origin: 'will', act: { verb: 'posture', forms: [{ slot: fleet, gen: f.gen[fleet] }], posture: 'sideways' as PostureName } })).toEqual({ ok: false, reason: 'no such posture' });
  });
});

describe('counter', () => {
  it('attacks enemy troops landed next to it when they look weaker, and only on counter', () => {
    for (const posture of ['hold', 'counter'] as const) {
      const { sim, f, chn, twn, id, set } = war(false);
      const g = sim.world.geo, keelung = id('Keelung');
      let next = -1;
      for (let k = g.adjStart[keelung]; k < g.adjStart[keelung + 1]; k++) {
        const l = g.links[g.adjLink[k]], n = l.a === keelung ? l.b : l.a;
        if (l.kind === 'land' && (next < 0 || forces(sim, n, twn, TALLY.troops) > forces(sim, next, twn, TALLY.troops))) next = n;
      }
      setForce(sim, keelung, twn, FORCE.troops, 0);
      setForce(sim, keelung, chn, FORCE.troops, 3000);
      expect(set(twn, formationsAt(f, next, twn, [FORCE.troops]), posture).ok).toBe(true);
      sim.advance(2);
      const attacks = sim.intents.filter((it) => it.owner === twn);
      if (posture === 'hold') expect(attacks).toHaveLength(0);
      else expect(attacks.map((it) => [it.origin, it.path[0], it.path[it.path.length - 1]])).toEqual([['posture', next, keelung]]);
    }
  }, 60_000);
});

describe('patrol', () => {
  /** A Taiwanese fleet in port, a Chinese squadron of half its crews in the next waters, and both fleets' sides at war. */
  function squadron(sim: Sim, g: Sim['world']['geo'], f: Sim['world']['state']['forms'], chn: number, twn: number) {
    const fleet = [...Array(MAX_FORMATIONS).keys()].find((i) => f.alive[i] && f.owner[i] === twn && f.arm[i] === FORCE.ships && g.regions[f.region[i]].kind === 'land')!;
    const port = f.region[fleet];
    let zone = -1;
    for (let k = g.adjStart[port]; k < g.adjStart[port + 1] && zone < 0; k++) {
      const l = g.links[g.adjLink[k]], n = l.a === port ? l.b : l.a;
      if (g.regions[n].kind === 'sea') zone = n;
    }
    setForce(sim, zone, chn, FORCE.ships, 0.5 * forces(sim, port, twn, TALLY.sailors));
    return { port, zone };
  }
  /** o's planes at the port, enough to outnumber any enemy air base by two to one over the zone beside it. */
  const airCover = (sim: Sim, o: number, port: number) => setForce(sim, port, o, FORCE.planes, 10_000);

  // Catches a patrol that reads odds without the enemy's air, and one that never sails.
  it('sails at enemy warships seen in the next waters that it matches, once the enemy does not hold the sky over them', () => {
    const { sim, g, s, f, chn, twn, set } = war(false);
    const { port, zone } = squadron(sim, g, f, chn, twn);
    const base = g.regions.filter((r) => s.holder[r.id] === chn && forces(sim, r.id, chn, TALLY.aircraft) > 0 && distanceKm(g, r.id, zone) <= sim.params.airRangeKm)[0].id;
    airCover(sim, chn, base);
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, base, 'air'), to: zone } }).ok).toBe(true);
    expect(set(twn, formationsAt(f, port, twn, [FORCE.ships]), 'patrol').ok).toBe(true);
    sim.advance(2);
    expect(sim.intents.filter((it) => it.owner === twn)).toEqual([]);
    setForce(sim, port, twn, FORCE.planes, 30_000);
    sim.advance(2);
    const sortie = sim.intents.find((it) => it.owner === twn);
    expect(sortie).toMatchObject({ origin: 'posture', verb: 'move' });
    expect(sortie!.path[sortie!.path.length - 1]).toBe(zone);
    expect(s.stance[chn * g.owners.length + twn]).toBe(STANCE.war);
  }, 60_000);

  // Catches a patrol that stays to be sunk by a squadron that outweighs it.
  it('a patrol at sea facing a squadron it does not match makes for port, and leaves the fight', () => {
    const { sim, g, f, chn, twn, set } = war(false);
    const { port, zone } = squadron(sim, g, f, chn, twn);
    airCover(sim, twn, port);
    const mine = formationsAt(f, port, twn, [FORCE.ships]);
    for (const i of mine) f.region[i] = zone;
    recount(sim);
    setForce(sim, zone, chn, FORCE.ships, 3 * forces(sim, zone, twn, TALLY.sailors));
    expect(set(twn, mine, 'patrol').ok).toBe(true);
    sim.advance(2);
    const home = sim.intents.find((it) => it.owner === twn && it.origin === 'posture');
    expect(home?.path[0]).toBe(zone);
    expect(g.regions[home!.path[home!.path.length - 1]].kind).toBe('land');
    sim.advance(3);
    expect(forces(sim, zone, twn, TALLY.sailors)).toBe(0);
  }, 60_000);
});
