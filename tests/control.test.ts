import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { declareWar } from '../src/engine/orders';
import { FORCE, depthKm } from '../src/engine/world';
import { raw, sites } from '../tools/data';
import { clearForces, setForce } from '../tools/setup';

function world() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const own = (iso: string) => g.owners.findIndex((o) => o.iso === iso);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  return { sim, g, s, O, own, id, push: (r: number, o: number) => s.push[r * O + o] };
}

/** Days until `r` changes hands, or -1 if it holds for `days`; `each` sees every day's report. */
function fallsIn(sim: Sim, r: number, days: number, each?: (rep: ReturnType<Sim['advance']>[number]) => void): number {
  const h = sim.world.state.holder[r];
  for (let d = 1; d <= days; d++) {
    const rep = sim.advance(1)[0];
    each?.(rep);
    if (sim.world.state.holder[r] !== h) return d;
  }
  return -1;
}

describe('ground held by degrees', () => {
  it('gives up an empty Keelung within two days, and takes a battle to win it back', () => {
    const { sim, s, O, own, id } = world();
    const chn = own('CHN'), twn = own('TWN'), keelung = id('Keelung'), taipei = id('Taipei');
    declareWar(s, O, chn, twn);
    clearForces(sim, keelung);
    setForce(sim, keelung, twn, FORCE.ships, 12_722);
    setForce(sim, keelung, chn, FORCE.troops, 12_000);
    expect(fallsIn(sim, keelung, 2)).toBeGreaterThan(0);
    expect(s.holder[keelung]).toBe(chn);

    setForce(sim, taipei, twn, FORCE.troops, 60_000);
    expect(sim.order({ owner: twn, origin: 'will', act: { verb: 'take', forms: sim.pick(twn, taipei, 'army'), to: keelung } }).ok).toBe(true);
    let fought = -1, day = 0;
    const back = fallsIn(sim, keelung, 60, (rep) => {
      day++;
      if (fought < 0 && rep.battles.some((b) => b.region === keelung)) fought = day;
    });
    expect(back).toBeGreaterThan(0);
    expect(fought).toBeGreaterThan(0);
    expect(fought).toBeLessThan(back);
  }, 30_000);

  it('takes a defended province by days of pushing, the line moving every day', () => {
    const { sim, s, O, own, id, push } = world();
    const kor = own('KOR'), prk = own('PRK'), r = id('Kaesong');
    declareWar(s, O, kor, prk);
    clearForces(sim, r);
    setForce(sim, r, prk, FORCE.troops, 20_000);
    setForce(sim, r, kor, FORCE.troops, 120_000);
    const seen: number[] = [];
    const days = fallsIn(sim, r, 60, () => seen.push(push(r, kor)));
    expect(days).toBeGreaterThan(3);
    expect(s.holder[r]).toBe(kor);
    const before = seen.slice(0, -1);
    expect(before.every((km, i) => i === 0 || km > before[i - 1])).toBe(true);
    expect(before[before.length - 1]).toBeLessThan(depthKm(sim.world.geo, r));
  }, 30_000);

  it('loses ground to a stronger defender, and what an attacker leaves behind', () => {
    const { sim, s, O, own, id, push } = world();
    const kor = own('KOR'), prk = own('PRK'), r = id('Kaesong');
    declareWar(s, O, kor, prk);
    clearForces(sim, r);
    setForce(sim, r, prk, FORCE.troops, 60_000);
    setForce(sim, r, kor, FORCE.troops, 20_000);
    s.push[r * O + kor] = 50;
    sim.advance(1);
    expect(push(r, kor)).toBeLessThan(50);
    setForce(sim, r, kor, FORCE.troops, 0);
    const left = push(r, kor);
    sim.advance(1);
    expect(push(r, kor)).toBeCloseTo(left - sim.params.coveredKmPerDay, 6);
  }, 30_000);

  it('is no front at peace: the push goes with the war', () => {
    const { sim, s, O, own, id, push } = world();
    const kor = own('KOR'), prk = own('PRK'), r = id('Kaesong');
    declareWar(s, O, kor, prk);
    s.push[r * O + kor] = 30;
    sim.order({ owner: kor, origin: 'will', act: { verb: 'peace', with: prk } });
    sim.order({ owner: prk, origin: 'will', act: { verb: 'peace', with: kor } });
    sim.advance(1);
    expect(push(r, kor)).toBe(0);
    expect(s.holder[r]).toBe(prk);
  }, 30_000);
});
