import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Row {
  owner: string; name: string; parent: string; arm: 'army' | 'fleet' | 'air'; region: number; people: number;
  kit: Partial<Record<'armour' | 'artillery' | 'airDefence' | 'aircraft' | 'warships' | 'lift', number>>;
  magazine: { interceptors: number; missiles: number };
  label: string; source: string; onlyAtWar?: true; whiteHulls?: number;
}

const read = (name: string) => JSON.parse(readFileSync(new URL(`../data-build/out/${name}`, import.meta.url), 'utf8'));
const { rows } = read('orbat.json') as { rows: Row[] };
const world = read('world.json') as {
  owners: { id: string; facts: Record<string, { value: number } | undefined> }[];
  regions: { kind: string; ports: number; owner: string }[];
  forces: { owner: string; troops: number; ships: number; planes: number }[];
};
const standing = rows.filter((r) => !r.onlyAtWar);
const sum = (rs: Row[], f: (r: Row) => number) => rs.reduce((a, r) => a + f(r), 0);

describe('orbat.json', () => {
  it('matches world.json people per owner and service within 1%', () => {
    const SERVICE = { army: 'troops', fleet: 'ships', air: 'planes' } as const;
    let checked = 0;
    for (const o of world.owners) {
      const forces = world.forces.filter((f) => f.owner === o.id);
      // Forces at a home off the map are beyond the box world.json counts, and a coast guard is not its navy.
      const mine = standing.filter((r) => r.owner === o.id && world.regions[r.region].kind !== 'home' && !r.whiteHulls);
      if (forces.length) {
        for (const [arm, key] of Object.entries(SERVICE)) {
          const want = forces.reduce((a, f) => a + f[key], 0);
          const got = sum(mine.filter((r) => r.arm === arm), (r) => r.people);
          expect(Math.abs(got - want), `${o.id} ${arm}: ${got} vs ${want}`).toBeLessThanOrEqual(want * 0.01);
        }
        checked++;
      } else if (o.facts.armedForces && world.regions.some((r) => r.owner === o.id)) {
        const want = o.facts.armedForces.value;
        expect(Math.abs(sum(mine, (r) => r.people) - want), o.id).toBeLessThanOrEqual(want * 0.01);
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(11);
  });

  it('gives China\'s coast guard its own sourced 17,000 people, outside the navy', () => {
    const guard = rows.filter((r) => r.whiteHulls);
    expect(guard.map((r) => r.owner)).toEqual(['CHN', 'CHN', 'CHN']);
    expect(sum(guard, (r) => r.people)).toBe(17_000);
    for (const r of guard) expect(r.people / r.whiteHulls!).toBeLessThan(40);
  });

  it('gives every owner with land on the map its forces', () => {
    const owners = new Set(standing.map((r) => r.owner));
    for (const o of world.owners) if (world.regions.some((r) => r.owner === o.id)) expect(owners.has(o.id), o.id).toBe(true);
    expect(owners.has('USA')).toBe(true);
  });

  it('stands armies and air forces on land and fleets in a port or at sea, or at a home off the map', () => {
    for (const r of rows) {
      const g = world.regions[r.region];
      expect(g, `${r.owner} ${r.name}`).toBeDefined();
      const ok = g.kind === 'home' || (r.arm === 'fleet' ? g.kind === 'sea' || (g.kind === 'land' && g.ports > 0) : g.kind === 'land' || g.kind === 'outside');
      expect(ok, `${r.owner} ${r.name} (${r.arm}) in a ${g.kind} region with ${g.ports} ports`).toBe(true);
    }
  });

  it('names each formation once per owner and labels and sources every row', () => {
    const seen = new Set<string>();
    for (const r of rows) {
      const key = `${r.owner}\t${r.name}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(['measured', 'sourced', 'guess']).toContain(r.label);
      expect(r.source.length, key).toBeGreaterThan(20);
      expect(r.people, key).toBeGreaterThanOrEqual(0);
    }
  });

  it('holds no more kit of a kind than world.json counts for a deep nation, give or take 10%', () => {
    for (const id of ['CHN', 'TWN', 'JPN', 'KOR', 'PRK']) {
      const facts = world.owners.find((o) => o.id === id)!.facts;
      for (const k of ['armour', 'artillery', 'airDefence'] as const) {
        const got = sum(rows.filter((r) => r.owner === id), (r) => r.kit[k] ?? 0);
        expect(got, `${id} ${k}: ${got} vs ${facts[k]!.value}`).toBeLessThanOrEqual(facts[k]!.value * 1.1);
      }
    }
  });

  it('carries China\'s v1 naval lift in peacetime and the requisitioned ferries only at war', () => {
    const china = rows.filter((r) => r.owner === 'CHN');
    const peace = sum(china.filter((r) => !r.onlyAtWar), (r) => r.kit.lift ?? 0);
    const war = sum(china.filter((r) => r.onlyAtWar), (r) => r.kit.lift ?? 0);
    console.log(`China's lift berths: ${peace} in naval hulls (v1), ${war} more at war`);
    expect(peace).toBe(41_200);
    expect(china.find((r) => r.name === 'Fujian RO-RO requisition')?.onlyAtWar).toBe(true);
    expect(war).toBeGreaterThan(0);
  });
});
