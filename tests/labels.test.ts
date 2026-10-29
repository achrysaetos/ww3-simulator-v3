import { describe, expect, it } from 'vitest';
import { namedGroups, type Naming } from '../src/ui/paint';
import { LOOK } from '../src/engine/knowledge';
import type { Group } from '../src/ui/badges';

const P = 0, RIVAL = 1;
const token = (owner: number, x: number, total: number, regions = [x]): Group => ({
  owner, arm: 'army', regions, total, how: owner === P ? LOOK.own : LOOK.open, age: 0, x, y: 0, sx: 0, sy: 0, radius: 19,
  command: -1, forms: [], name: `${owner}-${x}`, kit: 'tank', echelon: '', posture: null,
});
const at = (over: Partial<Naming> = {}): Naming => ({ player: P, k: 136, aim: null, selected: null, hovered: null, fighting: new Set(), ...over });

describe('which formations the map names', () => {
  const own = [token(P, 0, 9000), token(P, 2, 30000), token(P, 10, 50000)];
  const rival = token(RIVAL, 1, 80000);
  const all = [...own, rival];

  it('names the player\'s own by size at the strait view with no aim, and no foreign sighting', () => {
    expect(namedGroups(all, at()).map((b) => b.name)).toEqual(['0-10', '0-2', '0-0']);
  });

  it('with an aim names only the player\'s own within its reach, nearest first', () => {
    const aim = { at: 99, x: 0, y: 0, reach: 3 };
    expect(namedGroups(all, at({ aim })).map((b) => b.name)).toEqual(['0-0', '0-2']);
  });

  it('names a foreign sighting when hovered, selected, at the aim or in battle', () => {
    expect(namedGroups(all, at({ hovered: rival }))[0]).toBe(rival);
    expect(namedGroups(all, at({ selected: rival }))[0]).toBe(rival);
    expect(namedGroups(all, at({ aim: { at: 1, x: 50, y: 0, reach: 3 } }))[0]).toBe(rival);
    expect(namedGroups(all, at({ fighting: new Set([1]) }))[0]).toBe(rival);
  });

  it('names everything close in, the player\'s own first', () => {
    expect(namedGroups(all, at({ k: 300 })).map((b) => b.name)).toEqual(['0-10', '0-2', '0-0', '1-1']);
  });
});
