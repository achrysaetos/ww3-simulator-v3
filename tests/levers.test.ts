import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { raw, sites } from '../tools/data';
import { EQUIP, FORCE, FORM, MAX_FORMATIONS, STANCE } from '../src/engine/world';
import { TALLY, flies, formationsAt, holds } from '../src/engine/formations';
import { distanceKm, people } from '../src/engine/laws/shared';
import { LOOK, believed, lastLook, rivalSeen } from '../src/engine/knowledge';
import { declareWar, REST_BACK, restingOf } from '../src/engine/orders';
import { forces, setForce, setKit } from '../tools/setup';

function world(seed = 1, habits = false) {
  const sim = createSim(raw, sites, { habits, seed });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const r = (name: string) => g.regions.find((x) => x.name === name)!.id;
  return { sim, g, s, O, o, r };
}

const landPeople = (sim: Sim, owner: number) => sim.world.geo.regions.reduce((a, x) => a + (x.kind === 'land' && sim.world.state.holder[x.id] === owner ? people(sim.world.state, x.id) : 0), 0);

/** People of a nation killed by the enemy that were not in its forces: its casualties less its formations' losses. */
function civilianDead(sim: Sim, owner: number): number {
  const f = sim.world.state.forms;
  let forms = 0;
  for (let i = 0; i < MAX_FORMATIONS; i++) if (f.owner[i] === owner) forms += f.lost[i];
  return sim.world.state.casualties[owner] - forms;
}

describe('evacuate a district', () => {
  // Catches people lost or made on the road, an evacuation that moves nobody or costs no work, and battles that kill no civilians.
  it('moves Taichung\'s people to its neighbours, costs its work, and spares civilians in a battle fought there later', () => {
    const twins = [world(), world()];
    const { o, r } = twins[0], twn = o('TWN'), chn = o('CHN'), taichung = r('Taichung');
    for (const w of twins) w.sim.player = twn;
    const ordered = twins[0].sim.order({ owner: twn, origin: 'will', act: { verb: 'evacuate', at: taichung, on: true } });
    expect(ordered.ok, ordered.ok ? '' : ordered.reason).toBe(true);
    for (const w of twins) w.sim.advance(20);
    const [a, b] = twins;
    expect(people(a.s, taichung), 'most of Taichung has gone').toBeLessThan(0.5 * people(b.s, taichung));
    expect(Math.abs(landPeople(a.sim, twn) / landPeople(b.sim, twn) - 1), 'nobody is lost or made on the road').toBeLessThan(1e-4);
    expect(a.sim.report().output[taichung], 'its work falls with its people').toBeLessThan(0.8 * b.sim.report().output[taichung]);
    expect(a.sim.report().fled.some((x) => x.from === taichung), 'the stream the map draws comes from Taichung').toBe(true);

    for (const w of twins) {
      declareWar(w.s, w.O, chn, twn);
      setForce(w.sim, taichung, chn, FORCE.troops, 60_000);
      w.sim.advance(5);
    }
    expect(b.s.battles.some((x) => x.region === taichung), 'a battle was fought at Taichung').toBe(true);
    expect(civilianDead(b.sim, twn), 'a battle kills civilians where they stay').toBeGreaterThan(100);
    expect(civilianDead(a.sim, twn), 'fewer die where they were evacuated').toBeLessThan(0.6 * civilianDead(b.sim, twn));
  }, 30_000);

  it('is refused where the people have no road to ground of their own', () => {
    const { sim, o, r } = world();
    const res = sim.order({ owner: o('TWN'), origin: 'will', act: { verb: 'evacuate', at: r('Jinhu'), on: true } });
    expect(res.ok).toBe(false);
  }, 30_000);
});

describe('a look over a gathering', () => {
  /** A Taiwanese wing that can fly, at the base nearest the Fujian coast. */
  function wing(sim: Sim, twn: number) {
    const f = sim.world.state.forms;
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.owner[i] === twn && f.arm[i] === FORCE.planes && flies(sim.world.state, i) && holds(sim.world.geo, sim.world.state, i, FORM.aircraft) >= 10) return i;
    throw new Error('no Taiwanese wing');
  }

  // Catches a look that does not tighten the picture, starts a war, or flies untouched over air defence.
  it('turns a gathering open sources missed into a close count seen today, at peace, and can cost aircraft', () => {
    const { sim, s, O, o, r } = world();
    const twn = o('TWN'), chn = o('CHN'), z = r('Zhangpingxian');
    sim.player = twn;
    setForce(sim, z, chn, FORCE.troops, 120_000);
    sim.advance(2);
    const before = lastLook(sim.world, twn, z);
    expect(before.how, 'Taiwan knows Zhangpingxian only from open sources').toBe(LOOK.open);
    expect(rivalSeen(sim.world, sim.tally, twn, chn)?.from, 'it has not seen the gathering').not.toBe(z);
    const i = wing(sim, twn), f = s.forms, planes0 = holds(sim.world.geo, s, i, FORM.aircraft);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: [{ slot: i, gen: f.gen[i] }], to: z, look: true } });
    expect(res.ok, res.ok ? '' : res.reason).toBe(true);
    sim.advance(1);
    const after = lastLook(sim.world, twn, z), truth = forces(sim, z, chn, TALLY.troops), err = (x: number) => Math.abs(x / truth - 1);
    expect(after.how, 'the look is the closest kind').toBe(LOOK.recon);
    expect(s.day - after.day, 'seen today').toBeLessThanOrEqual(1);
    expect(err(believed(sim.world, sim.tally, twn, z, chn, TALLY.troops)), 'counted within 5% and rounding').toBeLessThanOrEqual(0.06);
    const seen = rivalSeen(sim.world, sim.tally, twn, chn);
    expect(seen?.from, 'the gathering is now seen against what open sources called normal').toBe(z);
    expect(seen?.confidence).toBe('high');
    expect(s.stance[twn * O + chn], 'a look is no war').toBe(STANCE.peace);

    const none = planes0 - holds(sim.world.geo, s, i, FORM.aircraft);
    expect(none, 'nothing guards Zhangpingxian\'s sky, so the first look lost nothing').toBe(0);
    setKit(sim, z, chn, EQUIP.airDefence, 20);
    for (let d = 0; d < 12; d++) {
      sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: [{ slot: i, gen: f.gen[i] }], to: z, look: true } });
      sim.advance(1);
    }
    const lost = planes0 - holds(sim.world.geo, s, i, FORM.aircraft);
    expect(lost, 'once launchers stand there, China\'s air defence brings some down').toBeGreaterThanOrEqual(1);
    expect(lost, 'only the pairs that flew are at risk').toBeLessThanOrEqual(12 * 2);
    expect(Number.isInteger(Math.round(lost * 1e6) / 1e6), 'whole aircraft').toBe(true);
    expect(s.stance[twn * O + chn]).toBe(STANCE.peace);
  }, 30_000);
});

describe('rest a worn formation', () => {
  // Catches a rest that recovers no faster than standing idle, or a formation that never comes back.
  it('recovers readiness faster than one left idle, then goes back to where it set out from', () => {
    const twins = [world(), world()];
    const { s, o, r } = twins[0], chn = o('CHN'), from = r('Quanzhou'), at = r('Putian');
    const slot = formationsAt(s.forms, from, chn, [FORCE.troops])[0];
    for (const w of twins) { w.sim.player = chn; w.s.forms.readiness[slot] = 0.3; }
    const res = twins[0].sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: [{ slot, gen: s.forms.gen[slot] }], to: at, rest: true } });
    expect(res.ok, res.ok ? '' : res.reason).toBe(true);
    let rested = -1, back = -1;
    for (let d = 1; d <= 40; d++) {
      for (const w of twins) w.sim.advance(1);
      if (rested < 0 && twins[0].s.forms.readiness[slot] >= REST_BACK) rested = d;
      if (back < 0 && rested > 0 && twins[0].s.forms.region[slot] === from) back = d;
      if (d === 8) {
        expect(restingOf(twins[0].s, twins[0].sim.intents).has(slot), 'resting at Putian').toBe(true);
        expect(twins[0].s.forms.readiness[slot], 'rest recovers faster than idling').toBeGreaterThan(twins[1].s.forms.readiness[slot] + 0.15);
      }
    }
    expect(rested, 'ready again within three weeks').toBeGreaterThan(0);
    expect(rested).toBeLessThanOrEqual(21);
    expect(back, 'back at Quanzhou once rested').toBeGreaterThan(rested);
    expect(twins[1].s.forms.region[slot], 'the idle twin never moved').toBe(from);
  }, 30_000);

  it('is refused on ground the enemy stands on', () => {
    const { sim, s, O, o, r } = world();
    const chn = o('CHN'), twn = o('TWN'), q = r('Quanzhou');
    sim.player = chn;
    declareWar(s, O, chn, twn);
    setForce(sim, r('Putian'), twn, FORCE.troops, 5000);
    sim.advance(1);
    const slot = formationsAt(s.forms, q, chn, [FORCE.troops])[0];
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: [{ slot, gen: s.forms.gen[slot] }], to: r('Putian'), rest: true } });
    expect(res.ok).toBe(false);
  }, 30_000);
});

describe('attack ships at sea while at peace', () => {
  function seaOff(sim: Sim, land: number): number {
    const g = sim.world.geo;
    for (const l of g.links) {
      const other = l.a === land ? l.b : l.b === land ? l.a : -1;
      if (other >= 0 && g.regions[other].kind === 'sea') return other;
    }
    throw new Error('no sea');
  }

  // Catches an attack that starts no war, starts one with nobody to fight, or never meets the ships.
  it('a fleet sent at Taiwanese ships off Quanzhou starts the war with Taiwan and a battle there', () => {
    const { sim, s, O, o, r } = world();
    const chn = o('CHN'), twn = o('TWN'), q = r('Quanzhou'), zone = seaOff(sim, q);
    sim.player = chn;
    setForce(sim, zone, twn, FORCE.ships, 4000);
    sim.advance(1);
    const fleet = sim.pick(chn, q, 'fleet');
    expect(fleet.length, 'a Chinese fleet at Quanzhou').toBeGreaterThan(0);
    const refused = sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: fleet, to: zone, attack: o('JPN') } });
    expect(refused.ok, 'no Japanese ships are seen there').toBe(false);
    expect(s.stance[chn * O + o('JPN')]).toBe(STANCE.peace);
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: fleet, to: zone, attack: twn } });
    expect(res.ok, res.ok ? '' : res.reason).toBe(true);
    expect(s.stance[chn * O + twn], 'the attack is war with Taiwan').toBe(STANCE.war);
    expect(s.started[chn * O + twn], 'China started it').toBe(1);
    let fought = false;
    for (let d = 0; d < 6 && !fought; d++) { sim.advance(1); fought = sim.report().battles.some((b) => b.region === zone && b.sides.includes(chn) && b.sides.includes(twn)); }
    expect(fought, 'the fleets fight at sea').toBe(true);
  }, 30_000);

  it('a wing sent at them strikes them, as war', () => {
    const { sim, s, O, o, r } = world();
    const chn = o('CHN'), twn = o('TWN'), q = r('Quanzhou'), zone = seaOff(sim, q);
    sim.player = chn;
    setForce(sim, zone, twn, FORCE.ships, 4000);
    sim.advance(1);
    let base = -1;
    for (let x = 0; x < sim.world.geo.regions.length && base < 0; x++) if (s.holder[x] === chn && distanceKm(sim.world.geo, x, zone) < 500 && sim.pick(chn, x, 'flying').length) base = x;
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, base, 'flying'), to: zone, attack: twn } });
    expect(res.ok, res.ok ? '' : res.reason).toBe(true);
    expect(s.stance[chn * O + twn]).toBe(STANCE.war);
    sim.advance(1);
    expect(sim.report().strikes.some((x) => x.to === zone && x.owner === chn && x.hit), 'the wings strike the ships').toBe(true);
  }, 30_000);
});

describe('the AI pulls the same levers at war', () => {
  // Catches a will that leaves its people where invaders stand, or leaves a worn army idle on quiet ground.
  it('Taiwan evacuates a district Chinese troops outnumber it in, and rests a worn army far from them', () => {
    const { sim, g, s, O, o, r } = world(1, true);
    const chn = o('CHN'), twn = o('TWN'), taichung = r('Taichung'), f = s.forms;
    sim.player = o('JPN');
    declareWar(s, O, chn, twn);
    setForce(sim, taichung, chn, FORCE.troops, 60_000);
    let slot = -1;
    for (let i = 0; i < MAX_FORMATIONS && slot < 0; i++) {
      if (f.alive[i] && f.owner[i] === twn && f.arm[i] === FORCE.troops && s.holder[f.region[i]] === twn && distanceKm(g, f.region[i], taichung) > 150) slot = i;
    }
    expect(slot, 'a Taiwanese army stands far from Taichung').toBeGreaterThanOrEqual(0);
    f.readiness[slot] = 0.3;
    let rested = false, evacuated = false;
    for (let d = 0; d < 8; d++) {
      sim.advance(1);
      rested ||= sim.intents.some((it) => it.rest && it.origin === 'habit' && it.forms.includes(slot));
      evacuated ||= s.evacuating[taichung] === twn;
    }
    expect(evacuated, 'Taiwan ordered Taichung\'s people out').toBe(true);
    expect(rested, 'Taiwan rested its worn army').toBe(true);
  }, 30_000);
});
