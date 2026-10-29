import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { AIM, aimOf, obstacles, type Obstacle } from '../src/engine/aims';
import { COMMIT, FORCE, STANCE } from '../src/engine/world';
import { TALLY } from '../src/engine/formations';
import { raw, sites } from '../tools/data';
import { forces, setForce, setLift } from '../tools/setup';

function world(habits = false) {
  const sim = createSim(raw, sites, { habits });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const of = (o: number, key: Obstacle['key']) => {
    const aim = aimOf(sim.world, o)!;
    return obstacles(sim.world, sim.tally, sim.params, o, aim, sim.report(), sim.intents).find((x) => x.key === key)!;
  };
  return { sim, g, s, O, iso, id, of };
}

describe('aims', () => {
  it('a will sets one aim, refused where it makes no sense, and can drop it', () => {
    const { sim, s, iso, id } = world();
    const chn = iso('CHN');
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'aim', aim: 'take', at: id('Fuzhou') } })).toMatchObject({ ok: false, reason: 'already yours' });
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'aim', aim: 'protect', at: id('Taipei') } })).toMatchObject({ ok: false });
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'aim', aim: 'take', at: id('Taipei') } }).ok).toBe(true);
    expect(aimOf(sim.world, chn)).toEqual({ verb: 'take', at: id('Taipei') });
    sim.order({ owner: chn, origin: 'will', act: { verb: 'aim', aim: null, at: -1 } });
    expect(s.aim[chn]).toBe(AIM.none);
  });

  it('taking Taipei across the strait: its defenders against the lift in reach, warships, air defence and the weather; each moves with its cause', () => {
    const { sim, iso, id, of } = world();
    const chn = iso('CHN'), twn = iso('TWN');
    sim.order({ owner: chn, origin: 'will', act: { verb: 'aim', aim: 'take', at: id('Taipei') } });
    const keys = obstacles(sim.world, sim.tally, sim.params, chn, aimOf(sim.world, chn)!, sim.report(), sim.intents).map((o) => o.key);
    expect(keys).toEqual(['defenders', 'warships', 'airDefence', 'sky', 'weather']);
    const before = of(chn, 'defenders');
    expect(before.key === 'defenders' && !before.overland).toBe(true);
    // More troop berths in a port in reach land more troops a day.
    const port = id('Fuzhou');
    setLift(sim, port, chn, 20_000);
    expect(of(chn, 'defenders').key === 'defenders' && (of(chn, 'defenders') as { against: number }).against).toBeGreaterThan((before as { against: number }).against);
    // What China believes, not the truth: Taiwan's troops doubling unseen change nothing.
    const held = (before as { value: number }).value;
    setForce(sim, id('Taipei'), twn, FORCE.troops, 2 * forces(sim, id('Taipei'), twn, TALLY.troops));
    expect((of(chn, 'defenders') as { value: number }).value).toBe(held);
    const w = of(chn, 'weather') as { value: number; open: boolean };
    expect(w.value).toBeGreaterThan(0);
  });

  it('protecting your own ground counts the foreign troops beside it and your people\'s backing', () => {
    const { sim, iso, of } = world();
    const twn = iso('TWN');
    const kinmen = raw.orbat.rows.find((f) => f.name === 'Kinmen Defense Command')!.region;
    sim.advance(1);
    sim.order({ owner: twn, origin: 'will', act: { verb: 'aim', aim: 'protect', at: kinmen } });
    const threat = of(twn, 'threat') as { value: number; against: number };
    expect(threat.value).toBeGreaterThan(threat.against);
    expect((of(twn, 'backing') as { value: number }).value).toBeGreaterThan(0.2);
  });

  it('a nation at war in full holds an aim of its own: China to take Taiwan\'s capital', () => {
    const { sim, g, s, O, iso } = world(true);
    const chn = iso('CHN'), twn = iso('TWN');
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
    s.commit[chn * O + twn] = s.commit[twn * O + chn] = COMMIT.full;
    sim.advance(8);
    expect(aimOf(sim.world, chn)).toEqual({ verb: 'take', at: g.capital[twn] });
    expect(aimOf(sim.world, twn)).toEqual({ verb: 'protect', at: g.capital[twn] });
  }, 30_000);
});
