import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { SAVE_FORMAT } from '../src/engine/save';
import { raw, sites } from '../tools/data';

/** China at war with Taiwan, with orders still on the move and building under way at day 100. */
function war(): Sim {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const chn = g.owners.findIndex((o) => o.iso === 'CHN');
  sim.player = chn;
  for (const port of ['Quanzhou', 'Shanghai']) sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, id(port), 'fleet'), coast: id('Kaohsiung') } });
  sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, id('Quanzhou'), 'landing', 0.5), to: id('Kaohsiung') } });
  const twn = g.owners.findIndex((o) => o.iso === 'TWN');
  sim.order({ owner: twn, origin: 'will', act: { verb: 'build', at: id('New Taipei'), what: 'terminal' } });
  sim.order({ owner: chn, origin: 'will', act: { verb: 'build', at: id('Shanghai'), what: 'factory' } });
  return sim;
}

/** Orders given on day 96, so the save at day 100 catches them part way. */
function lateOrders(sim: Sim) {
  const g = sim.world.geo, id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  sim.order({ owner: sim.player, origin: 'will', act: { verb: 'strike', forms: sim.pick(sim.player, id('Quanzhou'), 'air'), to: id('Kaohsiung') } });
  sim.order({ owner: sim.player, origin: 'will', act: { verb: 'move', forms: sim.pick(sim.player, id('Shanghai'), 'all', 0.3), to: id('Quanzhou') } });
}

function resume(sim: Sim, file: unknown) {
  const opened = sim.open(file);
  if (!opened.ok) throw new Error(opened.reason);
  opened.resume();
}

function run(sim: Sim, days: number) {
  for (let d = 0; d < days; d++) {
    if (sim.world.state.day === 96) lateOrders(sim);
    sim.advance(1);
  }
}

describe('a saved game', () => {
  it('carries its seed: a seed-7 game saved at day 30 and opened in a sim of the default seed goes on as seed 7', () => {
    const straight = createSim(raw, sites, { seed: 7 });
    straight.advance(60);
    const other = createSim(raw, sites);
    other.advance(60);
    expect(other.fingerprint()).not.toBe(straight.fingerprint());

    const first = createSim(raw, sites, { seed: 7 });
    first.advance(30);
    const resumed = createSim(raw, sites);
    resume(resumed, JSON.parse(JSON.stringify(first.save())));
    expect(resumed.world.state.seed).toBe(7);
    resumed.advance(30);
    expect(resumed.fingerprint()).toBe(straight.fingerprint());
  }, 120_000);

  it('continues bit for bit: 100 days, save, load, 100 more equals 200 straight', () => {
    const straight = war();
    run(straight, 200);

    const first = war();
    run(first, 100);
    expect(first.intents.some((it) => it.status === 'moving' || it.status === 'striking')).toBe(true);
    const file = JSON.parse(JSON.stringify(first.save()));

    const resumed = createSim(raw, sites);
    resume(resumed, file);
    expect(resumed.world.state.day).toBe(100);
    expect(resumed.player).toBe(first.player);
    expect([...resumed.world.state.building].filter((o) => o >= 0).length).toBeGreaterThanOrEqual(2);
    expect(Array.from(resumed.world.state.building)).toEqual(Array.from(first.world.state.building));
    // China's picture comes back too, with Taiwan's terminal work as China last saw it.
    const pic = resumed.world.state.picture;
    expect(Array.from(pic.work)).toEqual(Array.from(first.world.state.picture.work));
    expect(Array.from(pic.day)).toEqual(Array.from(first.world.state.picture.day));
    expect(pic.work.some((x) => x > 0)).toBe(true);
    run(resumed, 100);

    expect(resumed.fingerprint()).toBe(straight.fingerprint());
    expect(JSON.stringify(resumed.save())).toBe(JSON.stringify(straight.save()));
  }, 120_000);

  it('carries a field a later build adds to the state, with no change to the save code', () => {
    const grow = (sim: Sim, beliefs: number[]) => Object.assign(sim.world.state, { beliefs: { trust: Float32Array.from(beliefs), since: beliefs.length } });
    const sim = createSim(raw, sites);
    grow(sim, [0.25, -0, 0.5]);
    const fresh = createSim(raw, sites);
    grow(fresh, [0, 0, 0]);
    resume(fresh, JSON.parse(JSON.stringify(sim.save())));
    expect(fresh.world.state).toHaveProperty('beliefs.trust', Float32Array.from([0.25, -0, 0.5]));
    expect(Object.is((fresh.world.state as unknown as { beliefs: { trust: Float32Array } }).beliefs.trust[1], -0)).toBe(true);
    expect(createSim(raw, sites).open(JSON.parse(JSON.stringify(sim.save())))).toMatchObject({ ok: false });
  });

  it('refuses a save from another format, other world data or another layout, and leaves the game untouched', () => {
    const sim = war();
    sim.advance(5);
    const file = JSON.parse(JSON.stringify(sim.save()));
    const fresh = createSim(raw, sites);
    const before = fresh.fingerprint();

    const refused = (f: unknown) => {
      const res = fresh.open(f);
      expect(res.ok).toBe(false);
      return res.ok ? '' : res.reason;
    };
    expect(refused({ ...file, format: SAVE_FORMAT + 1 })).toMatch(/another version/);
    expect(refused({ ...file, world: '0000000000000000' })).toMatch(/different world data/);
    const { worldTrade: _dropped, ...fewer } = file.parts.state;
    expect(refused({ ...file, parts: { ...file.parts, state: fewer } })).toMatch(/laid out differently/);
    const shorter = { ...file.parts.state, unrest: { $: 'Int32Array', n: 1, len: 'AQAAAA==', val: 'AAAAAA==' } };
    expect(refused({ ...file, parts: { ...file.parts, state: shorter } })).toMatch(/laid out differently/);
    expect(refused({ hello: 1 })).toMatch(/not a saved game/);
    expect(fresh.fingerprint()).toBe(before);
    expect(fresh.world.state.day).toBe(0);
  }, 60_000);
});
