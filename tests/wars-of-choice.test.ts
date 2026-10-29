import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { read } from '../src/engine/will/read';
import { sayReasons } from '../src/engine/will/stakes';
import { COOL_DAYS, REVIEW_DAYS, level, press, type Level, type Press } from '../src/engine/will/will';
import { aimOf } from '../src/engine/aims';
import { rivalSeen } from '../src/engine/knowledge';
import { STANCE } from '../src/engine/world';
import { raw, sites } from '../tools/data';

// Apart from will.test.ts so the slowest case in the suite runs beside the rest of the will's.

/**
 * Two untouched years of one seed: China's presses as it decided them, when Taiwan first saw a gathering
 * after each, the day it stood down from ready after each stand-down, the war China started, and the world's fingerprint 30 days past the first press.
 */
function crisis(seed: number, days = 730) {
  const sim = createSim(raw, sites, { seed });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length, o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const chn = o('CHN'), twn = o('TWN');
  const presses: { day: number; p: Press }[] = [];
  const downs: { day: number; p: Press; eased: number }[] = [];
  let aimed = -1, seen = -1, war = -1, replayAt = '';
  for (let d = 0; d < days && war < 0; d++) {
    if ((s.day + chn) % REVIEW_DAYS === 0) {
      const p = press(read(sim.world, sim.tally, chn, sim.report(), sim.intents, sim.params));
      if (p) presses.push({ day: s.day, p });
      if (p && STOOD_DOWN.includes(p.why)) downs.push({ day: s.day, p, eased: -1 });
    }
    sim.advance(1);
    const down = downs[downs.length - 1];
    // China's patrols keep Taiwan watchful: easing is falling back below ready.
    if (down && down.eased < 0 && EASED.includes(level(s, O, twn, chn))) down.eased = s.day;
    if (aimOf(sim.world, chn)?.verb === 'take') {
      if (aimed < 0) aimed = s.day;
      if (seen < 0 && rivalSeen(sim.world, sim.tally, twn, chn)) seen = s.day;
    } else aimed = seen = -1;
    if (s.stance[chn * O + twn] === STANCE.war && s.started[chn * O + twn]) war = s.day;
    if (presses.length && d + 1 === presses[0].day + 30) replayAt = sim.fingerprint();
  }
  return { sim, presses, downs, aimed, seen, war, days, replayAt: replayAt || sim.fingerprint() };
}

const STOOD_DOWN: readonly Press['why'][] = ['deterred', 'window', 'home'];
const EASED: readonly Level[] = ['calm', 'watchful'];

describe('wars of choice', () => {
  it('are rare, have a motive and an opening, and come after a buildup the rival sees', () => {
    const runs = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => ({ seed, ...crisis(seed) }));
    const g = runs[0].sim.world.geo, twn = g.owners.findIndex((x) => x.iso === 'TWN');
    const pressed = runs.filter((r) => r.presses.some((x) => x.p.why === 'opening'));
    expect(pressed.length, 'seeds where China presses its claim').toBeGreaterThan(0);
    expect(pressed.length, 'seeds where China never presses').toBeLessThan(runs.length);
    for (const r of runs) {
      for (const { day, p } of r.presses.filter((x) => x.p.why === 'opening')) {
        expect(p.against, `seed ${r.seed} day ${day}`).toBe(twn);
        expect(p.opening.backers.length, `seed ${r.seed} day ${day}: who China expects to fight for Taiwan`).toBeGreaterThan(0);
        for (const b of p.opening.backers) expect(sayReasons(g, twn, b.stake.reasons), `seed ${r.seed}`).toMatch(/\w/);
      }
      if (r.war < 0) continue;
      expect(r.war - r.aimed, `seed ${r.seed}: days from aim to war`).toBeGreaterThanOrEqual(60);
      expect(r.seen, `seed ${r.seed}: Taiwan saw the gathering`).toBeGreaterThanOrEqual(0);
      expect(r.war - r.seen, `seed ${r.seed}: days Taiwan saw it coming`).toBeGreaterThanOrEqual(30);
    }
    expect(runs.filter((r) => r.war >= 0).length, 'seeds with a war').toBeLessThanOrEqual(runs.length / 2);
    const downs = runs.flatMap((r) => r.downs.map((x) => ({ seed: r.seed, end: r.days, ...x })));
    expect(downs.length, 'presses China stood down').toBeGreaterThan(0);
    for (const x of downs) {
      expect(x.p.orders.filter((y) => y.act.verb === 'move').length, `seed ${x.seed} day ${x.day}: gathered troops sent home`).toBeGreaterThan(0);
      if (x.day + COOL_DAYS + REVIEW_DAYS > x.end) continue;
      expect(x.eased, `seed ${x.seed}: Taiwan eased from ready after the stand-down on day ${x.day}`).toBeGreaterThan(0);
      expect(x.eased - x.day, `seed ${x.seed}: days until Taiwan eases`).toBeLessThanOrEqual(COOL_DAYS + REVIEW_DAYS);
    }
    const first = pressed[0];
    expect(crisis(first.seed, first.presses[0].day + 30).sim.fingerprint(), 'the same seed replayed to 30 days past its first press').toBe(first.replayAt);
  }, 900_000);
});
