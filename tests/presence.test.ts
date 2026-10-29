import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { distanceKm } from '../src/engine/laws/shared';
import { FOOTING, FORCE, KIND, MAX_FORMATIONS, STANCE, cell, seatHolder } from '../src/engine/world';
import { postureOf } from '../src/engine/postures';
import { WHY, level } from '../src/engine/will/will';
import { raw, sites } from '../tools/data';
import { setForce } from '../tools/setup';

const DAYS = 30, DETACHMENT = 2000;

function world() {
  const sim = createSim(raw, sites, { seed: 1 });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const chn = iso('CHN'), twn = iso('TWN');
  const magong = g.regions.find((r) => r.name === 'Taiwan Strait off Magong')!.id;
  // China is the player, so its will sails no patrols of its own (tests/ladder.test.ts): only this test's forces stand in Taiwan's waters.
  sim.player = chn;
  return { sim, g, s, O, chn, twn, magong };
}

/** Taiwan's wings on defend within meetKm of the zone: the formations that meet what stands in it. */
function meeting(sim: Sim, twn: number, zone: number): number[] {
  const { geo: g, state: s } = sim.world, out: number[] = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (s.forms.alive[i] && s.forms.owner[i] === twn && postureOf(s.forms, i) === 'defend' && distanceKm(g, s.forms.region[i], zone) <= sim.params.meetKm) out.push(i);
  }
  return out;
}

const treasury = (sim: Sim, o: number) => sim.world.state.amount[cell(seatHolder(sim.world.geo, o), KIND.money)];

// Catches a grey-zone patrol that costs its target nothing, wears far wings, reads the intruder's
// orders instead of its forces, starts a war, or goes unseen (designs/ladder.md R1).
describe('presence: forces of a nation at peace in another nation\'s waters', () => {
  it('China starts at pressure toward Taiwan, its floor, and Taiwan is calm', () => {
    const { s, g, O, chn, twn } = world();
    expect(s.footing[chn * O + twn]).toBe(FOOTING.pressure);
    expect(g.floor[chn * O + twn]).toBe(FOOTING.pressure);
    expect(level(s, O, chn, twn)).toBe('pressure');
    expect(s.footing[twn * O + chn]).toBe(FOOTING.calm);
  });

  it('a Chinese patrol south of Kaohsiung wears the wings that meet it and no others, costs Taiwan what it met, and makes Taiwan watchful, with no war', () => {
    const quiet = world(), pressed = world();
    const { sim, g, s, O, chn, twn } = pressed;
    const zone = g.regions.find((r) => r.name === 'South China Sea south of Kaohsiung')!.id;
    setForce(sim, zone, chn, FORCE.ships, DETACHMENT);
    const reps = sim.advance(DAYS);
    quiet.sim.advance(DAYS);

    const near = meeting(sim, twn, zone);
    expect(near.length).toBeGreaterThan(0);
    for (const i of near) expect(s.forms.readiness[i], `wing ${i}`).toBeLessThan(quiet.s.forms.readiness[i] - 1e-4);
    const far = [...Array(MAX_FORMATIONS).keys()].filter((i) => s.forms.alive[i] && s.forms.owner[i] === twn && !near.includes(i) && s.forms.arm[i] === FORCE.planes);
    expect(far.length).toBeGreaterThan(0);
    for (const i of far) expect(s.forms.readiness[i]).toBeCloseTo(quiet.s.forms.readiness[i], 6);

    const cost = reps.flatMap((r) => r.presence).filter((p) => p.by === chn && p.on === twn).reduce((a, p) => a + p.usd, 0);
    expect(cost).toBeCloseTo(DAYS * (sim.params.meetUsd * DETACHMENT) / 1000, -3);
    expect(quiet.sim.world.state.day).toBe(s.day);
    expect(treasury(quiet.sim, twn) - treasury(sim, twn)).toBeCloseTo(cost, -4);

    for (let b = 0; b < O; b++) expect(s.stance[twn * O + b], g.owners[b].iso).toBe(quiet.s.stance[twn * O + b]);
    expect(s.footing[twn * O + chn]).toBe(FOOTING.watchful);
    expect(s.why[twn * O + chn]).toBe(WHY.pressure);
    expect(quiet.s.footing[twn * O + chn]).toBe(FOOTING.calm);
    expect(s.footing[chn * O + twn]).toBe(FOOTING.pressure);
  });

  it('a patrol sailed there by order is met as one put there by hand, said weekly, and the same run twice is the same world', () => {
    const run = () => {
      const { sim, g, s, chn, twn, magong } = world();
      const bureau = g.formations.findIndex((d) => d.name === 'China Coast Guard East Sea Bureau');
      const slot = [...Array(MAX_FORMATIONS).keys()].find((i) => s.forms.alive[i] && s.forms.nameOf[i] === bureau)!;
      expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: [{ slot, gen: s.forms.gen[slot], people: DETACHMENT }], to: magong } }).ok).toBe(true);
      const reps = sim.advance(DAYS);
      return { sim, reps, chn, twn, magong };
    };
    const one = run(), two = run();
    expect(two.sim.fingerprint()).toBe(one.sim.fingerprint());

    const there = one.reps.flatMap((r) => r.presence).filter((p) => p.zone === one.magong && p.by === one.chn);
    expect(there.length).toBeGreaterThan(7);
    const hulls = DETACHMENT / one.sim.world.geo.formations.find((d) => d.name === 'China Coast Guard East Sea Bureau')!.perHull;
    for (const p of there) {
      expect(p).toMatchObject({ on: one.twn, met: true });
      expect(p.weight).toBeCloseTo(DETACHMENT, -1);
      expect(p.usd).toBeCloseTo((one.sim.params.meetUsd * p.weight) / 1000, 0);
      expect(p.ships).toBeCloseTo(hulls, 0);
    }
    const said = one.reps.flatMap((r) => r.words).filter((x) => x.kind === 'pressure');
    expect(said.length).toBeGreaterThan(0);
    expect(said[said.length - 1]).toMatchObject({ owner: one.chn, toward: one.twn });
    expect(one.sim.world.state.stance[one.chn * one.sim.world.geo.owners.length + one.twn]).toBe(STANCE.peace);
  });

  it('forces in waters a nation shares with another stand at home unless it presses that nation', () => {
    const { sim, g, s, O, chn, twn } = world();
    const xiamen = g.regions.find((r) => r.name === 'Taiwan Strait off Xiamen')!.id;
    setForce(sim, xiamen, chn, FORCE.ships, DETACHMENT);
    expect(sim.advance(1)[0].presence.filter((p) => p.zone === xiamen)).toHaveLength(1);
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'footing', toward: twn, footing: FOOTING.calm, why: WHY.none } }).ok).toBe(true);
    expect(sim.advance(1)[0].presence.filter((p) => p.zone === xiamen)).toHaveLength(0);
    expect(s.footing[chn * O + twn]).toBe(FOOTING.calm);
  });
});
