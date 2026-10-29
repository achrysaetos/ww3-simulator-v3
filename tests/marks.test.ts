import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { formationsAt } from '../src/engine/formations';
import { FORCE, STANCE, siteCell } from '../src/engine/world';
import { raw, sites } from '../tools/data';
import { setForce } from '../tools/setup';
import { Memory, STAMP_FULL_DAYS, gatherMarks } from '../src/ui/marks';

/** Taiwan, played, with 20k Chinese troops put ashore on Kinmen at war and no habits: they lose. */
function beaten() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const iso = (c: string) => g.owners.findIndex((o) => o.iso === c);
  const chn = iso('CHN'), twn = iso('TWN');
  sim.player = twn;
  s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
  const kinmen = raw.orbat.rows.find((x) => x.name === 'Kinmen Defense Command')!.region;
  setForce(sim, kinmen, chn, FORCE.troops, 20_000);
  const memory = new Memory(sim);
  const seen = new Uint8Array(g.regions.length);
  const advance = (days: number) => { for (let d = 0; d < days; d++) for (const rep of sim.advance(1)) memory.record(sim, rep, seen); };
  const at = (r: number) => gatherMarks(sim, seen, memory).filter((m) => m.region === r);
  return { sim, g, s, chn, twn, kinmen, memory, seen, advance, at };
}

describe('marks that stay', () => {
  it('a beaten landing leaves a stamp with its losses for a month, then a scar for good, and a save keeps it', () => {
    const w = beaten();
    expect(w.at(w.kinmen).filter((m) => m.kind === 'stamp' || m.kind === 'scar'), 'nothing is stamped while the battle goes on').toEqual([]);
    for (let d = 0; d < 60 && !w.s.battles.some((b) => b.region === w.kinmen && b.ended >= 0); d++) w.advance(1);
    const b = w.s.battles.find((x) => x.region === w.kinmen)!;
    expect(b.outcome).toBe('held');
    expect(formationsAt(w.s.forms, w.kinmen, w.chn)).toEqual([]);

    w.advance(STAMP_FULL_DAYS - (w.s.day - b.ended));
    const full = w.at(w.kinmen).filter((m) => m.kind === 'stamp');
    expect(full, `on day ${w.s.day - b.ended} after the end`).toHaveLength(1);
    expect(full[0].text).toMatch(/^Surrendered \d+ \w+\nChina 20k · Taiwan [\d.,k]+ lost$/);

    w.advance(1);
    const marks = w.at(w.kinmen);
    expect(marks.map((m) => m.kind), 'a day past the month the stamp is a scar, and Jinhu still mourns its defenders').toEqual(['scar', 'mourning']);

    const fresh = createSim(raw, sites, { habits: false });
    const opened = fresh.open(w.sim.save());
    if (!opened.ok) throw new Error(opened.reason);
    opened.resume();
    w.advance(30);
    expect(gatherMarks(fresh, w.seen, new Memory(fresh)).filter((m) => m.region === w.kinmen).map((m) => m.kind), 'an opened game keeps the scar and the mourning').toEqual(['scar', 'mourning']);
    expect(w.at(w.kinmen).map((m) => m.kind), '60 days on the scar is still drawn, and the mourning').toEqual(['scar', 'mourning']);
  }, 60_000);

  it('smoke stands over a site wrecked and struck in the last two weeks, and the first day draws nothing', () => {
    const w = beaten();
    w.sim.player = -1;
    expect(gatherMarks(w.sim, w.seen, w.memory), 'the first day of peace has no marks').toEqual([]);
    const plant = w.g.sites.find((x) => x.name === 'Houshi power station')!;
    w.s.amount[siteCell(w.g, plant.id)] = 0.2;
    w.memory.struck.set(plant.id, w.s.day);
    const plume = () => gatherMarks(w.sim, w.seen, w.memory).filter((m) => m.kind === 'plume' && m.site === plant.id).length;
    expect(plume()).toBe(1);
    w.memory.struck.set(plant.id, w.s.day - 15);
    expect(plume(), 'struck over two weeks ago').toBe(0);
    w.memory.struck.set(plant.id, w.s.day);
    w.s.amount[siteCell(w.g, plant.id)] = 0.6;
    expect(plume(), 'over half its condition').toBe(0);
  });

  // Catches two voices on screen saying the same words: on day 19 of this war Zhongli and Nangan both answer the rally.
  it('never puts the same words in two voices', () => {
    const sim = createSim(raw, sites, { seed: 1 });
    const g = sim.world.geo;
    const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso), r = (name: string) => g.regions.find((x) => x.name === name)!.id;
    sim.player = o('CHN');
    sim.order({ owner: o('CHN'), origin: 'will', act: { verb: 'take', forms: sim.pick(o('CHN'), r('Quanzhou'), 'army'), to: r('Taipei') } });
    sim.player = o('TWN');
    const memory = new Memory(sim), seen = new Uint8Array(g.regions.length);
    let spoke = 0;
    for (let d = 0; d < 24; d++) {
      for (const rep of sim.advance(1)) memory.record(sim, rep, seen);
      const words = gatherMarks(sim, seen, memory).filter((m) => m.kind === 'voice').map((m) => m.text.split('\n')[0]);
      expect(new Set(words).size, `day ${sim.world.state.day}: ${words.join(' / ')}`).toBe(words.length);
      spoke += words.length;
    }
    expect(spoke, 'the war gives voices').toBeGreaterThan(0);
  }, 120_000);
});
