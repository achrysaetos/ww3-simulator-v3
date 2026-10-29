import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { COMMIT, FORM, MAX_FORMATIONS, formCell } from '../src/engine/world';
import { skySeen, skyShareSeen } from '../src/engine/knowledge';
import { sameSide } from '../src/engine/laws/shared';
import { raw, sites } from '../tools/data';
import { SCENARIOS } from '../tools/scenario';

/**
 * China lands on Taiwan and the US fights a limited war beside it. Taiwan, the player, sends every
 * wing it has to cover the Philippine Sea off Hualien City, and the US the carrier wing at sea in
 * reach. Neither nation's aircraft alone hold that sky against China's; together they do.
 */
describe('co-belligerents share one sky', () => {
  it('reads a sea where Taiwan\'s and US aircraft together outweigh China\'s held by their side, in the truth, in each nation\'s reading and in the headline', () => {
    const sim = createSim(raw, sites);
    const g = sim.world.geo, s = sim.world.state, O = g.owners.length, hold = sim.params.skyHold;
    const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
    const usa = o('USA'), chn = o('CHN'), twn = o('TWN');
    const zone = g.regions.find((r) => r.name === 'Philippine Sea off Hualien City')!.id;
    sim.player = chn;
    SCENARIOS['invade-taiwan'].setup(sim);
    sim.player = twn;
    expect(sim.order({ owner: usa, origin: 'will', act: { verb: 'enter', against: chn, level: COMMIT.limited, beside: twn, reasons: [] } }).ok).toBe(true);
    expect(sameSide(s, O, usa, twn), 'partners at war with the same enemy are one side').toBe(true);
    const fly = (who: number, arm: 'air' | 'flying', at: (r: number) => boolean) => {
      const from = new Set<number>();
      for (let i = 0; i < MAX_FORMATIONS; i++) if (s.forms.alive[i] && s.forms.owner[i] === who && s.amount[formCell(g, i, FORM.aircraft)] > 0 && at(s.forms.region[i])) from.add(s.forms.region[i]);
      for (const r of from) sim.order({ owner: who, origin: 'will', act: { verb: 'fly', forms: sim.pick(who, r, arm), to: zone } });
    };
    fly(twn, 'air', () => true);
    fly(usa, 'flying', (r) => g.regions[r].kind === 'sea');
    s.commit[usa * O + chn] = COMMIT.limited;
    const [rep] = sim.advance(1);
    const weight = (b: number) => rep.skyAir[zone * O + b] + rep.skySam[zone * O + b];
    const alone = (b: number) => weight(b) / (weight(b) + weight(chn));
    expect(weight(usa), 'the carrier wing is over the zone').toBeGreaterThan(0);
    expect(Math.max(alone(twn), alone(usa)), 'neither alone holds it').toBeLessThan(hold);
    expect((weight(twn) + weight(usa)) / (weight(twn) + weight(usa) + weight(chn)), 'together they outweigh China 2 to 1').toBeGreaterThanOrEqual(hold);
    expect(sameSide(s, O, rep.skyLead[zone], usa) && rep.skyShare[zone] >= hold, 'the day\'s sky reads held by their side').toBe(true);
    for (const b of [usa, twn]) expect(skyShareSeen(skySeen(sim.world, sim.tally, rep, sim.intents, b, zone)), `${g.owners[b].iso} reads it held`).toBeGreaterThanOrEqual(hold);
    expect(1 - skyShareSeen(skySeen(sim.world, sim.tally, rep, sim.intents, chn, zone)), 'China reads it lost').toBeGreaterThanOrEqual(hold);
    sim.advance(2);
    expect(s.chronicle.lines.some((l) => l.text.startsWith('You and the United States now hold the air over the Philippine Sea off Hualien City')), 'the headline names the partner').toBe(true);
  }, 120_000);
});
