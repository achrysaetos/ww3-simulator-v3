import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { EQUIP, EQUIP_KINDS, SETTING, SETTINGS } from '../src/engine/world';
import { typesOf } from '../src/engine/arsenal';
import { raw, sites } from '../tools/data';

function madeOver(days: number, kind: number | null) {
  const sim = createSim(raw, sites, { habits: false });
  const s = sim.world.state, chn = sim.world.geo.owners.findIndex((o) => o.iso === 'CHN');
  sim.order({ owner: chn, origin: 'will', act: { verb: 'change', setting: SETTING.militaryBudget, value: s.setting[chn * SETTINGS + SETTING.militaryBudget] * 3 } });
  if (kind !== null) expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'produce', kind: kind as 0 | 1 | 2 | -1 } }).ok).toBe(true);
  const made = new Float64Array(EQUIP_KINDS);
  for (const rep of sim.advance(days)) for (let e = 0; e < EQUIP_KINDS; e++) made[e] += rep.made[chn * EQUIP_KINDS + e];
  return made;
}

describe('arsenal', () => {
  it('war money makes heavy equipment, and the will chooses which kind', () => {
    const free = madeOver(20, null);
    expect(free.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    const armour = madeOver(20, EQUIP.armour);
    expect(armour[EQUIP.armour]).toBeGreaterThan(free[EQUIP.armour]);
    expect(armour[EQUIP.artillery] + armour[EQUIP.airDefence]).toBe(0);
    const sams = madeOver(20, EQUIP.airDefence);
    expect(sams[EQUIP.airDefence]).toBeGreaterThan(0);
    expect(sams[EQUIP.armour]).toBe(0);
  }, 60_000);

  it('at the peacetime budget nothing extra is made', () => {
    const sim = createSim(raw, sites, { habits: false });
    const chn = sim.world.geo.owners.findIndex((o) => o.iso === 'CHN');
    let made = 0;
    for (const rep of sim.advance(10)) for (let e = 0; e < EQUIP_KINDS; e++) made += rep.made[chn * EQUIP_KINDS + e];
    expect(made).toBe(0);
  }, 30_000);

  it('every deep nation names the types it fields', () => {
    for (const iso of ['CHN', 'TWN', 'JPN', 'KOR', 'PRK', 'USA', 'RUS']) for (const e of [EQUIP.armour, EQUIP.artillery, EQUIP.airDefence]) expect(typesOf(iso, e).length).toBeGreaterThan(0);
  });
});
