import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { declareWar } from '../src/engine/orders';
import { FOOTING, FORCE, KIND, cell, peopleIn, siteCell, type Footing } from '../src/engine/world';
import { WHY } from '../src/engine/will/will';
import { raw, sites } from '../tools/data';
import { setForce } from '../tools/setup';

const TROOPS = 60_000, ASHORE = 21, THREAT_DAYS = 30, REVIEW = 7;

function korea(nuclear: boolean) {
  const sim = createSim(raw, sites, { seed: 1 });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const kor = iso('KOR'), prk = iso('PRK'), usa = iso('USA');
  const kimchaek = g.regions.find((r) => r.name === 'Kimchaek')!.id;
  if (!nuclear) g.warheads[prk] = 0;
  // South Korea is the player, so only North Korea's will answers what stands on its land.
  sim.player = kor;
  declareWar(s, O, kor, prk);
  setForce(sim, kimchaek, kor, FORCE.troops, TROOPS);
  return { sim, g, s, O, kor, prk, usa, kimchaek };
}

/** The share of a nation's people backing the war, over its regions. */
function warShare(sim: Sim, o: number): number {
  const { geo: g, state: s } = sim.world;
  let people = 0, war = 0;
  for (const r of g.regions) {
    if (g.homeOwner[r.id] !== o) continue;
    people += peopleIn(s, r.id);
    war += s.amount[cell(r.id, KIND.war)];
  }
  return people > 0 ? war / people : 0;
}

/** Where war support has moved by in `days`, at its nation's pace, from a pull of `by` held from day 0. */
const settled = (sim: Sim, o: number, by: number, days: number) => {
  const tau = sim.params.beliefTauDays / Math.max(0.05, sim.world.geo.pressFreedom[o]);
  return by * (1 - (1 - 1 / tau) ** days);
};

// Catches a threat that destroys anything, a dread that outlasts the threat, one that bites on the
// wrong people, an AI that threatens without troops on its land, and a player's order that does
// nothing (designs/ladder.md R6).
describe('nuclear threat: the threat bites through will, not bombs', () => {
  it('North Korea threatens South Korea within one review of its troops ashore, and withdraws 30 days after they leave', () => {
    const { sim, s, O, kor, prk, usa, kimchaek } = korea(true);
    const twin = korea(false);
    let threatDay = -1;
    for (let d = 0; d < ASHORE && threatDay < 0; d++) {
      sim.advance(1);
      twin.sim.advance(1);
      if (s.footing[prk * O + kor] === FOOTING.threat) threatDay = s.day;
    }
    expect(threatDay, 'North Korea threatens').toBeGreaterThan(0);
    expect(threatDay, 'within one review').toBeLessThanOrEqual(REVIEW + 1);
    expect(s.why[prk * O + kor]).toBe(WHY.nuclear);
    expect(twin.s.footing[prk * O + kor]).not.toBe(FOOTING.threat);
    const line = s.chronicle.lines.find((l) => l.day === s.footingDay[prk * O + kor] && /threatens you with nuclear weapons/.test(l.text));
    expect(line?.big, 'a headline, dated the day the threat was made').toBe(true);

    sim.advance(ASHORE);
    twin.sim.advance(ASHORE);
    const held = s.day - threatDay;
    for (const o of [kor, usa]) {
      const gap = warShare(twin.sim, o) - warShare(sim, o);
      expect(gap, sim.world.geo.owners[o].iso).toBeGreaterThan(0.6 * settled(sim, o, sim.params.dread, held));
      expect(gap, sim.world.geo.owners[o].iso).toBeLessThan(1.4 * settled(sim, o, sim.params.dread, held));
    }
    for (let k = 0; k < sim.world.geo.sites.length; k++) {
      expect(s.amount[siteCell(sim.world.geo, k)], `site ${k}`).toBeCloseTo(twin.s.amount[siteCell(twin.g, k)], 6);
    }
    for (const r of sim.world.geo.regions) expect(s.amount[cell(r.id, KIND.wrecked)], r.name).toBeCloseTo(twin.s.amount[cell(r.id, KIND.wrecked)], 3);

    expect(s.invaded[prk], 'the troops still stand ashore').toBeGreaterThanOrEqual(s.day - 2);
    setForce(sim, kimchaek, kor, FORCE.troops, 0);
    sim.advance(1);
    const left = s.invaded[prk];
    let withdrawn = -1;
    for (let d = 0; d < THREAT_DAYS + 2 * REVIEW && withdrawn < 0; d++) {
      sim.advance(1);
      if (s.footing[prk * O + kor] !== FOOTING.threat) withdrawn = s.day;
    }
    expect(withdrawn - left, 'withdrawn 30 days after the last troops left').toBeGreaterThanOrEqual(THREAT_DAYS);
    expect(withdrawn - left).toBeLessThanOrEqual(THREAT_DAYS + REVIEW + 1);
    expect(s.chronicle.lines.some((l) => l.day === s.footingDay[prk * O + kor] && /withdraws its nuclear threat against you/.test(l.text))).toBe(true);
  }, 120_000);

  it("the player threatens by the order: the rival's war support falls while it stands and recovers once withdrawn; a nation without warheads cannot", () => {
    const peace = () => {
      const sim = createSim(raw, sites, { seed: 1 });
      const g = sim.world.geo, iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
      sim.player = iso('CHN');
      return { sim, chn: iso('CHN'), twn: iso('TWN'), kor: iso('KOR') };
    };
    const one = peace(), twin = peace(), { sim, chn, twn, kor } = one;
    const threat = (footing: Footing) => sim.order({ owner: chn, origin: 'will', act: { verb: 'footing', toward: twn, footing, why: WHY.nuclear } });
    expect(sim.order({ owner: kor, origin: 'will', act: { verb: 'footing', toward: twn, footing: FOOTING.threat, why: WHY.nuclear } }).ok).toBe(false);
    expect(threat(FOOTING.threat).ok).toBe(true);
    sim.advance(THREAT_DAYS);
    twin.sim.advance(THREAT_DAYS);
    const held = warShare(twin.sim, twn) - warShare(sim, twn);
    expect(held).toBeGreaterThan(0.6 * settled(sim, twn, sim.params.dread, THREAT_DAYS));
    expect(sim.world.state.favour[twn * sim.world.geo.owners.length + chn]).toBeLessThan(twin.sim.world.state.favour[twn * sim.world.geo.owners.length + chn]);
    expect(threat(sim.world.geo.floor[chn * sim.world.geo.owners.length + twn] as Footing).ok).toBe(true);
    sim.advance(2 * THREAT_DAYS);
    twin.sim.advance(2 * THREAT_DAYS);
    expect(warShare(twin.sim, twn) - warShare(sim, twn), 'the dread fades once withdrawn').toBeLessThan(held / 2);
  }, 120_000);
});
