import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { BATTALION, NAMING, formationName, homeOf, isForming, peopleOf } from '../src/engine/formations';
import { reservistsLeft } from '../src/engine/laws/convert';
import { KIND, MAX_FORMATIONS, STANCE, cell, seatHolder } from '../src/engine/world';
import type { Origin } from '../src/engine/orders';
import { raw, sites } from '../tools/data';
import { setForce } from '../tools/setup';

function world(habits = false) {
  const sim = createSim(raw, sites, { habits });
  const g = sim.world.geo, s = sim.world.state, P = sim.params;
  const own = (iso: string) => g.owners.findIndex((o) => o.iso === iso);
  const region = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const raised = (o: number) => [...Array(MAX_FORMATIONS).keys()].filter((i) => s.forms.alive[i] && s.forms.owner[i] === o && s.forms.naming[i] === NAMING.raised);
  return {
    sim, g, s, P, own, region, raised,
    raise: (owner: number, at: number, origin: Origin) => sim.order({ owner, origin, act: { verb: 'raise', at, people: BATTALION } }),
    pool: (o: number) => s.amount[cell(seatHolder(g, o), KIND.reservists)],
    money: (o: number) => s.amount[cell(seatHolder(g, o), KIND.money)],
  };
}

describe('raising a battalion', () => {
  it.each([['CHN', 'Quanzhou', 'will'], ['TWN', 'Taichung', 'habit']] as const)('%s raises 600 reservists at %s through the same order (%s)', (iso, town, origin) => {
    const w = world(), twin = world(), o = w.own(iso), at = w.region(town);
    const pool0 = w.pool(o), working0 = w.s.amount[cell(at, KIND.working)];
    const res = w.raise(o, at, origin);
    expect(res.ok).toBe(true);
    const [i] = w.raised(o);
    expect(formationName(w.g, w.s.forms, i)).toBe(`${town} Reserve Battalion`);
    expect(w.s.forms.region[i]).toBe(at);
    expect(homeOf(w.g, w.s.forms, i)).toBe(at);

    const half = Math.floor(w.P.raiseDays / 2);
    w.sim.advance(half);
    twin.sim.advance(half);
    expect(isForming(w.s, i)).toBe(true);
    expect(peopleOf(w.g, w.s, i)).toBeCloseTo((BATTALION * half) / w.P.raiseDays, 3);

    w.sim.advance(w.P.raiseDays - half + 5);
    twin.sim.advance(w.P.raiseDays - half + 5);
    expect(isForming(w.s, i)).toBe(false);
    expect(w.raised(o)).toEqual([i]);
    expect(peopleOf(w.g, w.s, i)).toBeGreaterThan(0.98 * BATTALION);
    expect(peopleOf(w.g, w.s, i)).toBeLessThan(1.001 * BATTALION);
    expect(pool0 - w.pool(o)).toBeCloseTo(BATTALION, 3);
    const paid = twin.money(o) - w.money(o), cost = BATTALION * w.P.reservistCostUsd;
    expect(paid).toBeGreaterThan(cost);
    expect(paid).toBeLessThan(1.05 * cost);
    expect(twin.s.amount[cell(at, KIND.working)] - w.s.amount[cell(at, KIND.working)]).toBeCloseTo(BATTALION, -1);
    expect(working0).toBeGreaterThan(BATTALION);
  });

  it('refuses foreign ground, a second battalion while one forms, and more than the reservists left', () => {
    const w = world(), chn = w.own('CHN'), qz = w.region('Quanzhou');
    expect(w.raise(chn, w.region('Taichung'), 'will')).toEqual({ ok: false, reason: 'battalions are raised in your own towns' });
    expect(w.raise(chn, qz, 'will').ok).toBe(true);
    expect(w.raise(chn, qz, 'will')).toEqual({ ok: false, reason: 'a battalion is already forming here' });
    w.s.amount[cell(seatHolder(w.g, chn), KIND.reservists)] -= reservistsLeft(w.g, w.s, w.P, chn) - 100;
    expect(w.raise(chn, w.region('Fuzhou'), 'will')).toEqual({ ok: false, reason: 'only 100 reservists left to call' });
  });

  it('an AI nation raises one where the enemy stands on its land, and none at peace', () => {
    const w = world(true), twn = w.own('TWN'), chn = w.own('CHN'), O = w.g.owners.length;
    w.sim.advance(14);
    expect(w.raised(twn)).toEqual([]);
    w.s.stance[twn * O + chn] = w.s.stance[chn * O + twn] = STANCE.war;
    w.s.warStart[twn] = w.s.warStart[chn] = w.s.day;
    setForce(w.sim, w.region('Taichung'), chn, 0, 60_000);
    w.sim.advance(8);
    const raised = w.raised(twn);
    expect(raised.length).toBeGreaterThan(0);
    const near = new Set([w.region('Taichung')]);
    for (const l of w.g.links) if (l.a === w.region('Taichung')) near.add(l.b); else if (l.b === w.region('Taichung')) near.add(l.a);
    expect(near.has(w.s.forms.nameOf[raised[0]])).toBe(true);
  }, 120_000);
});
