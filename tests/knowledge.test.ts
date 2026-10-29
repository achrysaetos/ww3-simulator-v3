import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { buildRefusal, declareWar } from '../src/engine/orders';
import { LOOK, believed, lastLook, sight, workSeen } from '../src/engine/knowledge';
import { progress, slotOf } from '../src/engine/sites';
import { distanceKm } from '../src/engine/laws/shared';
import { FORCE, FORM, STANCE } from '../src/engine/world';
import { TALLY, heldBy } from '../src/engine/formations';
import { raw, sites } from '../tools/data';
import { forces, setForce } from '../tools/setup';

function game(opts: { player?: string } = {}) {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  if (opts.player) sim.player = o(opts.player);
  return { sim, g, s, O, o, id };
}

/** A sea zone the watcher does not patrol, within strike range of one of its air bases, and that base. */
function farSea(sim: Sim, watcher: number) {
  const g = sim.world.geo, s = sim.world.state, live = sight(sim.world, sim.tally, watcher);
  const bases = g.regions.filter((r) => s.holder[r.id] === watcher && forces(sim, r.id, watcher, TALLY.aircraft) > 50).map((r) => r.id);
  for (const z of g.regions) {
    if (z.kind !== 'sea' || live[z.id]) continue;
    const base = bases.find((b) => distanceKm(g, b, z.id) < 0.8 * sim.params.airRangeKm);
    if (base === undefined) continue;
    const next = g.links.map((l) => (l.a === z.id ? l.b : l.b === z.id ? l.a : -1)).find((v) => v >= 0 && g.regions[v].kind === 'sea' && !live[v]);
    if (next !== undefined) return { zone: z.id, next, base };
  }
  throw new Error('no unwatched sea in range');
}

describe('what a nation knows', () => {
  it('still places a force where its last look saw it after the force has moved', () => {
    // Taiwan sees China's interior only from open sources, taken once at the start.
    const play = (wingThere: boolean) => {
      const { sim, g, s, o, id } = game();
      const chn = o('CHN'), twn = o('TWN'), from = id('Changsha');
      const to = g.links.map((l) => (l.a === from ? l.b : l.b === from ? l.a : -1)).find((v) => v >= 0 && s.holder[v] === chn)!;
      if (wingThere) setForce(sim, from, twn, FORCE.planes, 1);
      sim.player = twn;
      const live = sight(sim.world, sim.tally, twn)[from], before = believed(sim.world, sim.tally, twn, from, chn, TALLY.troops);
      expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, from, 'army'), to } }).ok).toBe(true);
      sim.advance(20);
      return { live, before, gone: forces(sim, from, chn, TALLY.troops), after: believed(sim.world, sim.tally, twn, from, chn, TALLY.troops), look: lastLook(sim.world, twn, from) };
    };
    const blind = play(false), seeing = play(true);
    expect(blind.live).toBe(LOOK.none);
    expect(blind.before).toBeGreaterThan(0);
    expect(blind.gone).toBeLessThan(1);
    expect(blind.after).toBe(blind.before);
    expect(blind.look).toEqual({ day: 0, how: LOOK.open });
    // The twin: a Taiwanese wing in Changsha sees the troops gone.
    expect(seeing.live).toBe(LOOK.watched);
    expect(seeing.after).toBe(0);
  }, 60_000);

  it('strikes empty sea when the fleet moved after the last look, and covers the empty sea once it sees that', () => {
    const play = (moved: boolean) => {
      const { sim, g, s, O, o } = game();
      const chn = o('CHN'), twn = o('TWN');
      const { zone, next, base } = farSea(sim, twn);
      declareWar(s, O, chn, twn);
      setForce(sim, zone, chn, FORCE.ships, 5_000);
      sim.player = twn;
      expect(believed(sim.world, sim.tally, twn, zone, chn, TALLY.sailors)).toBeGreaterThan(0);
      if (moved) {
        setForce(sim, next, chn, FORCE.ships, forces(sim, next, chn, TALLY.sailors) + 5_000);
        setForce(sim, zone, chn, FORCE.ships, 0);
      }
      const missiles0 = heldBy(g, s, twn, FORM.missiles);
      const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: sim.pick(twn, base, 'air'), to: zone } });
      expect(res.ok).toBe(true);
      const day1 = sim.advance(1)[0].strikes.filter((x) => x.owner === twn && x.to === zone);
      const fired = missiles0 - heldBy(g, s, twn, FORM.missiles);
      const ships = forces(sim, zone, chn, TALLY.sailors) + forces(sim, next, chn, TALLY.sailors);
      const day2 = sim.advance(1)[0];
      const intent = sim.intents.find((i) => i.verb === 'fly' && i.owner === twn)!;
      return { day1, fired, ships, intent, struck: day2.strikes.some((x) => x.owner === twn), cover: day2.skyAir[zone * O + twn] };
    };
    const missed = play(true), hit = play(false);
    expect(missed.day1).toHaveLength(1);
    expect(missed.day1[0].hit).toBe(false);
    expect(missed.fired).toBeGreaterThan(0);
    expect(missed.ships).toBe(5_000);
    expect(missed.intent.status).toBe('flying');
    expect(missed.struck).toBe(false);
    expect(missed.cover).toBeGreaterThan(0);
    expect(hit.day1[0].hit).toBe(true);
    expect(hit.ships).toBeLessThan(5_000);
    expect(hit.intent.status).toBe('flying');
  }, 60_000);

  it('refuses a strike at sea on a place the nation has not seen for days', () => {
    const { sim, s, O, o } = game();
    const chn = o('CHN'), twn = o('TWN');
    const { zone, base } = farSea(sim, twn);
    declareWar(s, O, chn, twn);
    setForce(sim, zone, chn, FORCE.ships, 5_000);
    sim.player = twn;
    sim.advance(5);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: sim.pick(twn, base, 'air'), to: zone } });
    expect(res.ok).toBe(false);
    expect(res.ok ? '' : res.reason).toMatch(/has not seen .* for 5 days/);
  }, 60_000);

  it('sees what its allies see', () => {
    const play = (allied: boolean) => {
      const { sim, g, s, O, o } = game({ player: 'JPN' });
      const jpn = o('JPN'), usa = o('USA');
      const ally = sight(sim.world, sim.tally, jpn);
      s.stance[jpn * O + usa] = s.stance[usa * O + jpn] = STANCE.peace;
      const alone = sight(sim.world, sim.tally, jpn);
      if (allied) s.stance[jpn * O + usa] = s.stance[usa * O + jpn] = STANCE.ally;
      sim.advance(3);
      const byUs = g.regions.filter((r) => ally[r.id] && !alone[r.id]);
      return { byUs: byUs.length, fresh: byUs.filter((r) => lastLook(sim.world, jpn, r.id).how === LOOK.watched && s.day - lastLook(sim.world, jpn, r.id).day <= 1).length / Math.max(1, byUs.length) };
    };
    const allied = play(true), apart = play(false);
    expect(allied.byUs).toBeGreaterThan(20);
    expect(allied.fresh).toBe(1);
    expect(apart.fresh).toBe(0);
  }, 60_000);

  it('sees a foreign building only as far as its last look caught it', () => {
    const play = (wingThere: boolean) => {
      const { sim, g, s, o } = game();
      const chn = o('CHN'), twn = o('TWN');
      const live = sight(sim.world, sim.tally, chn);
      const at = g.regions.find((r) => s.holder[r.id] === twn && !live[r.id] && slotOf(g, r.id, 'power') >= 0 && !buildRefusal(g, s, twn, r.id, 'power'))!.id;
      if (wingThere) setForce(sim, at, chn, FORCE.planes, 1);
      sim.player = chn;
      expect(sim.order({ owner: twn, origin: 'will', act: { verb: 'build', at, what: 'power' } }).ok).toBe(true);
      sim.advance(60);
      const site = slotOf(g, at, 'power');
      return { truth: progress(g, s, g.sites[site]), seen: workSeen(sim.world, chn, site), own: workSeen(sim.world, twn, site) };
    };
    const blind = play(false), seeing = play(true);
    expect(blind.truth).toBeGreaterThan(0.04);
    expect(blind.own).toBe(blind.truth);
    expect(blind.seen).toBe(0);
    expect(seeing.seen).toBeGreaterThan(0);
    expect(Math.abs(seeing.seen - seeing.truth)).toBeLessThan(0.1);
  }, 60_000);
});
