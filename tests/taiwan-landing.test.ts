import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, FORM, MAX_FORMATIONS } from '../src/engine/world';
import { holds, peopleOf } from '../src/engine/formations';
import { declareWar, plan, type Intent } from '../src/engine/orders';
import { seaStateIn } from '../src/engine/season';
import { raw, sites } from '../tools/data';

function china() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, f = s.forms, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const chn = iso('CHN'), twn = iso('TWN');
  sim.player = chn;
  const home = new Set(g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === twn).map((r) => r.id));
  const ashore = () => {
    let n = 0;
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === chn && f.arm[i] === FORCE.troops && home.has(f.region[i])) n += peopleOf(g, s, i);
    return n;
  };
  const take = (from: string, to: string) => {
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, id(from), 'landing'), to: id(to) } });
    if (!res.ok || !res.intent) throw new Error(res.ok ? 'no intent' : res.reason);
    return res.intent;
  };
  /** Days of the landing, with the most of China's troops ashore on Taiwan's land on any of them. */
  const watch = (days: number) => {
    let most = 0;
    for (let d = 0; d < days; d++) { sim.advance(1); most = Math.max(most, ashore()); }
    return most;
  };
  return { sim, g, s, f, O, chn, twn, id, take, watch };
}

describe('a landing on Taiwan', () => {
  // Catches lift that can never carry a real first wave: berths stuck where they start, troops that cannot reach the ships, or a crossing rate far below what the berths allow.
  it('puts tens of thousands ashore in the first two weeks once the lift is gathered at one port and the strait is calm', () => {
    const { sim, g, s, f, O, chn, twn, id, take, watch } = china();
    const port = id('Quanzhou');
    for (let i = 0; i < MAX_FORMATIONS; i++) {
      if (!f.alive[i] || f.owner[i] !== chn || f.arm[i] !== FORCE.ships || holds(g, s, i, FORM.lift) <= 0 || f.region[i] === port) continue;
      expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: [{ slot: i, gen: f.gen[i] }], to: port } }).ok).toBe(true);
    }
    for (const from of ['Zhangzhou', 'Fuzhou', 'Putian', 'Longyan', 'Dehuaxian']) {
      expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, id(from), 'army'), to: port } }).ok).toBe(true);
    }
    sim.advance(105);
    expect(seaStateIn(g, id('Taiwan Strait off Magong'), s.day).share).toBeGreaterThanOrEqual(0.85);
    declareWar(s, O, chn, twn);
    const landing = take('Quanzhou', 'Taichung');
    expect(landing.carry[FORCE.troops], 'troops gathered at Quanzhou').toBeGreaterThan(80_000);
    expect(watch(14), 'most Chinese troops ashore within 14 days').toBeGreaterThan(20_000);
  }, 120_000);

  // Catches a landing that fails without saying why: a trickle across January seas is beaten, and its end names what held the rest back.
  it('without lift gathered, in January, comes ashore a battalion a day and is beaten off, saying the seas held the rest back', () => {
    const { s, O, chn, twn, take, watch } = china();
    declareWar(s, O, chn, twn);
    const landing: Intent = take('Quanzhou', 'Taichung');
    expect(watch(20), 'most Chinese troops ashore').toBeLessThan(5_000);
    expect(landing.status).toBe('impossible');
    expect(landing.reason).toMatch(/^beaten off the beach at Taichung while \d+(\.\d)?k still waited at Quanzhou: the seas let \d+(\.\d)?k a day across$/);
  }, 60_000);

  // Catches troops refused for standing a district away from the ships: they march to the port and sail from it, and the plan says so.
  it('from a district with no ships, marches to the nearest port where ships wait and sails from there, or names the port whose ships are taken', () => {
    const { sim, g, chn, id, take } = china();
    const p = plan(sim.world, sim.params, sim.intents, chn, sim.pick(chn, id('Zhangzhou'), 'landing'), id('Kaohsiung'));
    if ('refusal' in p) throw new Error(p.refusal);
    expect(g.regions[p.port].name).toBe('Quanzhou');
    expect(p.berths).toBeGreaterThan(0);
    const landing = take('Zhangzhou', 'Kaohsiung');
    const q = plan(sim.world, sim.params, sim.intents, chn, sim.pick(chn, id('Fuzhou'), 'landing'), id('Taichung'));
    expect('refusal' in q && q.refusal).toBe('no ships at Fuzhou to carry them; those at Quanzhou carry another order');
    sim.advance(10);
    const f = sim.world.state.forms;
    expect(landing.forms.some((i) => f.arm[i] === FORCE.troops && (g.regions[f.region[i]].kind === 'sea' || f.region[i] === id('Kaohsiung'))), 'troops at sea or ashore').toBe(true);
  }, 60_000);
});
