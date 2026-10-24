// Determinism kit. Bit-for-bit equality across Node and every browser engine
// rests on three rules, enforced by a lint that bans Math.* outside this file:
//   1. Kernels use only + - * / sqrt min max floor (IEEE-exact). No Math.exp/log/pow/sin:
//      ECMAScript does not require them to be correctly rounded, and engines differ.
//   2. No stateful RNG. Noise is a pure hash of (seed, stream, a, b, day), so the
//      order in which reactions or owners are visited cannot change a draw.
//   3. Every loop runs in index order; no iteration over Map/Set/object keys in kernels.

import type { Day, Seed } from './ids';

/** Named streams keep draws for different purposes independent. */
export const enum Stream {
  Observe = 1,
  Contest = 2,
  Habit = 3,
}

/** Uniform in [0, 1). Pure: same arguments, same bits, everywhere. */
export function noise(seed: Seed, stream: Stream, a: number, b: number, day: Day): number {
  // TODO: splitmix32-style avalanche over the five uint32 words, then >>> 0 / 2**32.
  throw new Error('not implemented');
}

/** Approximately standard normal from two noise() draws (Irwin-Hall of 4, sqrt-only). */
export function gauss(seed: Seed, stream: Stream, a: number, b: number, day: Day): number {
  throw new Error('not implemented');
}

/** exp(x) by range reduction + fixed polynomial; identical bits on every engine. */
export function dexp(x: number): number {
  throw new Error('not implemented');
}
