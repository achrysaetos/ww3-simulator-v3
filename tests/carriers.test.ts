import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { COMMIT, FORCE, FORM, FORM_KINDS, MAX_FORMATIONS, formCell } from '../src/engine/world';
import { aircraftCarried, heldBy } from '../src/engine/formations';
import { offCoast } from '../src/engine/will/campaign';
import { raw, sites } from '../tools/data';
import { SCENARIOS } from '../tools/scenario';

function game() {
  const sim = createSim(raw, sites);
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const usa = o('USA'), chn = o('CHN'), twn = o('TWN');
  const carriers = () => {
    const out: number[] = [];
    for (let i = 0; i < MAX_FORMATIONS; i++) if (s.forms.alive[i] && s.forms.owner[i] === usa && s.forms.arm[i] === FORCE.ships && s.amount[formCell(g, i, FORM.aircraft)] > 0) out.push(i);
    return out;
  };
  return { sim, g, s, O, usa, chn, twn, carriers };
}

/**
 * China lands on Taiwan with its will flying the air war, and the US fights a limited war beside
 * Taiwan from day 0, held there so Japan's bases stay closed: its only aircraft in reach are a
 * carrier's. Per day: US carrier missions over seas off Taiwan, whether that sky read contested, and
 * the US aircraft left.
 */
function limitedInvasion(withCarriers: boolean, days = 14) {
  const { sim, g, s, O, usa, chn, twn, carriers } = game();
  if (!withCarriers) for (const i of carriers()) { s.amount[formCell(g, i, FORM.aircraft)] = 0; s.forms.kitFull[i * FORM_KINDS + FORM.aircraft] = 0; }
  sim.player = chn;
  SCENARIOS['invade-taiwan'].setup(sim);
  sim.player = -1;
  expect(sim.order({ owner: usa, origin: 'will', act: { verb: 'enter', against: chn, level: COMMIT.limited, beside: twn, reasons: [] } }).ok).toBe(true);
  const fleet = new Set(carriers()), ac0 = heldBy(g, s, usa, FORM.aircraft);
  let covered = 0, contested = 0;
  for (let d = 1; d <= days; d++) {
    s.commit[usa * O + chn] = COMMIT.limited;
    const [rep] = sim.advance(1);
    for (const it of sim.intents) {
      if (it.owner !== usa || it.verb !== 'fly' || it.status !== 'flying' || !it.forms.every((i) => fleet.has(i))) continue;
      const z = it.path[1];
      if (g.regions[z].kind !== 'sea' || !offCoast(g, s, z, (x) => x === twn) || aircraftCarried(g, s, it) < 1) continue;
      covered++;
      if (rep.skyLead[z] >= 0 && rep.skyShare[z] < sim.params.skyHold) contested++;
    }
  }
  return { covered, contested, lost: ac0 - heldBy(g, s, usa, FORM.aircraft) };
}

describe('a carrier flies its air wing', () => {
  it('covers a sea off Taiwan within two weeks of a limited US war over a landing, in a contested sky, and loses aircraft; with no carrier the US loses none', () => {
    const cv = limitedInvasion(true);
    expect(cv.covered).toBeGreaterThan(0);
    expect(cv.contested).toBeGreaterThan(0);
    expect(cv.lost).toBeGreaterThan(0);
    const none = limitedInvasion(false);
    expect(none.covered).toBe(0);
    expect(none.lost).toBe(0);
  }, 180_000);

  it('flies the US player\'s cover from the carrier\'s sea, and only a mission picks the carrier: an air rebase leaves it', () => {
    const { sim, g, s, O, usa, chn, twn, carriers } = game();
    sim.player = chn;
    SCENARIOS['strike-taiwan'].setup(sim);
    sim.player = usa;
    expect(sim.order({ owner: usa, origin: 'will', act: { verb: 'enter', against: chn, level: COMMIT.limited, beside: twn, reasons: [] } }).ok).toBe(true);
    const cv = carriers().find((i) => g.regions[s.forms.region[i]].kind === 'sea')!, at = s.forms.region[cv];
    const zone = g.regions.find((r) => r.name === 'Philippine Sea off Hualien City')!.id;
    expect(sim.pick(usa, at, 'air')).toEqual([]);
    const res = sim.order({ owner: usa, origin: 'will', act: { verb: 'fly', forms: sim.pick(usa, at, 'flying'), to: zone } });
    expect(res.ok && res.note).toContain('covering');
    const [rep] = sim.advance(1);
    expect(rep.skyAir[zone * O + usa]).toBeGreaterThan(0.5 * s.amount[formCell(g, cv, FORM.aircraft)] * g.quality[usa]);
    expect(s.forms.region[cv]).toBe(at);
  }, 60_000);
});
