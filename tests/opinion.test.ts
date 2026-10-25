import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { national } from '../src/engine/beliefs';
import { KIND, SETTING, cell, peopleIn, seatHolder } from '../src/engine/world';
import { raw, sites } from '../tools/data';

function run(iso: string, settings: [number, number][], days: number, angry = false) {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, o = g.owners.findIndex((x) => x.iso === iso);
  if (angry) for (const r of g.regions) if (g.homeOwner[r.id] === o && r.kind === 'land') s.amount[cell(r.id, KIND.backing)] = 0.1 * peopleIn(s, r.id);
  for (const [k, v] of settings) expect(sim.order({ owner: o, origin: 'will', act: { verb: 'change', setting: k, value: v } }).ok).toBe(true);
  let output = 0;
  for (const rep of sim.advance(days)) for (const r of g.regions) if (s.holder[r.id] === o) output += rep.output[r.id];
  return { backing: national(g, s, o, KIND.backing), money: s.amount[cell(seatHolder(g, o), KIND.money)], output };
}

describe('opinion levers', () => {
  it('relief buys some backing and costs the treasury', () => {
    const none = run('TWN', [], 60), paid = run('TWN', [[SETTING.relief, 0.03]], 60);
    expect(paid.backing).toBeGreaterThan(none.backing + 0.01);
    expect(paid.money).toBeLessThan(none.money);
  }, 60_000);

  it('a crackdown keeps an angry nation at work but costs backing', () => {
    const free = run('TWN', [], 30, true), crushed = run('TWN', [[SETTING.crackdown, 1]], 30, true);
    expect(crushed.output).toBeGreaterThan(free.output);
    expect(crushed.backing).toBeLessThan(free.backing);
  }, 60_000);
});
