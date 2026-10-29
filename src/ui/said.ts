// What nations say in public, in the player's words: their warnings, stand-downs and entries into
// wars (report.words) as toasts, and the gathering behind a footing as the nation's panel quotes it.
// They say what is true and never what to do.

import type { Word } from '../engine/report';
import type { RivalSeen } from '../engine/knowledge';
import { claims } from '../engine/aims';
import { sayReasons } from '../engine/will/stakes';
import { COMMIT, FOOTING, STANCE, type Geography, type State } from '../engine/world';
import { fmt } from './paint';

/** Troops and sailors as the intelligence line counts them. */
export function forcesWords(x: Pick<RivalSeen, 'troops' | 'sailors'>): string {
  return [x.troops >= 1 ? `${fmt(x.troops)} troops` : '', x.sailors >= 1 ? `${fmt(x.sailors)} sailors on warships` : ''].filter(Boolean).join(' and ');
}

/** Whether news of nation x is the player's to hear: the player, its allies and partners, or anyone in watch mode. */
function concerns(g: Geography, s: State, p: number, x: number): boolean {
  const O = g.owners.length;
  return p < 0 || x === p || (x >= 0 && (s.stance[p * O + x] === STANCE.ally || g.partners[p * O + x] === 1));
}

/** A gathering as the nation that saw it says it: where, across from whose land, and against what it usually sees. */
export function sawWords(g: Geography, p: number, speaker: number, seen: RivalSeen): string {
  const land = g.regions[seen.at].name;
  const whose = seen.for === p ? `your ${land}` : seen.for === speaker ? `its ${land}` : `${g.owners[seen.for].name}'s ${land}`;
  return `it has seen ${forcesWords(seen)} gather at ${g.regions[seen.from].name}, across from ${whose}, up from the ${fmt(seen.before)} it usually sees there`;
}

/** A word's toast, or null when it is not the player's to hear. */
export function sayWord(g: Geography, s: State, w: Word, p: number): string | null {
  const name = (x: number) => (x === p ? 'you' : g.owners[x].name);
  const who = g.owners[w.owner].name;
  if (w.kind === 'footing') {
    if (!concerns(g, s, p, w.owner) && !concerns(g, s, p, w.toward)) return null;
    if (!w.seen) return `${who} stands down toward ${name(w.toward)}.`;
    return `${who} ${w.footing === FOOTING.ready ? 'warns' : 'is watching'} ${name(w.toward)}: ${sawWords(g, p, w.owner, w.seen)}.`;
  }
  if (!concerns(g, s, p, w.owner) && !concerns(g, s, p, w.toward) && !concerns(g, s, p, w.beside)) return null;
  const why = w.reasons.length ? `: ${sayReasons(g, w.toward, w.reasons)}` : '';
  const how = w.level === COMMIT.limited ? ', with air strikes from its bases' : '';
  if (!w.joined) return `${who} now fights ${name(w.toward)} in full${why}.`;
  if (w.beside === p) return `${who} enters the war beside you against ${g.owners[w.toward].name}${how}${why}.`;
  return `${who} enters the war against ${name(w.toward)}${w.beside >= 0 && w.toward !== p ? `, beside ${g.owners[w.beside].name}` : ''}${how}${why}.`;
}

/** A war begun on the player by a nation, not entered: its constitution's claim when it has one, as the toast says it. */
export function atWarWords(g: Geography, b: number, p: number): string {
  return `${g.owners[b].name} is at war with you${claims(g, b, p) ? `: its constitution claims your land` : ''}.`;
}
