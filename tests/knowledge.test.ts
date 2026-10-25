import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from '../src/engine/sim';
import { buildRefusal, declareWar } from '../src/engine/orders';
import { LOOK, believed, believedForces, lastLook, sight, workSeen } from '../src/engine/knowledge';
import { progress, slotOf } from '../src/engine/sites';
import { distanceKm } from '../src/engine/laws/shared';
import { COMMIT, FORCE, MUNITION, cell, forceCell, munitionKind, seatHolder } from '../src/engine/world';
import { raw, sites } from '../tools/data';

function game(opts: { player?: string; usRevisit?: number; usSharesWithTaiwan?: boolean } = {}) {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  if (opts.usRevisit !== undefined) (g.revisit as Float64Array)[o('USA')] = opts.usRevisit;
  if (opts.usSharesWithTaiwan === false) (g.shares as Uint8Array)[o('USA') * O + o('TWN')] = 0;
  if (opts.player) sim.player = o(opts.player);
  return { sim, g, s, O, o, id };
}

/** A sea zone the watcher does not patrol, within strike range of one of its air bases, and that base. */
function farSea(sim: Sim, watcher: number) {
  const g = sim.world.geo, s = sim.world.state, live = sight(sim.world, watcher);
  const bases = g.regions.filter((r) => s.holder[r.id] === watcher && s.amount[forceCell(g, r.id, watcher, FORCE.planes)] > 50).map((r) => r.id);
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
    // Taiwan sees China's interior only through US satellites; here they look once, at the start.
    const { sim, g, s, o, id } = game({ usRevisit: 10_000 });
    const chn = o('CHN'), twn = o('TWN'), from = id('Changsha');
    const to = g.links.map((l) => (l.a === from ? l.b : l.b === from ? l.a : -1)).find((v) => v >= 0 && s.holder[v] === chn)!;
    sim.player = twn;
    const seenBefore = believed(sim.world, twn, from, chn, FORCE.troops);
    expect(seenBefore).toBeGreaterThan(0);
    expect(sight(sim.world, twn)[from]).toBe(LOOK.none);
    expect(sim.order({ owner: chn, origin: 'will', act: { verb: 'move', from, to, share: 1, arm: 'army' } }).ok).toBe(true);
    sim.advance(20);
    expect(s.amount[forceCell(g, from, chn, FORCE.troops)]).toBeLessThan(1);
    expect(believed(sim.world, twn, from, chn, FORCE.troops)).toBe(seenBefore);
    expect(lastLook(sim.world, twn, from).day).toBe(0);
    // The twin: daily revisits see the troops gone.
    const twin = game({ usRevisit: 1 });
    twin.sim.player = twn;
    twin.sim.order({ owner: chn, origin: 'will', act: { verb: 'move', from, to, share: 1, arm: 'army' } });
    twin.sim.advance(20);
    expect(believed(twin.sim.world, twn, from, chn, FORCE.troops)).toBe(0);
    expect(twin.sim.world.state.day - lastLook(twin.sim.world, twn, from).day).toBeLessThan(5);
  }, 60_000);

  it('strikes empty sea when the fleet moved after the last look, and stands down once it sees that', () => {
    const play = (moved: boolean) => {
      const { sim, g, s, O, o } = game();
      const chn = o('CHN'), twn = o('TWN');
      const { zone, next, base } = farSea(sim, twn);
      declareWar(s, O, chn, twn);
      s.amount[forceCell(g, zone, chn, FORCE.ships)] = 5_000;
      sim.player = twn;
      expect(believed(sim.world, twn, zone, chn, FORCE.ships)).toBeGreaterThan(0);
      if (moved) {
        s.amount[forceCell(g, next, chn, FORCE.ships)] += 5_000;
        s.amount[forceCell(g, zone, chn, FORCE.ships)] = 0;
      }
      const missiles = cell(seatHolder(g, twn), munitionKind(MUNITION.missiles));
      const missiles0 = s.amount[missiles];
      const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'strike', from: base, to: zone } });
      expect(res.ok).toBe(true);
      const day1 = sim.advance(1)[0].strikes.filter((x) => x.owner === twn && x.to === zone);
      const fired = missiles0 - s.amount[missiles];
      const ships = s.amount[forceCell(g, zone, chn, FORCE.ships)] + s.amount[forceCell(g, next, chn, FORCE.ships)];
      sim.advance(1);
      const intent = sim.intents.find((i) => i.verb === 'strike' && i.owner === twn)!;
      return { day1, fired, ships, intent };
    };
    const missed = play(true), hit = play(false);
    expect(missed.day1).toHaveLength(1);
    expect(missed.day1[0].hit).toBe(false);
    expect(missed.fired).toBeGreaterThan(0);
    expect(missed.ships).toBe(5_000);
    expect(missed.intent.status).toBe('impossible');
    expect(missed.intent.reason).toBe('no enemy seen there any more');
    expect(hit.day1[0].hit).toBe(true);
    expect(hit.ships).toBeLessThan(5_000);
    expect(hit.intent.status).toBe('striking');
  }, 60_000);

  it('refuses a strike at sea on a place the nation has not seen for days', () => {
    const { sim, g, s, O, o } = game({ usSharesWithTaiwan: false });
    const chn = o('CHN'), twn = o('TWN');
    const { zone, base } = farSea(sim, twn);
    declareWar(s, O, chn, twn);
    s.amount[forceCell(g, zone, chn, FORCE.ships)] = 5_000;
    sim.player = twn;
    sim.advance(5);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'strike', from: base, to: zone } });
    expect(res.ok).toBe(false);
    expect(res.ok ? '' : res.reason).toMatch(/has not seen .* for 5 days/);
  }, 60_000);

  it('changes what Taiwan sees when the United States shares its imagery', () => {
    const fresh = (shares: boolean) => {
      const { sim, g, o } = game({ player: 'TWN', usSharesWithTaiwan: shares });
      sim.advance(10);
      const twn = o('TWN'), taipei = g.capital[twn];
      const far = g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === o('CHN') && distanceKm(g, r.id, taipei) > 800);
      const recent = far.filter((r) => sim.world.state.day - lastLook(sim.world, twn, r.id).day <= 3).length / far.length;
      const how = lastLook(sim.world, twn, far[0].id).how;
      return { recent, how };
    };
    const shared = fresh(true), alone = fresh(false);
    expect(shared.recent).toBeGreaterThan(0.8);
    expect(alone.recent).toBe(0);
    expect(alone.how).toBe(LOOK.open);
  }, 60_000);

  it('keeps the United States out of a war over Taiwan while it has not seen the landing', () => {
    const play = (revisit: number) => {
      // China is the player, so only the AI nations around it act on their habits.
      const sim = createSim(raw, sites);
      const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
      const o = (iso: string) => g.owners.findIndex((x) => x.iso === iso);
      const chn = o('CHN'), twn = o('TWN'), usa = o('USA');
      for (const iso of ['USA', 'JPN', 'KOR']) (g.revisit as Float64Array)[o(iso)] = revisit;
      sim.player = chn;
      const live = sight(sim.world, usa);
      const target = g.regions.filter((r) => s.holder[r.id] === twn && r.kind === 'land' && !live[r.id])
        .sort((a, b) => s.amount[forceCell(g, b.id, twn, FORCE.troops)] - s.amount[forceCell(g, a.id, twn, FORCE.troops)])[0].id;
      declareWar(s, O, chn, twn);
      sim.advance(1);
      // A lodgement kept at 20k by landings each night, after the United States' last look.
      for (let d = 0; d < 14; d++) {
        s.amount[forceCell(g, target, chn, FORCE.troops)] = Math.max(20_000, s.amount[forceCell(g, target, chn, FORCE.troops)]);
        sim.advance(1);
      }
      return { stance: s.stance[usa * O + chn], commit: s.commit[usa * O + chn], seen: believedForces(sim.world, usa, target, chn) };
    };
    const blind = play(10_000), seeing = play(1);
    expect(blind.seen).toBe(0);
    expect(blind.commit).toBe(COMMIT.none);
    expect(seeing.commit).toBe(COMMIT.full);
  }, 60_000);
  it('sees a foreign building only as far as its last look caught it', () => {
    const play = (revisit: number) => {
      const { sim, g, s, o } = game();
      const chn = o('CHN'), twn = o('TWN');
      (g.revisit as Float64Array)[chn] = revisit;
      const live = sight(sim.world, chn);
      const at = g.regions.find((r) => s.holder[r.id] === twn && !live[r.id] && slotOf(g, r.id, 'power') >= 0 && !buildRefusal(g, s, twn, r.id, 'power'))!.id;
      sim.player = chn;
      expect(sim.order({ owner: twn, origin: 'will', act: { verb: 'build', at, what: 'power' } }).ok).toBe(true);
      sim.advance(60);
      const site = slotOf(g, at, 'power');
      return { truth: progress(g, s, g.sites[site]), seen: workSeen(sim.world, chn, site), own: workSeen(sim.world, twn, site) };
    };
    const blind = play(10_000), seeing = play(1);
    expect(blind.truth).toBeGreaterThan(0.04);
    expect(blind.own).toBe(blind.truth);
    expect(blind.seen).toBe(0);
    expect(seeing.seen).toBeGreaterThan(0);
    expect(Math.abs(seeing.seen - seeing.truth)).toBeLessThan(0.1);
  }, 60_000);
});
