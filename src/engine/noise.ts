// The only noise in the engine: a hash of the run's seed (State.seed) and integer keys, so the same
// seed gives the same world bit for bit and a save carries its seed like any other state.

/** Keeps the streams that share an owner and a day from echoing each other. Picture estimates use a key of 0 or more here. */
export const STREAM = { stock: -1, poll: -2, belief: -3, favour: -4, patrol: -5, look: -6 } as const;

/** A number in [0, 1) from the seed and four integers. */
export function noise(seed: number, a: number, b: number, c: number, day: number): number {
  let h = Math.imul(seed + 0x2545f491, 0x9e3779b1);
  h = Math.imul(h ^ (a + 0x9e3779b9), 0x85ebca6b);
  h = Math.imul(h ^ (b + 0x7f4a7c15), 0xc2b2ae35);
  h = Math.imul(h ^ (c + 0x165667b1), 0x27d4eb2f);
  h = Math.imul(h ^ (day + 0x61c88647), 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Smooth noise in [-1, 1] that starts at 0 on day 0: a fresh value every `days` days, eased from one to the next so it never jumps. */
export function wander(seed: number, a: number, b: number, c: number, day: number, days: number): number {
  const knot = Math.floor(day / days), t = day / days - knot, ease = t * t * (3 - 2 * t);
  const at = (k: number) => (k === 0 ? 0 : 2 * noise(seed, a, b, c, k) - 1);
  const from = at(knot);
  return from + (at(knot + 1) - from) * ease;
}
