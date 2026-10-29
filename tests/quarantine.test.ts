import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { COMMIT, FOOTING, FORCE, GOOD, GOODS, MAX_FORMATIONS, STANCE } from '../src/engine/world';
import { TALLY, forcesAt } from '../src/engine/formations';
import { turnedBack } from '../src/engine/laws/sea';
import { watersOf } from '../src/engine/laws/shared';
import { whyGood } from '../src/engine/why';
import { STATECRAFT, bans } from '../src/engine/statecraft';
import { read } from '../src/engine/will/read';
import { WHY } from '../src/engine/will/will';
import { opening, stake } from '../src/engine/will/stakes';
import type { DayReport } from '../src/engine/report';
import { raw, sites } from '../tools/data';
import { setForce } from '../tools/setup';

const DAYS = 40, ESCORT = 3000;

/** Seed 1 with China the player; `habits` false holds every other nation's will still, so only the law acts. */
function world(quarantine: boolean, habits = true) {
  const sim = createSim(raw, sites, { seed: 1, habits });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const chn = iso('CHN'), twn = iso('TWN'), usa = iso('USA');
  // China is the player, so its will gives no orders of its own: only the quarantine stands in Taiwan's waters.
  sim.player = chn;
  const bureau = g.formations.findIndex((d) => d.name === 'China Coast Guard East Sea Bureau');
  const slot = [...Array(MAX_FORMATIONS).keys()].find((i) => s.forms.alive[i] && s.forms.nameOf[i] === bureau)!;
  const kaohsiung = g.regions.find((r) => r.name === 'Kaohsiung')!.id;
  const issued = quarantine ? sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: [{ slot, gen: s.forms.gen[slot] }], coast: kaohsiung, quarantine: true } }) : null;
  return { sim, g, s, O, chn, twn, usa, issued };
}

/** Taiwan's people-weighted share of its energy (and food) need met on a report's day. */
function met(sim: Sim, rep: DayReport, twn: number, of: 'energyMet' | 'foodMet'): number {
  const g = sim.world.geo, s = sim.world.state;
  let n = 0, got = 0;
  for (const r of g.regions) if (r.kind === 'land' && s.holder[r.id] === twn) { n += r.people0; got += r.people0 * rep[of][r.id]; }
  return got / n;
}

/** The zones of Taiwan's waters China's ships stand in. */
const cordon = (sim: Sim, chn: number, twn: number) => watersOf(sim.world.geo)[twn].filter((z) => forcesAt(sim.tally, sim.world.geo.owners.length, z, chn, TALLY.sailors) >= 1);

// Catches a quarantine that is secretly war, one that cuts food or chips, escorts that do nothing,
// and a cut the why-chain cannot trace to the nation that made it (designs/ladder.md R3).
describe('quarantine: a nation at peace inspects another\'s energy shipping', () => {
  it('China\'s coast guard quarantines Taiwan for 40 days: no war, Taiwan\'s energy runs down while its food and chips flow', () => {
    const q = world(true, false), quiet = world(false, false);
    expect(q.issued).toMatchObject({ ok: true });
    expect(q.issued!.ok && q.issued!.note).toMatch(/^quarantining from \d+ sea zones, not war$/);
    const reps = q.sim.advance(DAYS), calm = quiet.sim.advance(DAYS);
    const { s, O, chn, twn } = q;

    for (let b = 0; b < O; b++) expect(s.stance[chn * O + b], q.g.owners[b].iso).toBe(quiet.s.stance[chn * O + b]);
    expect(s.stance[chn * O + twn]).toBe(STANCE.peace);
    expect(s.started[chn * O + twn]).toBe(0);
    expect(s.footing[chn * O + twn]).toBe(FOOTING.quarantine);
    expect(cordon(q.sim, chn, twn).length).toBeGreaterThan(4);

    const last = reps[DAYS - 1];
    expect(turnedBack(q.g, s, last, twn)).toBeGreaterThan(0.6);
    expect(turnedBack(quiet.g, quiet.s, calm[DAYS - 1], twn)).toBe(0);
    const gas = (rep: DayReport) => rep.imports[twn * GOODS + GOOD.gas];
    expect(gas(reps[20])).toBeLessThan(0.4 * gas(calm[20]));
    expect(met(q.sim, last, twn, 'energyMet')).toBeLessThan(met(quiet.sim, calm[DAYS - 1], twn, 'energyMet') - 0.1);

    // Food and chips pass the inspections: on day 10, before the grid fails, they trade as in the quiet world.
    for (const k of [GOOD.food, GOOD.chips]) {
      const i = twn * GOODS + k;
      expect((reps[10].imports[i] + reps[10].exports[i]) / (calm[10].imports[i] + calm[10].exports[i]), `good ${k}`).toBeCloseTo(1, 2);
    }
    expect(met(q.sim, last, twn, 'foodMet')).toBeGreaterThanOrEqual(met(quiet.sim, calm[DAYS - 1], twn, 'foodMet') - 1e-6);
  }, 120_000);

  it('Taiwan\'s ships, and its partner\'s, sailed into the inspected zones escort the tankers through', () => {
    const turned = (escort: 'none' | 'own' | 'partner') => {
      const { sim, g, s, chn, twn, usa } = world(true, false);
      sim.advance(10);
      if (escort !== 'none') for (const z of cordon(sim, chn, twn)) setForce(sim, z, escort === 'own' ? twn : usa, FORCE.ships, ESCORT);
      const reps = sim.advance(10);
      return turnedBack(g, s, reps[9], twn);
    };
    const alone = turned('none'), own = turned('own'), partner = turned('partner');
    expect(alone).toBeGreaterThan(0.6);
    expect(own).toBeLessThan(alone / 2);
    expect(partner).toBeLessThan(alone / 2);
  }, 120_000);

  it('an AI China\'s quarantine stands: its will neither recalls the cordon nor starts a war', () => {
    const { sim, s, O, chn, twn } = world(true);
    sim.player = twn;
    sim.advance(5);
    const zones = cordon(sim, chn, twn).length;
    sim.advance(30);
    expect(zones).toBeGreaterThan(4);
    expect(s.footing[chn * O + twn]).toBe(FOOTING.quarantine);
    expect(s.stance[chn * O + twn]).toBe(STANCE.peace);
    expect(cordon(sim, chn, twn).length).toBeGreaterThanOrEqual(zones);
  }, 120_000);

  it('the why-chain of Taiwan\'s gas names China\'s quarantine, and the same run twice is the same world', () => {
    const one = world(true, false), two = world(true, false);
    const reps = one.sim.advance(15);
    two.sim.advance(15);
    expect(two.sim.fingerprint()).toBe(one.sim.fingerprint());
    const { sim, g, s, twn } = one, rep = reps[14];
    const port = g.lanes.find((l) => l.purpose === 'import' && s.holder[l.to] === twn && rep.laneInspected[l.id] > 0.5 && g.goods.laneShare[l.id * GOODS + GOOD.gas] > 0)!.to;
    const steps = whyGood(sim.world, sim.tally, sim.params, sim.causes, rep, sim.intents, port, GOOD.gas).map((x) => x.text);
    expect(steps.join(' ')).toMatch(/China's quarantine turns back \d+% of the energy cargo bound for .+; food and other goods pass\./);
    expect(rep.laneInspected.some((x) => x > 0)).toBe(true);
  }, 120_000);
});


/** The zones of Taiwan's waters on an import lane the quarantine turns tankers back on, where `o`'s ships stand. */
const escorted = (sim: Sim, rep: DayReport, o: number, twn: number) => {
  const g = sim.world.geo, s = sim.world.state;
  const inspected = new Set(g.lanes.filter((l) => l.purpose === 'import' && s.holder[l.to] === twn && rep.laneInspected[l.id] > 0).flatMap((l) => l.via));
  return watersOf(g)[twn].filter((z) => inspected.has(z) && forcesAt(sim.tally, g.owners.length, z, o, TALLY.sailors) >= 1);
};

// Catches answers that never come (no escort, no ban), a ban drawn by no grievance, escorts that stay
// after the quarantine is lifted, and a blockade reading that ignores the ships in its way (ladder.md R4).
describe('answers to a quarantine: escorts, a chip ban and a tripwire', () => {
  it('within 14 days of the player China\'s quarantine, Taiwan and the US stand ready and US fleets escort in an inspected zone', () => {
    const { sim, s, O, chn, twn, usa } = world(true);
    let day = -1;
    for (let d = 1; d <= 14 && day < 0; d++) if (escorted(sim, sim.advance(1)[0], usa, twn).length) day = d;
    expect(day).toBeGreaterThan(0);
    for (const o of [twn, usa]) {
      expect(s.footing[o * O + chn], sim.world.geo.owners[o].iso).toBe(FOOTING.ready);
      expect(s.why[o * O + chn]).toBe(WHY.quarantine);
    }
    expect(s.stance[usa * O + chn]).toBe(STANCE.peace);
    const lines = s.chronicle.lines.map((l) => l.text);
    expect(lines).toContain('The United States answers your quarantine of Taiwan: it stands ready, and its fleets sail to escort Taiwan\'s tankers through the cordon.');
    expect(s.chronicle.lines.find((l) => l.text.startsWith('The United States answers'))!.big).toBe(true);
    sim.advance(7);
    expect(lines.concat(s.chronicle.lines.map((l) => l.text)).some((l) => /^Quarantine of Taiwan, week 2: .+ Taiwan's and the United States' ships escort its tankers\./.test(l))).toBe(true);
  }, 120_000);

  it('told to Taiwan, the US answer reads "China\'s quarantine" and China\'s quarantine ships are not counted again as pressure', () => {
    const { sim, s, chn, twn } = world(true);
    sim.player = twn;
    const from = s.chronicle.lines.length;
    sim.advance(21);
    const lines = s.chronicle.lines.slice(from).map((l) => l.text);
    expect(lines).toContain('The United States answers China\'s quarantine: it stands ready, and its fleets sail to escort your tankers through the cordon.');
    expect(lines.some((l) => /^Quarantine, week \d+: China turned back/.test(l)), 'the weekly quarantine line').toBe(true);
    expect(lines.filter((l) => /China's forces in your waters this week/.test(l)), 'no presence line beside it').toEqual([]);
    expect(s.footing[chn * sim.world.geo.owners.length + twn]).toBe(FOOTING.quarantine);
  }, 120_000);

  it('Taiwan bans its chips to China once its favour is under the line, and not without the quarantine', () => {
    const q = world(true), quiet = world(false);
    let banned = -1;
    for (let d = 1; d <= 14 && banned < 0; d++) {
      q.sim.advance(1);
      if (bans(q.g, q.s, q.twn, q.chn).includes(GOOD.chips)) banned = d;
    }
    expect(banned).toBeGreaterThan(0);
    expect(q.s.favour[q.twn * q.O + q.chn]).toBeLessThan(STATECRAFT.retaliateLine.value);
    expect(q.s.chronicle.lines.some((l) => /^Taiwan stops selling you chips over your quarantine; \d+% of its people view you favourably\.$/.test(l.text))).toBe(true);
    quiet.sim.advance(14);
    expect(quiet.s.favour[quiet.twn * quiet.O + quiet.chn]).toBeLessThan(STATECRAFT.retaliateLine.value);
    expect(bans(quiet.g, quiet.s, quiet.twn, quiet.chn)).toEqual([]);
  }, 120_000);

  it('with US ships in the zones, China\'s blockade opening lists the US at full with an own reason; before they come it does not', () => {
    const { sim, g, chn, twn, usa } = world(true);
    const backer = () => {
      const rd = read(sim.world, sim.tally, chn, sim.report(), sim.intents, sim.params);
      return opening(rd, twn, g.capital[twn], 'blockade').backers.find((x) => x.b === usa);
    };
    sim.advance(2);
    expect(backer()?.stake.reasons.some((x) => x.row === 'own') ?? false).toBe(false);
    sim.advance(18);
    expect(escorted(sim, sim.report(), usa, twn).length).toBeGreaterThan(0);
    const us = backer()!;
    expect(us.stake.level).toBe(COMMIT.full);
    expect(us.stake.reasons.find((x) => x.row === 'own')).toMatchObject({ for: usa });
    expect(watersOf(g)[twn]).toContain(us.stake.reasons.find((x) => x.row === 'own')!.place);
  }, 120_000);

  it('the US stake against China counts the months of a quarantine turning back most of Taiwan\'s energy', () => {
    const q = world(true), quiet = world(false);
    q.sim.advance(6);
    quiet.sim.advance(6);
    const reasons = (x: typeof q) => stake(read(x.sim.world, x.sim.tally, x.usa, x.sim.report(), x.sim.intents, x.sim.params), x.usa, x.chn).reasons;
    expect(turnedBack(q.g, q.s, q.sim.report(), q.twn)).toBeGreaterThan(0.5);
    expect(reasons(q).find((x) => x.row === 'blockaded')).toMatchObject({ for: q.twn });
    expect(reasons(quiet).some((x) => x.row === 'blockaded')).toBe(false);
  }, 120_000);

  it('once the quarantine is lifted the escorts sail home and the bans are lifted', () => {
    const { sim, s, O, chn, twn, usa, g } = world(true);
    sim.advance(21);
    expect(escorted(sim, sim.report(), usa, twn).length).toBeGreaterThan(0);
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'footing', toward: twn, footing: g.floor[chn * O + twn] as never, why: 0 } })).toMatchObject({ ok: true });
    sim.advance(21);
    const waters = watersOf(g)[twn];
    for (const o of [usa, twn]) expect(waters.filter((z) => forcesAt(sim.tally, O, z, o, TALLY.sailors) >= 1), g.owners[o].iso).toEqual([]);
    expect(bans(g, s, twn, chn)).toEqual([]);
    expect(bans(g, s, usa, chn)).toEqual([]);
  }, 120_000);
});
