// The snapshot files as the engine takes them, read from disk for tools and tests.

import { readFileSync } from 'node:fs';
import type { RawSites, RawWorld } from '../src/engine/snapshot';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../data-build/out/${name}`, import.meta.url), 'utf8'));
/** world.json with goods.json and orbat.json attached, as the engine reads the world. */
export const raw = { ...read('world.json'), goods: read('goods.json'), orbat: read('orbat.json') } as RawWorld;
export const sites = read('sites.json') as RawSites;
