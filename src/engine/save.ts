// A saved game: everything that changes, as one JSON file, loaded back bit for bit.
//
// The encoder is generic over shape. It walks the sim's changing parts field by field (typed arrays,
// plain arrays, plain objects, numbers, strings, booleans), so a field added to State, Causes, the day
// report or an intent is saved and loaded with no edit here. Anything else (a Map, a class instance)
// throws on save, so a new kind of field cannot be lost silently.
//
// A save is refused unless three things match this build: the format number, a hash of the geography
// it was played on, and the layout of every field it restores (names, array types and lengths).

import type { Causes } from './reactions';
import type { Intent } from './orders';
import type { DayReport } from './report';
import type { Geography, State } from './world';

/** Bump when the envelope below changes, or when an intent's fields change meaning. */
export const SAVE_FORMAT = 10;

/** The parts of a running sim that a save holds. */
export interface SimParts {
  readonly state: State;
  readonly causes: Causes;
  /** Yesterday's report: today's laws read it. */
  readonly report: DayReport;
  readonly intents: Intent[];
}

export interface SaveFile {
  readonly format: number;
  /** Hash of the geography the game was played on. */
  readonly world: string;
  /** The date and nation, readable without decoding the rest. */
  readonly day: number;
  readonly player: number;
  /** The next order id. */
  readonly nextId: number;
  readonly parts: Packed;
}

export type Opened =
  | { readonly ok: true; readonly day: number; readonly player: number; readonly nextId: number; readonly apply: (into: SimParts) => void }
  | { readonly ok: false; readonly reason: string };

type Packed = null | boolean | number | string | Packed[] | { readonly [k: string]: Packed };
type TypedArray = Float64Array | Float32Array | Int32Array | Uint32Array | Int16Array | Uint16Array | Int8Array | Uint8Array;
const TYPED: Record<string, { new (n: number | ArrayBuffer): TypedArray }> = {
  Float64Array, Float32Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array,
};

export function writeSave(geo: Geography, parts: SimParts, player: number, nextId: number): SaveFile {
  return { format: SAVE_FORMAT, world: worldHash(geo), day: parts.state.day, player, nextId, parts: pack(parts) };
}

/**
 * Checks a save against this build, with `like` as the layout it must match, and changes nothing.
 * If it fits, `apply` writes it over a sim's parts in place, so that whoever holds the state's
 * arrays keeps seeing the live ones.
 */
export function openSave(geo: Geography, like: SimParts, file: unknown): Opened {
  if (!isRecord(file) || typeof file.format !== 'number' || typeof file.day !== 'number' || typeof file.player !== 'number' || typeof file.nextId !== 'number' || !('parts' in file)) return { ok: false, reason: 'This is not a saved game.' };
  if (file.format !== SAVE_FORMAT) return { ok: false, reason: 'This save comes from another version of the game and cannot be loaded.' };
  if (file.world !== worldHash(geo)) return { ok: false, reason: 'This save was played on different world data, from another version of the game, and cannot be loaded.' };
  let got: unknown;
  try {
    got = unpack(file.parts as Packed);
  } catch {
    return { ok: false, reason: 'This saved game is damaged.' };
  }
  if (!isRecord(got) || shape(got) !== shape(like)) return { ok: false, reason: 'This save comes from another version of the game, whose world is laid out differently, and cannot be loaded.' };
  const saved = got;
  return { ok: true, day: file.day as number, player: file.player, nextId: file.nextId, apply: (into) => overwrite(into, saved) };
}

/** Copies every field of `from` into `to`, whose layout has been checked to match. */
function overwrite(to: object, from: object) {
  const t = to as Record<string, unknown>, f = from as Record<string, unknown>;
  for (const k of Object.keys(t)) {
    const v = t[k];
    if (ArrayBuffer.isView(v)) (v as TypedArray).set(f[k] as TypedArray);
    else if (Array.isArray(v)) v.splice(0, v.length, ...(f[k] as unknown[]));
    else if (isRecord(v)) overwrite(v, f[k] as object);
    else t[k] = f[k];
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v) && !ArrayBuffer.isView(v);

function pack(v: unknown): Packed {
  if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : { $: 'num', v: Object.is(v, -0) ? '-0' : String(v) };
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (ArrayBuffer.isView(v)) return packArray(v as TypedArray);
  if (Array.isArray(v)) return v.map(pack);
  if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const out: Record<string, Packed> = {};
    for (const [k, x] of Object.entries(v)) out[k] = pack(x);
    return out;
  }
  throw new Error(`a save cannot hold a ${typeof v === 'object' ? v!.constructor.name : typeof v}`);
}

function unpack(p: Packed): unknown {
  if (Array.isArray(p)) return p.map(unpack);
  if (p === null || typeof p !== 'object') return p;
  if (p.$ === 'num') return Number(p.v);
  if (typeof p.$ === 'string') return unpackArray(p);
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(p)) out[k] = unpack(x);
  return out;
}

/**
 * A typed array as runs of one value: most cells hold nothing, or the same as their neighbour, so
 * this keeps a save small enough for browser storage. Runs compare the elements' bits, so -0 stays
 * -0; arrays of 4- and 8-byte elements compare through one Uint32 view, which keeps the loop fast.
 */
function packArray(a: TypedArray): Packed {
  const wide = a.BYTES_PER_ELEMENT >= 4;
  const words = wide ? new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2) : new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const W = wide ? a.BYTES_PER_ELEMENT >> 2 : a.BYTES_PER_ELEMENT;
  const len = new Uint32Array(a.length), val = new (wide ? Uint32Array : Uint8Array)(words.length);
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    let same = i > 0;
    for (let w = 0; same && w < W; w++) same = words[i * W + w] === words[(i - 1) * W + w];
    if (same) { len[k - 1]++; continue; }
    for (let w = 0; w < W; w++) val[k * W + w] = words[i * W + w];
    len[k++] = 1;
  }
  return { $: a.constructor.name, n: a.length, len: toBase64(len.subarray(0, k)), val: toBase64(val.subarray(0, k * W)) };
}

function unpackArray(p: { readonly [k: string]: Packed }): TypedArray {
  const Ctor = TYPED[p.$ as string];
  if (!Ctor || typeof p.n !== 'number' || typeof p.len !== 'string' || typeof p.val !== 'string') throw new Error('not an array');
  const len = new Uint32Array(fromBase64(p.len)), val = new Ctor(fromBase64(p.val));
  if (len.length !== val.length) throw new Error('runs do not match');
  const out = new Ctor(p.n);
  let i = 0;
  for (let j = 0; j < len.length; i += len[j++]) out.fill(val[j], i, i + len[j]);
  if (i !== p.n) throw new Error('runs do not cover the array');
  return out;
}

/** Field names, array types and lengths, nested; lists count as one shape whatever they hold. */
function shape(v: unknown): string {
  if (ArrayBuffer.isView(v)) return `${v.constructor.name}[${(v as TypedArray).length}]`;
  if (Array.isArray(v)) return '[]';
  if (isRecord(v)) return `{${Object.keys(v).sort().map((k) => `${k}:${shape(v[k])}`).join(',')}}`;
  return typeof v;
}

const hashes = new WeakMap<Geography, string>();

/** A hash of everything the geography holds, the world data a save was played on. */
export function worldHash(geo: Geography): string {
  const known = hashes.get(geo);
  if (known) return known;
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  const mix = (x: number) => {
    h1 = Math.imul(h1 ^ x, 0x01000193);
    h2 = Math.imul(h2 + x, 0x5bd1e995) ^ (h2 >>> 15);
  };
  const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
  const walk = (v: unknown) => {
    if (typeof v === 'number') { f64[0] = v; mix(u32[0]); mix(u32[1]); }
    else if (typeof v === 'string') { mix(v.length); for (let i = 0; i < v.length; i++) mix(v.charCodeAt(i)); }
    else if (typeof v === 'boolean') mix(v ? 1 : 2);
    else if (ArrayBuffer.isView(v)) { const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength); mix(b.length); for (let i = 0; i < b.length; i++) mix(b[i]); }
    else if (Array.isArray(v)) { mix(v.length); for (const x of v) walk(x); }
    else if (isRecord(v)) for (const k of Object.keys(v).sort()) { walk(k); walk(v[k]); }
  };
  walk(geo);
  const h = (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
  hashes.set(geo, h);
  return h;
}

function toBase64(a: TypedArray): string {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): ArrayBuffer {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}
