import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { coastsOf } from '../src/engine/laws/shared';
import { whiteHulls } from '../src/engine/formations';
import { COMMIT, FOOTING, STANCE } from '../src/engine/world';
import { read } from '../src/engine/will/read';
import { sayReasons } from '../src/engine/will/stakes';
import { COOL_DAYS, REVIEW_DAYS, WHY, level, press, type Level, type Press } from '../src/engine/will/will';
import { aimOf } from '../src/engine/aims';
import { rivalSeen } from '../src/engine/knowledge';
import { sayWord } from '../src/engine/chronicle';
import type { DayReport, StepWord } from '../src/engine/report';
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

/**
 * Two untouched years of one seed: China's presses as it decided them, its steps on the ladder as it
 * said them, the nations whose ships escorted each quarantine's tankers, the day Taiwan stood down from
 * ready after each step down, the wars China started with the days since its aim, and the world's
 * fingerprint 30 days past the first press.
 */
function crisis(seed: number, days = 730) {
  const sim = createSim(raw, sites, { seed });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length, o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const chn = o('CHN'), twn = o('TWN');
  const presses: { day: number; p: Press }[] = [];
  const downs: { day: number; p: Press; eased: number }[] = [];
  const steps: { day: number; w: StepWord; text: string | null; floor: number }[] = [], escorts = new Set<number>(), wars: { day: number; since: number }[] = [];
  let aimed = -1, seen = -1, replayAt = '';
  for (let d = 0; d < days; d++) {
    if ((s.day + chn) % REVIEW_DAYS === 0) {
      const p = press(read(sim.world, sim.tally, chn, sim.report(), sim.intents, sim.params));
      if (p) presses.push({ day: s.day, p });
      if (p && STOOD_DOWN.includes(p.why)) downs.push({ day: s.day, p, eased: -1 });
    }
    const r = sim.advance(1)[0];
    for (const w of r.words) {
      if (w.kind === 'step') steps.push({ day: s.day, w, text: sayWord(sim.world, sim.tally, w, twn), floor: -1 });
      if (w.kind === 'quarantine') for (const e of w.escorts) escorts.add(e);
    }
    for (const x of steps) if (x.floor < 0 && x.w.to === 'floor' && s.footing[chn * O + twn] === g.floor[chn * O + twn]) x.floor = s.day;
    const down = downs[downs.length - 1];
    // China's patrols keep Taiwan watchful: easing is falling back below ready.
    if (down && down.eased < 0 && EASED.includes(level(s, O, twn, chn))) down.eased = s.day;
    if (aimOf(sim.world, chn)?.verb === 'take') {
      if (aimed < 0) aimed = s.day;
      if (seen < 0 && rivalSeen(sim.world, sim.tally, twn, chn)) seen = s.day;
    } else if (!wars.length) aimed = seen = -1;
    if (s.stance[chn * O + twn] === STANCE.war && s.started[chn * O + twn] && !wars.length) wars.push({ day: s.day, since: s.day - aimed });
    if (presses.length && d + 1 === presses[0].day + 30) replayAt = sim.fingerprint();
  }
  return { sim, presses, downs, steps, escorts, wars, aimed, seen, days, replayAt: replayAt || sim.fingerprint() };
}

const STOOD_DOWN: readonly Press['why'][] = ['deterred', 'escorted', 'window', 'home'];
const EASED: readonly Level[] = ['calm', 'watchful'];
/** Seed 10 holds the sweep's readable crisis (tools/crises.ts): a press deterred into a quarantine that escorts break. */
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 10];

// Catches wars without a motive or a buildup the rival sees, a quarantine without a why or its
// backers, a stand-down without a why, a quarantine left standing or climbed again inside the
// cooldown, and a quarantine that never comes or comes in every seed (designs/ladder.md R5).
describe('the ladder, untouched over two years', () => {
  it('China presses rarely and after a buildup Taiwan sees, quarantines when the backers it reads would not fight one, and every step names its why', () => {
    const runs = SEEDS.map((seed) => ({ seed, ...crisis(seed) }));
    const g = runs[0].sim.world.geo, twn = g.owners.findIndex((x) => x.iso === 'TWN'), usa = g.owners.findIndex((x) => x.iso === 'USA');
    const pressed = runs.filter((r) => r.presses.some((x) => x.p.why === 'opening'));
    expect(pressed.length, 'seeds where China presses its claim').toBeGreaterThan(0);
    expect(pressed.length, 'seeds where China never presses').toBeLessThan(runs.length);
    for (const r of runs) {
      for (const { day, p } of r.presses.filter((x) => x.p.why === 'opening')) {
        expect(p.against, `seed ${r.seed} day ${day}`).toBe(twn);
        expect(p.opening.backers.length, `seed ${r.seed} day ${day}: who China expects to fight for Taiwan`).toBeGreaterThan(0);
        for (const b of p.opening.backers) expect(sayReasons(g, twn, b.stake.reasons), `seed ${r.seed}`).toMatch(/\w/);
      }
      for (const w of r.wars) {
        expect(w.since, `seed ${r.seed}: days from aim to war`).toBeGreaterThanOrEqual(60);
        expect(w.day - r.seen, `seed ${r.seed}: days Taiwan saw it coming`).toBeGreaterThanOrEqual(30);
      }
      for (const { day, w, text, floor } of r.steps) {
        const at = `seed ${r.seed} day ${day}`;
        expect(text, `${at}: Taiwan hears the step`).toMatch(/\w/);
        if (w.to === 'quarantine') {
          expect(w.why, at).toBe('unbacked');
          expect(w.backers.length, `${at}: the backers China read`).toBeGreaterThan(0);
          for (const x of w.backers) {
            expect(x.level, `${at}: ${g.owners[x.b].iso} would not fight a quarantine`).toBe(COMMIT.none);
            expect(text, at).toContain(g.owners[x.b].name);
          }
          continue;
        }
        expect(['deterred', 'escorted', 'window', 'home'], at).toContain(w.why);
        if (w.why === 'deterred' || w.why === 'escorted') expect(w.backers.length, `${at}: who deterred or escorted`).toBeGreaterThan(0);
        if (w.rung === 'quarantine') expect(floor, `${at}: the quarantine is lifted the day China says so`).toBe(day);
        const again = r.presses.find((x) => x.p.why === 'opening' && x.day > day);
        if (again) expect(again.day - day, `${at}: days until China presses again`).toBeGreaterThanOrEqual(365);
      }
    }
    expect(runs.filter((r) => r.wars.length).length, 'seeds with a war').toBeLessThanOrEqual(runs.length / 2);
    const quarantined = runs.filter((r) => r.steps.some((x) => x.w.to === 'quarantine'));
    expect(quarantined.length, 'seeds with a quarantine').toBeGreaterThan(0);
    expect(quarantined.length, 'seeds with none').toBeLessThan(runs.length);
    const story = runs.find((r) => r.seed === 10)!, lifted = story.steps.find((x) => x.w.to === 'floor')!;
    expect(story.steps.map((x) => `${x.w.rung}>${x.w.to}:${x.w.why}`), 'seed 10: deterred, quarantined, escorted, stood down').toEqual(['press>quarantine:unbacked', 'quarantine>floor:escorted']);
    expect(story.escorts.has(usa), 'seed 10: US ships escort the tankers').toBe(true);
    expect(lifted.w.backers.map((x) => x.b), 'seed 10: the escorts China names').toContain(usa);
    expect(lifted.text, 'seed 10: the stand-down line').toMatch(/^China lifts its quarantine of you and stands down its forces at Quanzhou: the United States' ships and yours escort your tankers through its cordon\.$/);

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
