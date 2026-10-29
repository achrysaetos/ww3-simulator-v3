import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { battlesOf, liveBattles, strengths } from '../src/engine/battles';
import { formationsAt } from '../src/engine/formations';
import { FORCE, STANCE } from '../src/engine/world';
import { raw, sites } from '../tools/data';
import { setForce } from '../tools/setup';

function kinmenFight(veterans = 0) {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, f = s.forms, O = g.owners.length;
  const iso = (c: string) => g.owners.findIndex((o) => o.iso === c);
  const chn = iso('CHN'), twn = iso('TWN');
  s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
  const kinmen = raw.orbat.rows.find((x) => x.name === 'Kinmen Defense Command')!.region;
  setForce(sim, kinmen, chn, FORCE.troops, 20_000);
  sim.advance(1);
  for (const i of formationsAt(f, kinmen, chn)) f.seasoned[i] = veterans;
  return { sim, g, s, f, O, chn, twn, kinmen };
}

describe('battles', () => {
  it('a landing on Kinmen is one battle with a day-by-day log, its moments, an outcome and the formations that lived through it', () => {
    const { sim, s, f, O, chn, twn, kinmen } = kinmenFight();
    const b = s.battles.find((x) => x.region === kinmen)!;
    expect(b.sides).toEqual([chn, twn]);
    expect(liveBattles(s, O, twn)).toContain(b);
    const defender = formationsAt(f, kinmen, twn)[0];
    for (let d = 0; d < 60 && b.ended < 0; d++) sim.advance(1);
    expect(b.ended).toBeGreaterThan(0);
    expect(['taken', 'held']).toContain(b.outcome);
    expect(b.log.length).toBe(2);
    expect(b.beats.length).toBeGreaterThan(0);
    const survivor = [...Array(b.forms.length / 2).keys()].map((k) => b.forms[k * 2]).find((i) => f.alive[i] && f.seasoned[i] > 0)!;
    expect(survivor).toBeGreaterThanOrEqual(0);
    expect(battlesOf(s, survivor)).toContain(b);
    void defender;
    console.log(b.outcome, b.ended - b.started, 'days', b.beats.map((x) => `${x.kind}:${x.side}`).join(' '));
  }, 60_000);

  it('counts each side\'s losses over the whole battle, the same as its people killed, wounded and taken, and a save keeps them', () => {
    const { sim, s, chn, twn, kinmen } = kinmenFight();
    const b = s.battles.find((x) => x.region === kinmen)!;
    let mid: unknown = null;
    for (let d = 0; d < 60 && b.ended < 0; d++) {
      sim.advance(1);
      if (!mid && d === 2) mid = sim.save();
    }
    expect(b.ended).toBeGreaterThan(0);
    expect(b.lost[0]).toBeGreaterThan(1000);
    expect(b.lost[1]).toBeGreaterThan(100);
    expect(b.lost[0], 'the war began with this battle').toBeCloseTo(s.casualties[chn], -1);
    const civilians = s.casualties[twn] - b.lost[1];
    expect(civilians, 'Taiwan\'s casualties beyond its forces are Kinmen\'s civilians killed in the fighting').toBeGreaterThan(0);
    expect(civilians, 'no more than one for each soldier lost there').toBeLessThanOrEqual(sim.params.civiliansPerLoss * (b.lost[0] + b.lost[1]));

    const fresh = createSim(raw, sites, { habits: false });
    const opened = fresh.open(mid);
    if (!opened.ok) throw new Error(opened.reason);
    opened.resume();
    const kept = fresh.world.state.battles.find((x) => x.region === kinmen)!;
    expect(kept.lost[0]).toBeGreaterThan(0);
    fresh.advance(s.day - fresh.world.state.day);
    expect(fresh.world.state.battles.find((x) => x.region === kinmen)!.lost).toEqual(b.lost);
  }, 60_000);

  it('veterans fight better: the same landing by seasoned troops does more to the defenders on its first days', () => {
    const green = kinmenFight(0), seasoned = kinmenFight(30);
    green.sim.advance(1);
    seasoned.sim.advance(1);
    const def = (w: typeof green) => strengths(w.s.battles.find((x) => x.region === w.kinmen)!);
    expect(def(seasoned)[0]).toBeGreaterThan(def(green)[0] * 1.2);
  }, 60_000);
});
