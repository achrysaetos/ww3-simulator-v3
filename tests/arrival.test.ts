import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, MAX_FORMATIONS } from '../src/engine/world';
import { peopleOf } from '../src/engine/formations';
import { plan, type Intent } from '../src/engine/orders';
import { distanceKm } from '../src/engine/laws/shared';
import { raw, sites } from '../tools/data';

function world() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, f = s.forms;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  return { sim, g, s, f, iso, id };
}

/** Days after the order on which each intent was first seen arrived, by id. */
function arrivals(sim: ReturnType<typeof world>['sim'], intents: readonly Intent[], days: number): Map<number, number> {
  const got = new Map<number, number>();
  for (let d = 0; d < days && got.size < intents.length; d++) {
    sim.advance(1);
    for (const it of intents) if (it.status === 'arrived' && !got.has(it.id)) got.set(it.id, sim.world.state.day);
  }
  return got;
}

describe('the plan of a move', () => {
  // Catches an estimate that drifts from the move law: a speed, a link's passage or the lift read differently.
  it('says when unopposed forces arrive, for marches, columns on small roads, fleets, wings and landings', () => {
    const { sim, g, s, f } = world();
    const want: Record<number, [number, number]> = { [FORCE.troops]: [120, 400], [FORCE.ships]: [300, 900], [FORCE.planes]: [400, 1200] };
    const used = new Set<number>(), issued: Intent[] = [];
    const counts = [0, 0, 0];
    for (let i = 0; i < MAX_FORMATIONS && issued.length < 36; i++) {
      if (!f.alive[i] || counts[f.arm[i]] >= 12 || g.owners[f.owner[i]].depth !== 'deep') continue;
      const o = f.owner[i], at = f.region[i], [lo, hi] = want[f.arm[i]];
      const to = g.regions.find((r) => r.id !== at && (f.arm[i] === FORCE.ships ? r.kind === 'sea' : r.kind === 'land' && s.holder[r.id] === o) && distanceKm(g, at, r.id) >= lo && distanceKm(g, at, r.id) <= hi)?.id;
      if (to === undefined) continue;
      const p = plan(sim.world, sim.params, sim.intents, o, [{ slot: i, gen: f.gen[i] }], to);
      if ('refusal' in p || p.path.some((r) => used.has(r))) continue;
      const res = sim.order({ owner: o, origin: 'will', act: { verb: 'move', forms: [{ slot: i, gen: f.gen[i] }], to } });
      expect(res.ok).toBe(true);
      if (!res.ok || !res.intent) continue;
      expect(res.intent.eta).toEqual(p.arrival);
      expect(res.intent.eta.first).toBeLessThanOrEqual(res.intent.eta.last);
      for (const r of p.path) used.add(r);
      issued.push(res.intent);
      counts[f.arm[i]]++;
    }
    expect(counts.every((n) => n >= 5)).toBe(true);
    expect(issued.some((it) => it.eta.bound === 'road')).toBe(true);
    const got = arrivals(sim, issued, 120);
    for (const it of issued) {
      expect(got.has(it.id), `intent ${it.id} to ${g.regions[it.path[it.path.length - 1]].name} arrived`).toBe(true);
      expect(Math.abs(got.get(it.id)! - it.eta.first), `intent ${it.id} to ${g.regions[it.path[it.path.length - 1]].name}`).toBeLessThanOrEqual(1);
    }
  }, 60_000);

  // Catches a landing routed to whatever beach is shortest: the troops come ashore where they were sent.
  it('lands troops where the drag ends when that district has a coast, and counts what the ships lift', () => {
    const { sim, g, s, f, iso, id } = world();
    const twn = iso('TWN'), from = id('Kaohsiung'), to = id('Magong');
    expect(s.holder[to]).toBe(twn);
    const forms = sim.pick(twn, from, 'army', 0.1);
    const p = plan(sim.world, sim.params, sim.intents, twn, forms, to);
    if ('refusal' in p) throw new Error(p.refusal);
    expect(p.beach).toBe(to);
    expect(p.lift.length).toBeGreaterThan(0);
    expect(p.lifted).toBeGreaterThan(0);
    expect(p.lifted).toBeLessThanOrEqual(p.troops + 1e-6);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'move', forms, to } });
    if (!res.ok || !res.intent) throw new Error('the landing should be accepted');
    expect(res.intent.beach).toBe(to);
    const got = arrivals(sim, [res.intent], 30);
    expect(Math.abs(got.get(res.intent.id)! - res.intent.eta.first)).toBeLessThanOrEqual(1);
    expect(res.intent.forms.some((i) => f.arm[i] === FORCE.troops && f.region[i] === to && peopleOf(g, s, i) > 0)).toBe(true);
  }, 30_000);

  // Catches an order that sets off with nothing to carry it: refused with the reason, and nothing issued.
  it('refuses a crossing with no ships to lift it, before anything is ordered', () => {
    const { sim, f, iso, id } = world();
    const twn = iso('TWN'), from = id('Kaohsiung'), to = id('Magong');
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === twn && f.region[i] === from && f.arm[i] === FORCE.ships) f.region[i] = id('Keelung');
    const forms = sim.pick(twn, from, 'army', 0.1);
    const p = plan(sim.world, sim.params, sim.intents, twn, forms, to);
    expect('refusal' in p && p.refusal).toMatch(/^no ships at Kaohsiung/);
    const before = sim.intents.length;
    expect(sim.order({ owner: twn, origin: 'will', act: { verb: 'move', forms, to } })).toEqual({ ok: false, reason: 'refusal' in p ? p.refusal : '' });
    expect(sim.intents.length).toBe(before);
  });
});
