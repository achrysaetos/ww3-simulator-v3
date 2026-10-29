import { expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, FORM, STANCE, formCell } from '../src/engine/world';
import { TALLY, formationsAt } from '../src/engine/formations';
import { raw, sites } from '../tools/data';
import { forces, setForce } from '../tools/setup';

// Catches a surrender rationed as one reaction: a plane of one formation shot down the same day held
// back a share of every formation's people, who surrendered again the next days and were counted twice.
it('a garrison that surrenders gives up all its people in one day, and the prisoners are those people', () => {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, f = s.forms, O = g.owners.length;
  const iso = (c: string) => g.owners.findIndex((o) => o.iso === c);
  const chn = iso('CHN'), twn = iso('TWN');
  sim.player = twn;
  s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
  const kinmen = raw.orbat.rows.find((x) => x.name === 'Kinmen Defense Command')!.region;
  setForce(sim, kinmen, chn, FORCE.troops, 40_000);
  setForce(sim, kinmen, twn, FORCE.planes, 40);
  const near = g.regions.filter((x) => x.kind === 'land' && s.holder[x.id] === chn && Math.hypot(x.lat - g.regions[kinmen].lat, x.lon - g.regions[kinmen].lon) < 6);
  for (const r of near) {
    const forms = sim.pick(chn, r.id, 'air');
    if (forms.length) sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms, to: kinmen } });
  }
  const garrison = formationsAt(f, kinmen, twn, [FORCE.troops, FORCE.planes]);
  const people = () => garrison.reduce((a, i) => a + (f.alive[i] ? s.amount[formCell(g, i, FORM.people)] : 0), 0);
  let before = 0, gave = null as null | { prisoners: number };
  for (let d = 0; d < 30 && !gave; d++) {
    before = people();
    const e = sim.advance(1)[0].surrenders.find((x) => x.owner === twn && x.region === kinmen);
    if (e) gave = e;
  }
  expect(gave, "Kinmen's garrison gives up").not.toBeNull();
  expect(people(), 'nobody of the garrison is left').toBeLessThan(1);
  expect(gave!.prisoners).toBeGreaterThan(0.99 * before);
  expect(gave!.prisoners).toBeLessThanOrEqual(before);
  const later = sim.advance(5).flatMap((r) => r.surrenders.filter((x) => x.owner === twn && x.region === kinmen));
  expect(later, 'no stragglers surrender there in the days after').toEqual([]);
  expect(forces(sim, kinmen, twn, TALLY.troops) + forces(sim, kinmen, twn, TALLY.aircraft), 'nothing of theirs stands there').toBeLessThan(1);
}, 60_000);
