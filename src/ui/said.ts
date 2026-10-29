// What nations say in public, in the player's words: their warnings, stand-downs, claims stood down
// from and entries into wars (report.words) as toasts, and the gathering behind a footing as the
// nation's panel quotes it. They say what is true and never what to do.

import type { StandDownWord, Word } from '../engine/report';
import { gathering, type RivalSeen } from '../engine/knowledge';
import { claims } from '../engine/aims';
import { sayReasons } from '../engine/will/stakes';
import type { Tally } from '../engine/formations';
import { COMMIT, FOOTING, STANCE, type Geography, type State, type World } from '../engine/world';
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

/** A word's toast, or null when it is not the player's to hear. A claim stood down from is heard only by a player who could see the claimant's forces gather, as the panel's press line. */
export function sayWord(world: World, t: Tally, w: Word, p: number): string | null {
  const g = world.geo, s = world.state;
  const name = (x: number) => (x === p ? 'you' : g.owners[x].name);
  const who = g.owners[w.owner].name;
  if (w.kind === 'standdown') {
    if (!concerns(g, s, p, w.owner) && !concerns(g, s, p, w.toward)) return null;
    if (p >= 0 && !gathering(world, t, p, w.owner, 'watch')) return null;
    return standDownWords(g, w, p);
  }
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

/** A claimant's stand-down: where it had gathered, and the reason as it read it. */
function standDownWords(g: Geography, w: StandDownWord, p: number): string {
  const who = g.owners[w.owner].name, rival = w.toward === p ? 'you' : g.owners[w.toward].name;
  const where = w.from >= 0 ? `stands down its forces at ${g.regions[w.from].name}` : `stands down from its claim on ${rival}`;
  const months = Math.round(w.days / 30);
  const near = w.toward === p ? 'your land' : g.owners[w.toward].name;
  const fight = w.backers.map((x) => `${g.owners[x.b].name} would fight ${x.level === COMMIT.full ? 'in full' : 'with air strikes from its bases'}`);
  const why = w.why === 'home' ? 'too few of its people back a war'
    : w.why === 'window' ? `it pressed for ${months} months without seeing its moment to strike`
    : fight.length ? `${list(fight)}, so the sea and air near ${near} would not be its own` : `the sea and air near ${near} are no longer its own`;
  return `${who} ${where}: ${why}.`;
}

const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
