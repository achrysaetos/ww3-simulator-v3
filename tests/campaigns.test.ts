import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { STANCE } from '../src/engine/world';
import { WHY } from '../src/engine/will/will';
import { seaStateIn } from '../src/engine/season';
import { raw, sites } from '../tools/data';
import { forces } from '../tools/setup';
import { TALLY, forcesAt } from '../src/engine/formations';

function game() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  const atWar = (a: string, b: string) => s.stance[o(a) * O + o(b)] === STANCE.war;
  const anyWar = () => s.stance.some((x) => x === STANCE.war);
  const planes = (region: number, iso: string) => forces(sim, region, o(iso), TALLY.aircraft);
  /** One strike by the given nation, then every nation is left to its habits. */
  const strikeThenWatch = (iso: string, target: string) => {
    sim.player = o(iso);
    const from = g.regions.find((x) => s.holder[x.id] === o(iso) && planes(x.id, iso) > 0)!.id;
    expect(sim.order({ owner: o(iso), origin: 'will', act: { verb: 'strike', forms: sim.pick(o(iso), from, 'air'), to: r(target) } }).ok).toBe(true);
    sim.player = -1;
  };
  return { sim, g, s, O, o, r, atWar, anyWar, strikeThenWatch };
}

describe('a war that goes nowhere', () => {
  it('ends in peace on current lines once the front has stood still for weeks (Korea 1951: talks weeks after the front settled)', () => {
    const { sim, s, o, atWar, anyWar, strikeThenWatch } = game();
    strikeThenWatch('KOR', 'Pyongyang');
    expect(atWar('KOR', 'PRK')).toBe(true);
    let peaceDay = -1, lastMoved = 0;
    for (let d = 1; d <= 730 && peaceDay < 0; d++) {
      if (sim.advance(1)[0].captures.length) lastMoved = d;
      if (!anyWar()) peaceDay = d;
    }
    expect(peaceDay).toBeGreaterThan(0);
    // A side that sues (a quarter of its people under enemy rule) may be granted peace at once; otherwise it comes weeks after the front stood still.
    const O = sim.world.geo.owners.length, kor = o('KOR'), prk = o('PRK');
    const sued = [s.why[kor * O + prk], s.why[prk * O + kor]].some((x) => x === WHY.suing || x === WHY.fallen);
    if (!sued) expect(peaceDay - lastMoved).toBeGreaterThanOrEqual(14);
  }, 240_000);
});

describe('a nation fighting for land its constitution claims', () => {
  it('strikes its air bases in the first week, blockades it, and lands in strength on its main island only in the crossing window (China after Taiwan strikes Quanzhou)', () => {
    const { sim, g, s, O, o, r, strikeThenWatch } = game();
    const chn = o('CHN'), twn = o('TWN');
    strikeThenWatch('TWN', 'Quanzhou');
    const main = new Set([r('Taipei')]);
    for (const x of main) for (const l of g.links) if (l.kind === 'land' && (l.a === x || l.b === x)) main.add(l.a === x ? l.b : l.a);
    const ashore = () => [...main].reduce((a, x) => a + forcesAt(sim.tally, O, x, chn, TALLY.troops), 0);
    let raided = -1, most = 0;
    const shut = (): number => {
      const lanes = g.lanes.filter((l) => s.holder[l.to] === twn);
      return lanes.filter((l) => sim.report().laneOpen[l.id] < 0.5).length / lanes.length;
    };
    let blockaded = -1, firstLanding = -1, taken = -1;
    for (let d = 1; d <= 320; d++) {
      const [rep] = sim.advance(1);
      if (raided < 0 && sim.intents.some((i) => i.owner === chn && i.verb === 'strike' && i.origin === 'habit' && i.site >= 0 && g.sites[i.site].kind === 'airbase')) raided = d;
      most = Math.max(most, ashore());
      if (blockaded < 0 && shut() >= 0.5) blockaded = d;
      const sail = sim.intents.find((i) => i.owner === chn && i.verb === 'take' && i.issuedDay === s.day - 1 && g.regions[i.path[1]]?.kind === 'sea');
      if (sail && firstLanding < 0) {
        firstLanding = d;
        expect(seaStateIn(g, sail.path[1], s.day - 1).share).toBeGreaterThanOrEqual(0.85);
      }
      if (taken < 0 && rep.captures.some((c) => c.to === chn && g.homeOwner[c.region] === twn)) taken = d;
    }
    expect(raided, 'day of the first raid on an air base').toBeGreaterThan(0);
    expect(raided).toBeLessThanOrEqual(7);
    expect(most, 'most Chinese troops ashore on the island Taipei stands on').toBeGreaterThan(20_000);
    expect(blockaded).toBeGreaterThan(0);
    expect(blockaded).toBeLessThan(60);
    expect(firstLanding).toBeGreaterThan(blockaded);
    expect(taken).toBeGreaterThanOrEqual(firstLanding);
  }, 120_000);
});
