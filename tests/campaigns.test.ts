import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, MUNITION, MUNITIONS, SETTING, STANCE, cell, forceCell, munitionKind, seatHolder } from '../src/engine/world';
import { SCENARIOS } from '../tools/scenario';
import { seaStateIn } from '../src/engine/season';
import { raw, sites } from '../tools/data';

function game() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  const atWar = (a: string, b: string) => s.stance[o(a) * O + o(b)] === STANCE.war;
  const anyWar = () => s.stance.some((x) => x === STANCE.war);
  const planes = (region: number, iso: string) => s.amount[forceCell(g, region, o(iso), FORCE.planes)];
  /** One strike by the given nation, then every nation is left to its habits. */
  const strikeThenWatch = (iso: string, target: string) => {
    sim.player = o(iso);
    const from = g.regions.find((x) => s.holder[x.id] === o(iso) && planes(x.id, iso) > 0)!.id;
    expect(sim.order({ owner: o(iso), origin: 'will', act: { verb: 'strike', from, to: r(target) } }).ok).toBe(true);
    sim.player = -1;
  };
  return { sim, g, s, O, o, r, atWar, anyWar, strikeThenWatch };
}

describe('a war that goes nowhere', () => {
  it('ends in peace on current lines once the front has stood still a season or more (Korea 1951: talks weeks after the front settled)', () => {
    const { sim, atWar, anyWar, strikeThenWatch } = game();
    strikeThenWatch('KOR', 'Pyongyang');
    expect(atWar('KOR', 'PRK')).toBe(true);
    let peaceDay = -1, lastMoved = 0;
    for (let d = 1; d <= 730 && peaceDay < 0; d++) {
      if (sim.advance(1)[0].captures.length) lastMoved = d;
      if (!anyWar()) peaceDay = d;
    }
    expect(peaceDay).toBeGreaterThan(0);
    expect(peaceDay - lastMoved).toBeGreaterThanOrEqual(90);
  }, 240_000);
});

describe('a reserve of guided munitions', () => {
  const missilesAfter = (keep: number, days: number) => {
    const { sim, g, s, o } = game();
    const chn = o('CHN');
    sim.player = chn;
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'change', setting: SETTING.reserve, value: keep } }).ok).toBe(true);
    SCENARIOS['strike-taiwan'].setup(sim);
    sim.advance(days);
    return s.amount[cell(seatHolder(g, chn), munitionKind(MUNITION.missiles))] / g.goods.munitionStock0[chn * MUNITIONS + MUNITION.missiles];
  };

  it('is held back from a bombing campaign: missiles never fall below the share the nation keeps', () => {
    expect(missilesAfter(0.3, 60)).toBeGreaterThanOrEqual(0.3);
    expect(missilesAfter(0, 60)).toBeLessThan(0.3);
  }, 120_000);

  it('cannot be set above the whole stock', () => {
    const { sim, o } = game();
    expect(sim.order({ owner: o('CHN'), origin: 'will', act: { verb: 'change', setting: SETTING.reserve, value: 1.5 } }).ok).toBe(false);
  });
});

describe('a nation fighting for land its constitution claims', () => {
  it('blockades it, and lands only in the crossing window where its ships can lift the odds (China after Taiwan strikes Quanzhou)', () => {
    const { sim, g, s, o, strikeThenWatch } = game();
    const chn = o('CHN'), twn = o('TWN');
    strikeThenWatch('TWN', 'Quanzhou');
    const shut = (): number => {
      const lanes = g.lanes.filter((l) => s.holder[l.to] === twn);
      return lanes.filter((l) => sim.report().laneOpen[l.id] < 0.5).length / lanes.length;
    };
    let blockaded = -1, firstLanding = -1, taken = -1;
    for (let d = 1; d <= 320; d++) {
      const [rep] = sim.advance(1);
      if (blockaded < 0 && shut() >= 0.5) blockaded = d;
      const sail = sim.intents.find((i) => i.owner === chn && i.verb === 'take' && i.issuedDay === s.day - 1 && g.regions[i.path[1]]?.kind === 'sea');
      if (sail && firstLanding < 0) {
        firstLanding = d;
        expect(seaStateIn(g, sail.path[1], s.day - 1).share).toBeGreaterThanOrEqual(0.85);
      }
      if (taken < 0 && rep.captures.some((c) => c.to === chn && g.homeOwner[c.region] === twn)) taken = d;
    }
    expect(blockaded).toBeGreaterThan(0);
    expect(blockaded).toBeLessThan(60);
    expect(firstLanding).toBeGreaterThan(blockaded);
    expect(taken).toBeGreaterThanOrEqual(firstLanding);
  }, 120_000);
});
