import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, MAX_FORMATIONS } from '../src/engine/world';
import { TALLY, formationName, formationsAt } from '../src/engine/formations';
import { declareWar, type Intent } from '../src/engine/orders';
import type { DayReport } from '../src/engine/report';
import { raw, sites } from '../tools/data';
import { wayOut } from '../src/engine/laws/contest';
import { homePort } from '../src/engine/postures';
import { forces, recount, setForce } from '../tools/setup';

/** 5k Chinese troops sail from Quanzhou with the Eastern landing flotilla to take Jinhu, held by 50k Taiwanese. */
function landing() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, f = s.forms, O = g.owners.length;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const chn = iso('CHN'), twn = iso('TWN'), q = id('Quanzhou'), jinhu = id('Jinhu');
  const flotilla = Array.from({ length: MAX_FORMATIONS }, (_, i) => i).find((i) => f.alive[i] && formationName(g, f, i) === 'Eastern TC Navy Corvette and Landing Flotilla')!;
  f.region[flotilla] = q;
  recount(sim);
  declareWar(s, O, chn, twn);
  setForce(sim, q, chn, FORCE.troops, 5000);
  setForce(sim, jinhu, twn, FORCE.troops, 50000);
  const troops = formationsAt(f, q, chn, [FORCE.troops]);
  const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: troops.map((i) => ({ slot: i, gen: f.gen[i] })), to: jinhu } });
  if (!res.ok || !res.intent) throw new Error(res.ok ? 'no intent' : res.reason);
  return { sim, g, s, f, chn, twn, q, jinhu, flotilla, troops, landing: res.intent };
}

/** Every formation of o's standing in r, whatever order it is on: what the battle card's Pull back sends. */
const standing = (sim: ReturnType<typeof landing>['sim'], o: number, r: number, arms?: number[]) =>
  formationsAt(sim.world.state.forms, r, o, arms).map((i) => ({ slot: i, gen: sim.world.state.forms.gen[i] }));

/** The first army or air formation at sea that is not aboard a live fleet of its owner standing beside it, or ''. */
function strandedAtSea(sim: ReturnType<typeof landing>['sim']): string {
  const g = sim.world.geo, f = sim.world.state.forms;
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.arm[i] === FORCE.ships || g.regions[f.region[i]].kind !== 'sea') continue;
    const k = f.aboard[i];
    if (k < 0 || !f.alive[k] || f.arm[k] !== FORCE.ships || f.region[k] !== f.region[i] || f.owner[k] !== f.owner[i]) return `${formationName(g, f, i)} in ${g.regions[f.region[i]].name}`;
  }
  return '';
}

/** Days until China's side at Jinhu breaks, checking nobody is left at sea alone on any of them. */
function untilBroken(w: ReturnType<typeof landing>, days = 20): DayReport {
  for (let d = 0; d < days; d++) {
    const [rep] = w.sim.advance(1);
    expect(strandedAtSea(w.sim)).toBe('');
    if (rep.battles.some((b) => b.region === w.jinhu && b.fell.includes(w.chn)) || rep.surrenders.some((e) => e.owner === w.chn)) return rep;
  }
  throw new Error('the landing never broke');
}

describe('beaten landings', () => {
  // Catches troops left stranded at sea by a beaten battle, and an evacuation that never sails home.
  it('re-embark onto their fleet off the beach the day they break and are back at Quanzhou within the trip', () => {
    const w = landing(), { sim, g, s, f, chn, q, jinhu, flotilla, troops } = w;
    const rep = untilBroken(w);
    expect(rep.surrenders.filter((e) => e.owner === chn)).toEqual([]);
    const ev = rep.evacuations.find((e) => e.owner === chn && e.region === jinhu)!;
    expect(ev.fleet).toBe(flotilla);
    expect(ev.people).toBeGreaterThan(1000);
    const zone = f.region[flotilla];
    expect(g.regions[zone].kind).toBe('sea');
    for (const i of ev.forms) expect([f.region[i], f.aboard[i]]).toEqual([zone, flotilla]);
    expect(forces(sim, jinhu, chn, TALLY.troops)).toBe(0);
    sim.advance(1);
    const home = sim.intents.find((it): it is Intent => it.owner === chn && it.origin === 'posture' && it.forms.includes(flotilla) && it.status !== 'cancelled')!;
    expect(home.path[home.path.length - 1]).toBe(q);
    const due = home.eta.last;
    while (s.day < due && forces(sim, q, chn, TALLY.troops) < 0.99 * ev.people) {
      sim.advance(1);
      expect(strandedAtSea(sim)).toBe('');
    }
    expect(forces(sim, q, chn, TALLY.troops)).toBeGreaterThanOrEqual(0.99 * ev.people);
    expect(s.day).toBeLessThanOrEqual(due);
    expect(troops.some((i) => f.alive[i] && f.region[i] === q)).toBe(true);
  }, 60_000);

  // Catches a beaten side with no way off left standing, fighting on, or put to sea alone.
  it('surrender with no fleet off the beach: prisoners counted, formations ended, kit left behind', () => {
    const w = landing(), { sim, g, f, chn, twn, q, jinhu, landing: it } = w;
    for (let d = 0; d < 10 && forces(sim, jinhu, chn, TALLY.troops) <= 0; d++) sim.advance(1);
    expect(forces(sim, jinhu, chn, TALLY.troops)).toBeGreaterThan(0);
    const fleets = it.forms.filter((i) => f.arm[i] === FORCE.ships);
    expect(fleets.length).toBeGreaterThan(0);
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: fleets.map((i) => ({ slot: i, gen: f.gen[i] })), to: q } }).ok).toBe(true);
    const ashore = formationsAt(f, jinhu, chn, [FORCE.troops]), gens = ashore.map((i) => f.gen[i]);
    const rep = untilBroken(w);
    expect(rep.evacuations.filter((e) => e.owner === chn)).toEqual([]);
    const gave = rep.surrenders.find((e) => e.owner === chn && e.region === jinhu)!;
    expect(gave.by).toBe(twn);
    expect(gave.prisoners).toBeGreaterThan(1000);
    expect(gave.names).toEqual(ashore.map((i) => formationName(g, f, i)));
    expect(rep.casualties[chn]).toBeGreaterThanOrEqual(gave.prisoners);
    sim.advance(1);
    expect(ashore.filter((i, k) => f.alive[i] && f.gen[i] === gens[k])).toEqual([]);
    expect(forces(sim, jinhu, chn, TALLY.troops)).toBe(0);
    expect(strandedAtSea(sim)).toBe('');
  }, 60_000);

  // Catches a landing's lift left at sea for good once nobody is left for it to carry home.
  it('the lift of a landing that ended with nobody aboard sails home to the port it sailed from', () => {
    const w = landing(), { sim, g, s, f, chn, q, jinhu, flotilla, landing: it } = w;
    for (let d = 0; d < 10 && forces(sim, jinhu, chn, TALLY.troops) <= 0; d++) sim.advance(1);
    expect(forces(sim, jinhu, chn, TALLY.troops)).toBeGreaterThan(0);
    setForce(sim, jinhu, chn, FORCE.troops, 0);
    setForce(sim, q, chn, FORCE.troops, 0);
    sim.advance(1);
    expect(it.status).toBe('impossible');
    expect(g.regions[f.region[flotilla]].kind).toBe('sea');
    const due = s.day + 5;
    while (s.day < due && f.region[flotilla] !== q) sim.advance(1);
    expect(g.regions[f.region[flotilla]].name).toBe('Quanzhou');
  }, 60_000);

  // Catches a Pull back that a battle pins in place, and one that cannot find the ships off the beach.
  it('pull back from a beach sails home on the landing\'s own ships, before the side breaks', () => {
    const w = landing(), { sim, s, f, chn, twn, q, jinhu } = w;
    setForce(sim, jinhu, twn, FORCE.troops, 4000);
    for (let d = 0; d < 10 && forces(sim, jinhu, chn, TALLY.troops) <= 0; d++) sim.advance(1);
    sim.advance(1);
    const out = wayOut(sim.world.geo, s, sim.tally, sim.params, jinhu, chn)!;
    expect(out.fleet).toBeGreaterThanOrEqual(0);
    expect(homePort(sim.world, sim.intents, chn, out.fleet)).toBe(q);
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: standing(sim, chn, jinhu, [FORCE.troops]), to: q } });
    if (!res.ok || !res.intent) throw new Error(res.ok ? 'no intent' : res.reason);
    expect(res.intent.forms).toContain(out.fleet);
    const ashore = forces(sim, jinhu, chn, TALLY.troops);
    for (let d = 0; d < 5 && forces(sim, jinhu, chn, TALLY.troops) > 0; d++) {
      const [rep] = sim.advance(1);
      expect(rep.surrenders).toEqual([]);
      expect(strandedAtSea(sim)).toBe('');
    }
    expect(forces(sim, jinhu, chn, TALLY.troops)).toBe(0);
    expect(forces(sim, q, chn, TALLY.troops)).toBeGreaterThan(0.5 * ashore);
    expect(s.day).toBeLessThanOrEqual(res.intent.eta.last + 1);
    expect(f.alive[out.fleet]).toBe(1);
  }, 60_000);

  // Catches a Pull back on land that waits days for the battle to let it go.
  it('pull back on land leaves a battle it is losing as fast as it can march, not when the enemy lets it', () => {
    const sim = createSim(raw, sites, { habits: false });
    const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
    const iso = (c: string) => g.owners.findIndex((o) => o.iso === c), su = g.regions.find((r) => r.name === 'Suwon')!.id;
    const kor = iso('KOR'), prk = iso('PRK');
    declareWar(s, O, prk, kor);
    setForce(sim, su, prk, FORCE.troops, 250_000);
    sim.advance(1);
    const out = wayOut(g, s, sim.tally, sim.params, su, kor)!;
    expect(out.fleet).toBe(-1);
    expect(sim.order({ owner: kor, origin: 'will', act: { verb: 'move', forms: standing(sim, kor, su), to: out.to } }).ok).toBe(true);
    sim.advance(4);
    expect(forces(sim, su, kor, TALLY.troops)).toBeLessThan(1);
  }, 60_000);
});
