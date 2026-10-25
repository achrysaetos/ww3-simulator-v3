import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { whyOutput } from '../src/engine/why';
import { GOOD } from '../src/engine/world';
import { raw, sites } from '../tools/data';

describe('leading-edge chips', () => {
  it('only their makers supply them: Taiwan withholding chips from China costs China output once its stock is gone, and a nation using no chips nothing', () => {
    const make = (banned: boolean) => {
      const sim = createSim(raw, sites);
      const o = (iso: string) => sim.world.geo.owners.findIndex((x) => x.iso === iso);
      sim.player = o('TWN');
      if (banned) expect(sim.order({ owner: o('TWN'), origin: 'will', act: { verb: 'ban', with: o('CHN'), good: GOOD.chips, on: true } }).ok).toBe(true);
      return { sim, o };
    };
    const output = (sim: Sim, owner: number) => sim.world.geo.regions.reduce((a, r) => a + (sim.world.state.holder[r.id] === owner ? sim.report().output[r.id] : 0), 0);
    const base = make(false), lever = make(true), CHN = base.o('CHN'), PRK = base.o('PRK');
    base.sim.advance(40);
    lever.sim.advance(40);
    expect(lever.sim.world.state.edge[CHN]).toBeGreaterThan(0);
    expect(output(lever.sim, CHN) / output(base.sim, CHN)).toBeGreaterThan(0.99);
    base.sim.advance(60);
    lever.sim.advance(60);
    expect(lever.sim.world.state.edge[CHN]).toBe(0);
    // Taiwan makes 92% of them: at 0.07 of output with none, China loses about 6%.
    const loss = 1 - output(lever.sim, CHN) / output(base.sim, CHN);
    expect(loss).toBeGreaterThan(0.04);
    expect(loss).toBeLessThan(0.09);
    expect(output(lever.sim, PRK) / output(base.sim, PRK)).toBeCloseTo(1, 3);
    const shanghai = lever.sim.world.geo.regions.find((r) => r.name === 'Shanghai')!.id;
    expect(whyOutput(lever.sim.world, lever.sim.params, lever.sim.causes, lever.sim.report(), lever.sim.intents, shanghai).map((s) => s.text).join(' ')).toMatch(/leading-edge chips/);
  }, 60_000);
});
