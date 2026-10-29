import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { raw, sites } from '../tools/data';
import type { Line } from '../src/engine/chronicle';
import { FORCE } from '../src/engine/world';
import { setForce } from '../tools/setup';

const ADVICE = /\b(should|consider|recommend|must|try)\b/i;

/** China, played, lands the Quanzhou army on a Jinhu reinforced to 30k, as chronicle.cjs does, with no war yet: the order starts it. */
function kinmen() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  const chn = o('CHN');
  sim.player = chn;
  setForce(sim, r('Jinhu'), o('TWN'), FORCE.troops, 30000);
  const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, r('Quanzhou'), 'landing'), to: r('Jinhu') } });
  if (!res.ok) throw new Error(res.reason);
  return { sim, g, s, o, r };
}

/** The index of the first line matching, after `from`. */
const after = (lines: readonly Line[], re: RegExp, from = -1) => lines.findIndex((l, i) => i > from && re.test(l.text));

describe('the chronicle', () => {
  it('a Kinmen landing beaten off writes war, landing, beaten and evacuation in order, and a save mid-war keeps them', () => {
    const { sim, s, r } = kinmen();
    const lines = s.chronicle.lines;
    expect(lines.map((l) => l.text), 'the order that starts the war says so at once').toEqual(['War with Taiwan.']);
    expect(lines[0]).toMatchObject({ day: 0, big: true });
    let mid: unknown = null;
    for (let d = 0; d < 30 && !lines.some((l) => /went aboard/.test(l.text)); d++) {
      sim.advance(1);
      if (!mid && lines.some((l) => /^Battle at Jinhu/.test(l.text))) mid = sim.save();
    }
    const war = after(lines, /^War with Taiwan\.$/);
    const landing = after(lines, /^Battle at Jinhu: your troops come ashore against Taiwan's\.$/, war);
    const beaten = after(lines, /fell back from Jinhu|beaten off the beach at Jinhu/, landing);
    const aboard = after(lines, /^Beaten at Jinhu, [\d,.]+k? of your troops went aboard .+ to sail home\.$/, beaten);
    expect([war, landing, beaten, aboard].every((i) => i >= 0), lines.map((l) => l.text).join('\n')).toBe(true);
    expect(war < landing && landing < beaten && beaten < aboard).toBe(true);
    expect(lines[landing]).toMatchObject({ big: true, at: r('Jinhu') });
    expect(lines[aboard].why.join(' '), 'the evacuation opens the why-chain of the troops that went aboard').toMatch(/in Jinhu/);
    for (const l of lines) expect(l.text).not.toMatch(ADVICE);

    expect(mid, 'saved while the battle was on').not.toBeNull();
    const told = (mid as { day: number }).day;
    const fresh = createSim(raw, sites);
    const opened = fresh.open(mid);
    if (!opened.ok) throw new Error(opened.reason);
    opened.resume();
    const kept = fresh.world.state.chronicle.lines;
    expect(kept).toEqual(lines.filter((l) => l.day <= told).slice(0, kept.length));
    expect(kept.map((l) => l.text)).toContain('War with Taiwan.');
    expect(kept.some((l) => /^Battle at Jinhu/.test(l.text))).toBe(true);
    fresh.advance(s.day - fresh.world.state.day);
    expect(fresh.world.state.chronicle.lines, 'the loaded game goes on to tell the same story').toEqual(lines);
  }, 120_000);

  it("holds only what the player's nation knows", () => {
    const told = (iso: string) => {
      const sim = createSim(raw, sites, { habits: false });
      const g = sim.world.geo, o = (x: string) => g.owners.findIndex((y) => y.iso === x), r = (n: string) => g.regions.find((x) => x.name === n)!.id;
      sim.player = o(iso);
      const chn = o('CHN');
      setForce(sim, r('Jinhu'), o('TWN'), FORCE.troops, 50000);
      sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, r('Quanzhou'), 'landing'), to: r('Jinhu') } });
      sim.advance(20);
      return sim.world.state.chronicle.lines.map((l) => l.text);
    };
    const china = told('CHN'), japan = told('JPN');
    expect(china.filter((t) => /Jinhu/.test(t)).length, china.join('\n')).toBeGreaterThanOrEqual(3);
    expect(china.some((t) => /went aboard/.test(t)), 'China hears its own troops went aboard').toBe(true);
    expect(japan, "China's war, battle, order and evacuation are not Japan's to hear").toEqual([]);
  }, 120_000);

  it('a side giving up at a place day after day is told surrendering once', () => {
    const sim = createSim(raw, sites);
    const g = sim.world.geo, s = sim.world.state;
    const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
    const chn = g.owners.findIndex((x) => x.iso === 'CHN');
    sim.player = chn;
    sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, r('Quanzhou'), 'all'), to: r('Jinhu') } });
    sim.advance(14);
    const days = s.battles.filter((b) => b.region === r('Jinhu')).flatMap((b) => b.beats.filter((x) => x.kind === 'surrender').map((x) => x.day));
    expect(days.length, 'Taiwan gives up at Jinhu on more than one day').toBeGreaterThan(1);
    expect(s.chronicle.lines.filter((l) => /surrendered at Jinhu/.test(l.text)).map((l) => l.day)).toEqual([days[0]]);
  }, 120_000);
});
