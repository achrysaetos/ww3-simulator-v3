import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { declareWar } from '../src/engine/orders';
import { MAX_FORMATIONS } from '../src/engine/world';
import { NAMING, TALLY, forcesAt } from '../src/engine/formations';
import { friendly } from '../src/engine/laws/shared';
import { raw, sites } from '../tools/data';

/** guess: the strength under which a side in a battle is a ghost, and the days in a row it may stay one (design forces.md test 1). A day on which the weak side loses half or more is a collapse, not a ghost's day. */
const GHOST = 1_000, GHOST_DAYS = 3;

/** North Korea attacks; both Koreas' wills run the war for 180 days with no scripted orders. */
function war(seed: number) {
  const sim = createSim(raw, sites, { seed });
  const g = sim.world.geo, s = sim.world.state, O = g.owners.length;
  const own = (iso: string) => g.owners.findIndex((o) => o.iso === iso);
  const prk = own('PRK'), kor = own('KOR');
  sim.player = -1;
  declareWar(s, O, prk, kor);
  const korea = new Set(g.regions.filter((r) => r.kind === 'land' && (raw.regions[r.id].owner === 'KOR' || raw.regions[r.id].owner === 'PRK')).map((r) => r.id));
  const fought = new Map<number, number>(), run = new Map<number, number>(), weakest = new Map<number, number>(), takenBy = new Map<number, number>();
  const changed = new Set<number>(), unforced: string[] = [];
  let screens = 0, ghost = 0;
  for (let d = 1; d <= 180; d++) {
    const held = new Map<number, boolean>();
    for (const [r, o] of takenBy) {
      let troops = 0;
      for (let b = 0; b < O; b++) if (friendly(s, O, o, b)) troops += forcesAt(sim.tally, O, r, b, TALLY.troops);
      held.set(r, troops >= 1);
    }
    const [rep] = sim.advance(1);
    for (const r of korea) {
      const b = rep.battles.find((x) => x.region === r);
      if (b) fought.set(r, d);
      const weak = b ? Math.min(...b.str) : Infinity, collapsing = weak <= (weakest.get(r) ?? Infinity) / 2;
      weakest.set(r, weak);
      run.set(r, weak < GHOST ? (run.get(r) ?? 0) + (collapsing ? 0 : 1) : 0);
      ghost = Math.max(ghost, run.get(r)!);
    }
    for (const c of rep.captures) {
      if (!korea.has(c.region)) continue;
      changed.add(c.region);
      if (takenBy.get(c.region) === c.from && held.get(c.region) && (fought.get(c.region) ?? -Infinity) < d - GHOST_DAYS) unforced.push(`${g.regions[c.region].name} on day ${d}`);
      takenBy.set(c.region, c.to);
    }
    const f = s.forms;
    for (let i = 0; i < MAX_FORMATIONS; i++) if (f.alive[i] && f.naming[i] === NAMING.screen && (f.owner[i] === prk || f.owner[i] === kor)) screens++;
  }
  return { changed: changed.size, unforced, screens, ghost };
}

describe('Korea, both wills, the line moves and taken ground stays (design forces.md test 1)', () => {
  for (const seed of [1, 2, 3, 4]) {
    it(`seed ${seed}`, () => {
      const w = war(seed);
      expect(w.changed).toBeGreaterThanOrEqual(3);
      expect(w.unforced).toEqual([]);
      expect(w.screens).toBeGreaterThan(0);
      expect(w.ghost).toBeLessThanOrEqual(GHOST_DAYS);
    }, 180_000);
  }
});
