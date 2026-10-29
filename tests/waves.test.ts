import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { FORCE, MAX_FORMATIONS } from '../src/engine/world';
import { formationName, formationsAt, peopleOf } from '../src/engine/formations';
import { stallText } from '../src/engine/orders';
import { raw, sites } from '../tools/data';
import { recount } from '../tools/setup';

function world() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, f = s.forms;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  return { sim, g, s, f, iso, id };
}

/** Every army or air formation at sea is aboard a live fleet of its owner standing beside it; the first that is not, or ''. */
function strandedAtSea(sim: Sim): string {
  const g = sim.world.geo, f = sim.world.state.forms;
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.arm[i] === FORCE.ships || g.regions[f.region[i]].kind !== 'sea') continue;
    const k = f.aboard[i];
    if (k < 0 || !f.alive[k] || f.arm[k] !== FORCE.ships || f.region[k] !== f.region[i] || f.owner[k] !== f.owner[i]) return `${formationName(g, f, i)} in ${g.regions[f.region[i]].name}`;
  }
  return '';
}

/** China's army formations nearest Quanzhou moved there until about 40k stand in it, with the Eastern landing flotilla. */
function massAtQuanzhou(w: ReturnType<typeof world>) {
  const { sim, g, f, iso, id } = w, chn = iso('CHN'), q = id('Quanzhou');
  const near = ['Quanzhou', 'Dehuaxian', 'Putian', 'Zhangzhou', 'Longyan'].map(id);
  let troops = 0;
  for (const r of near) {
    for (const i of formationsAt(f, r, chn, [FORCE.troops])) {
      if (troops >= 40_000) break;
      f.region[i] = q;
      troops += peopleOf(g, sim.world.state, i);
    }
  }
  const flotilla = Array.from({ length: MAX_FORMATIONS }, (_, i) => i).find((i) => f.alive[i] && formationName(g, f, i) === 'Eastern TC Navy Corvette and Landing Flotilla')!;
  f.region[flotilla] = q;
  recount(sim);
  return { chn, q, troops };
}

describe('waves and lift', () => {
  // Catches a column that waits for its tail at a crossing, lift that does not shuttle, and a plan that drifts from the law.
  it('puts 40k from Quanzhou on Kinmen within days in April, in waves, when the plan said', () => {
    const w = world(), { sim, g, s, f, id } = w;
    sim.advance(98);
    const { chn, q, troops } = massAtQuanzhou(w);
    expect(troops).toBeGreaterThanOrEqual(40_000);
    const jinhu = id('Jinhu');
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, q, 'army', 1), to: jinhu } });
    if (!res.ok || !res.intent) throw new Error(res.ok ? 'no intent' : res.reason);
    const it = res.intent, start = s.day;
    let first = -1, last = -1;
    for (let d = 0; d < 14 && last < 0; d++) {
      sim.advance(1);
      expect(strandedAtSea(sim)).toBe('');
      const mine = it.forms.filter((i) => f.alive[i] && f.arm[i] === FORCE.troops && peopleOf(g, s, i) >= 1);
      if (first < 0 && mine.some((i) => f.region[i] === jinhu)) first = s.day;
      if (mine.length && mine.every((i) => f.region[i] === jinhu)) last = s.day;
    }
    expect(first - start).toBeLessThanOrEqual(2);
    expect(last - start).toBeLessThanOrEqual(7);
    expect(last).toBeGreaterThan(first);
    expect(Math.abs(first - it.eta.first)).toBeLessThanOrEqual(1);
    expect(Math.abs(last - it.eta.last)).toBeLessThanOrEqual(1);
  }, 60_000);

  // Catches a stall that says nothing: the order names what holds its troops and where.
  it('names the lift as what holds a big landing at the port', () => {
    const w = world(), { sim, g } = w;
    const { chn, q } = massAtQuanzhou(w);
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, q, 'army', 1), to: w.id('Jinhu') } });
    if (!res.ok || !res.intent) throw new Error(res.ok ? 'no intent' : res.reason);
    expect(res.intent.eta.bound).toBe('lift');
    sim.advance(1);
    const stall = res.intent.stall;
    expect(stall?.bound).toBe('lift');
    expect(stallText(g, stall!)).toMatch(/^waiting on lift at Quanzhou: it carries \d+(\.\d)?k a day; \d+(\.\d)?k wait$/);
  }, 30_000);

  // Catches troops standing at sea on their own: on a crossing longer than half a day's sail they spend nights aboard a fleet, then land.
  it('keeps troops aboard a fleet on a long crossing, then lands them', () => {
    const w = world(), { sim, g, s, f, id } = w;
    const { chn, q } = massAtQuanzhou(w);
    const to = id('Taichung');
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, q, 'army', 0.2), to } });
    if (!res.ok || !res.intent) throw new Error(res.ok ? 'no intent' : res.reason);
    let aboard = 0, landed = 0;
    for (let d = 0; d < 20; d++) {
      sim.advance(1);
      expect(strandedAtSea(sim)).toBe('');
      for (const i of res.intent.forms) {
        if (!f.alive[i] || f.arm[i] !== FORCE.troops) continue;
        if (f.aboard[i] >= 0) aboard++;
        if (f.region[i] === to) landed++;
      }
    }
    expect(g.regions[res.intent.path[1]].kind).toBe('sea');
    expect(aboard).toBeGreaterThan(0);
    expect(landed).toBeGreaterThan(0);
    expect(s.day).toBe(20);
  }, 30_000);
});
