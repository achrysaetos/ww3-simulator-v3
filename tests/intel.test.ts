import { expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE } from '../src/engine/world';
import { TALLY } from '../src/engine/formations';
import { rivalSeen } from '../src/engine/knowledge';
import { forcesWords } from '../src/engine/chronicle';
import { raw, sites } from '../tools/data';
import { forces, setForce } from '../tools/setup';
import { intelBrackets } from '../src/ui/brackets';
import { fmt } from '../src/ui/paint';

// Catches a bracket that counts the gathering otherwise than the intelligence line, rings another place, or stays after the troops go.
it('a gathering the player has seen is bracketed at its place with the intelligence line\'s count and age, and goes when they leave', () => {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo;
  const iso = (c: string) => g.owners.findIndex((o) => o.iso === c);
  const chn = iso('CHN'), twn = iso('TWN');
  sim.player = twn;
  const q = g.regions.find((r) => r.name === 'Quanzhou')!.id;
  sim.advance(2);
  const usual = forces(sim, q, chn, TALLY.troops);
  setForce(sim, q, chn, FORCE.troops, 80_000);
  sim.advance(3);
  const seen = rivalSeen(sim.world, sim.tally, twn, chn)!;
  expect(seen?.from, 'Taiwan sees the gathering at Quanzhou').toBe(q);
  const ring = intelBrackets(sim).filter((b) => b.owner === chn && b.regions.includes(q));
  expect(ring.map((b) => [b.regions, b.lines])).toEqual([[[q], [`China · ${forcesWords(seen)}, up from ${fmt(seen.before)}`, `seen today · within 10% · confidence ${seen.confidence}`]]]);
  setForce(sim, q, chn, FORCE.troops, usual);
  sim.advance(3);
  expect(intelBrackets(sim).filter((b) => b.regions.includes(q))).toEqual([]);
}, 60_000);
