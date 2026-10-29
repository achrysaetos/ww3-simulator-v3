import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { coastsOf } from '../src/engine/laws/shared';
import { whiteHulls } from '../src/engine/formations';
import { FOOTING, STANCE } from '../src/engine/world';
import { WHY } from '../src/engine/will/will';
import type { DayReport } from '../src/engine/report';
import { raw, sites } from '../tools/data';

const DAYS = 90, SLOW = 120_000;

/** An untouched run, day by day: every move China's will gives into Taiwan's waters, and each day's report. */
function run(setup: (sim: Sim, chn: number, twn: number) => void = () => {}, days = DAYS) {
  const sim = createSim(raw, sites, { seed: 1 });
  const g = sim.world.geo, s = sim.world.state, coasts = coastsOf(g);
  const chn = g.owners.findIndex((o) => o.iso === 'CHN'), twn = g.owners.findIndex((o) => o.iso === 'TWN');
  setup(sim, chn, twn);
  const seen = new Set(sim.intents.map((it) => it.id)), patrols: { day: number; to: number; hulls: number }[] = [], reps: DayReport[] = [];
  for (let d = 0; d < days; d++) {
    for (const it of sim.intents) {
      if (seen.has(it.id)) continue;
      seen.add(it.id);
      const to = it.path[it.path.length - 1];
      if (it.owner !== chn || it.verb !== 'move' || it.origin !== 'habit' || !coasts[to].includes(twn)) continue;
      const hulls = it.split.reduce((a, r) => a + r.people! / g.formations[s.forms.nameOf[r.slot]].perHull, 0)
        + it.forms.reduce((a, i) => a + whiteHulls(g, s, i), 0);
      patrols.push({ day: s.day, to, hulls });
    }
    reps.push(sim.advance(1)[0]);
  }
  const presence = reps.flatMap((r) => r.presence).filter((p) => p.by === chn && p.on === twn);
  return { sim, g, s, chn, twn, O: g.owners.length, patrols, reps, presence };
}

// Catches a pressure rung with no patrols, patrols that never move, a tempo that is a swarm, a patrol
// that starts a war, and a nation that patrols waters it does not press (designs/ladder.md R2).
describe('the pressure tempo: a nation at pressure keeps its coast guard in the rival\'s waters', () => {
  it('untouched, China sails a four-hull coast guard patrol to a fresh zone of Taiwan\'s waters every week, with 8.4 aircraft a day over it, met in every week, with no war', () => {
    const { g, s, chn, twn, O, patrols, reps, presence } = run();
    expect(patrols.length).toBeGreaterThanOrEqual(10);
    for (const p of patrols) expect(p.hulls).toBeCloseTo(4, 3);
    expect(new Set(patrols.map((p) => p.to)).size).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < patrols.length; i++) expect(patrols[i].day - patrols[i - 1].day).toBe(7);

    for (let week = 1; week < DAYS / 7; week++) {
      const days = reps.slice(week * 7, week * 7 + 7).flatMap((r) => r.presence).filter((p) => p.by === chn && p.on === twn);
      expect(days.length, `week ${week}`).toBeGreaterThan(0);
    }
    // The aircraft over the patrolled zone fly in at once; the hulls sail there over a day or two.
    for (const p of presence) {
      if (p.ships > 0) {
        expect(p.ships).toBeGreaterThan(3.9);
        expect(p.ships).toBeLessThan(4.1);
      }
      expect(p.met).toBe(true);
    }
    // About Taiwan's 2024 count, 3,070 aircraft in its air defence zone (8.4 a day): not none, not a swarm.
    for (const r of reps.slice(7)) {
      const aircraft = r.presence.filter((p) => p.by === chn && p.on === twn).reduce((a, p) => a + p.aircraft, 0);
      expect(aircraft).toBeGreaterThan(8);
      expect(aircraft).toBeLessThan(9);
    }
    for (let b = 0; b < O; b++) expect(s.stance[chn * O + b], g.owners[b].iso).not.toBe(STANCE.war);
    expect(s.footing[chn * O + twn]).toBe(FOOTING.pressure);
    expect(s.footing[twn * O + chn]).toBe(FOOTING.watchful);
    expect(s.why[twn * O + chn]).toBe(WHY.pressure);
  }, SLOW);

  it('a China that stands down from pressure sails no patrol, and the one already out goes home', () => {
    const calm = (sim: Sim, chn: number, twn: number) => sim.order({ owner: chn, origin: 'will', act: { verb: 'footing', toward: twn, footing: FOOTING.calm, why: WHY.none } });
    const never = run((sim, chn, twn) => expect(calm(sim, chn, twn).ok).toBe(true));
    expect(never.patrols).toHaveLength(0);
    expect(never.presence).toHaveLength(0);

    const later = run((sim, chn, twn) => { sim.advance(30); expect(calm(sim, chn, twn).ok).toBe(true); }, 30);
    expect(later.patrols).toHaveLength(0);
    expect(later.presence.length).toBeGreaterThan(0);
    expect(later.reps.slice(-10).flatMap((r) => r.presence).filter((p) => p.by === later.chn && p.on === later.twn)).toHaveLength(0);
  }, SLOW);

  it('a player China gets no patrols from the will', () => {
    const { patrols, presence } = run((sim, chn) => { sim.player = chn; });
    expect(patrols).toHaveLength(0);
    expect(presence).toHaveLength(0);
  }, SLOW);
});
