// What a nation's people believe, as shares of people, and where the starting shares come from.
// Each belief is a cell per region holding the number of people who hold it (world.ts BELIEFS), so
// it moves with them when they flee, die, are born or join up. The laws that move beliefs are in
// laws/change (relaxation toward a target set by what people live through) and laws/politics (what
// people and generals do once a belief crosses a line).

import { BELIEFS, beliefIndex, cell, peopleIn, type Belief, type Fact, type Geography, type State } from './world';
import type { Reactions } from './reactions';
import type { Params } from './rules';
import { STREAM, noise, wander } from './noise';

interface Seeds {
  readonly backing: Fact;
  readonly war: Fact;
  readonly loyalty: Fact;
  /** RSF World Press Freedom Index 2024 score, 0 to 100. */
  readonly press: Fact;
  /** What the people call themselves, for 'see themselves as ...'. */
  readonly people: string;
}

const f = (value: number, label: Fact['label'], source: string): Fact => ({ value, unit: 'share of people', label, source });
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const rsf = (score: number, rank: number): Fact => ({ value: score, unit: 'RSF score, 0 to 100', label: 'sourced', source: `RSF World Press Freedom Index 2024: ${ordinal(rank)} of 180` });

/**
 * Starting shares per nation; a nation not listed has no people on the map. China's and North Korea's
 * publics cannot be polled freely, so theirs are guesses. Polls answer slightly different questions; each source says which.
 */
export const POLLS: Readonly<Record<string, Seeds>> = {
  TWN: {
    backing: f(0.484, 'sourced', 'Taiwanese Public Opinion Foundation, January 2025: 48.4% approve of how President Lai handles his job'),
    war: f(0.678, 'sourced', 'Institute for National Defense and Security Research, October 2024: 67.8% very or somewhat willing to fight to defend Taiwan'),
    loyalty: f(0.617, 'sourced', 'NCCU Election Study Center, 2023 (released February 2024): 61.7% see themselves as Taiwanese only; 2.4% Chinese only, the rest both'),
    press: rsf(76.13, 27),
    people: 'Taiwanese, not Chinese',
  },
  JPN: {
    backing: f(0.39, 'sourced', 'NHK, January 2025: 39% approve of the Ishiba cabinet'),
    war: f(0.5, 'guess', 'no poll asks whether Japanese would back fighting in a war near Japan; the Cabinet Office (2022) found 86% see a danger of Japan being drawn into a conflict, the Asahi (2023) that 80% fear being caught up in a Taiwan war'),
    loyalty: f(0.95, 'guess', 'a nation with no rival identity at home'),
    press: rsf(62.12, 70),
    people: 'Japanese',
  },
  KOR: {
    backing: f(0.39, 'sourced', 'Gallup Korea, mid-January 2025: 39% back the governing People Power Party; the president was impeached and suspended, so party support stands in for approval'),
    war: f(0.621, 'sourced', 'Korea National Defense University, 2023 survey (released October 2024): 13.9% would join a war effort and 48.2% would support the military from the rear'),
    loyalty: f(0.95, 'guess', 'a nation with no rival identity at home; views on unification with the North are left out'),
    press: rsf(64.87, 62),
    people: 'South Korean',
  },
  CHN: {
    backing: f(0.8, 'guess', 'no free polling; surveys in China report very high satisfaction with the central government, inflated by fear of answering'),
    war: f(0.7, 'guess', 'no free polling; the World Values Survey finds most Chinese say they would fight for their country'),
    loyalty: f(0.95, 'guess', 'Han majority; Tibet and Xinjiang are not modelled apart'),
    press: rsf(23.36, 172),
    people: 'Chinese',
  },
  USA: {
    backing: f(0.39, 'sourced', 'Gallup, 2-18 December 2024: 39% approve of how President Biden handles his job'),
    war: f(0.48, 'sourced', 'Ronald Reagan Institute, Reagan National Defense Survey, November 2024 (2,510 adults): 48% support committing US forces to defend Taiwan if China invaded; the Chicago Council Survey of July 2024 found 36% for sending US troops'),
    loyalty: f(0.95, 'guess', 'a nation with no rival identity at home'),
    press: rsf(66.59, 55),
    people: 'American',
  },
  RUS: {
    backing: f(0.87, 'sourced', 'Levada Center, December 2024: 87% approve of Putin\'s activities as president; polls under censorship overstate it'),
    war: f(0.77, 'sourced', 'Levada Center, 21-27 November 2024 (1,602 adults): 77% definitely or rather support the actions of the Russian armed forces in Ukraine'),
    loyalty: f(0.95, 'guess', 'the minorities of the North Caucasus and the republics are not modelled apart'),
    press: rsf(29.86, 162),
    people: 'Russian',
  },
  PRK: {
    backing: f(0.8, 'guess', 'no polling at all; a closed state whose people hear nothing else'),
    war: f(0.8, 'guess', 'no polling at all'),
    loyalty: f(0.95, 'guess', 'no polling at all'),
    press: rsf(20.66, 177),
    people: 'North Korean',
  },
};

/**
 * How far a run's true starting opinion may sit from the poll's figure. A poll measures it with an
 * error, so each seed draws the truth evenly within this margin of the published number.
 */
export const POLL_MOE = f(0.03, 'sourced', 'Pew Research Center, "5 key things to know about the margin of error in election polls" (2016): a sample of about 1,000 adults has a margin of error near 3 points at 95% confidence (1.96 x sqrt(0.25 / 1,000) = 0.031)');

/** Where a belief stood at the start of this run: the poll's share, moved within its margin by the seed. */
export function seedOf(g: Geography, s: State, o: number, b: Belief): number {
  const i = beliefIndex(b), poll = g.beliefSeed[o * BELIEFS.length + i];
  return Math.max(0, Math.min(1, poll + POLL_MOE.value * (2 * noise(s.seed, o, i, STREAM.poll, 0) - 1)));
}

/** How far a nation's mood has drifted today from where its life puts it, for reasons the engine does not model; the same in all its regions. */
export const drift = (s: State, P: Params, o: number, b: Belief) => P.wander * wander(s.seed, o, b, STREAM.belief, s.day, P.wanderDays);

/** Per owner x BELIEFS seed shares, -1 for a nation with no polls, and per owner press freedom 0 to 1. */
export function beliefTables(isos: readonly string[]): { seed: Float64Array; press: Float64Array } {
  const seed = new Float64Array(isos.length * BELIEFS.length).fill(-1), press = new Float64Array(isos.length);
  isos.forEach((iso, o) => {
    const p = POLLS[iso];
    if (!p) return;
    seed[o * 3] = p.backing.value;
    seed[o * 3 + 1] = p.war.value;
    seed[o * 3 + 2] = p.loyalty.value;
    press[o] = p.press.value / 100;
  });
  return { seed, press };
}

/**
 * A nation's shares over the home land it still holds, its home off the map among it: out[o * 3 + column] for each belief, and -1
 * in every column where it holds no people. Columns follow BELIEFS.
 */
export function nationalShares(g: Geography, s: State, out: Float64Array = new Float64Array(g.owners.length * 3)): Float64Array {
  const people = new Float64Array(g.owners.length);
  out.fill(0);
  for (let r = 0; r < g.regions.length; r++) {
    const o = g.homeOwner[r];
    if (o < 0 || s.holder[r] !== o) continue;
    people[o] += peopleIn(s, r);
    for (let b = 0; b < 3; b++) out[o * 3 + b] += s.amount[cell(r, BELIEFS[b])];
  }
  for (let o = 0; o < g.owners.length; o++) for (let b = 0; b < 3; b++) out[o * 3 + b] = people[o] > 0 ? out[o * 3 + b] / people[o] : -1;
  return out;
}

/** One nation's share for one belief over the home land it holds, or -1 where it holds no people. */
export const national = (g: Geography, s: State, o: number, b: Belief) => nationalShares(g, s)[o * 3 + beliefIndex(b)];

/**
 * Terms moving the beliefs of `per` people per unit of the reaction out of region `from`, at its
 * shares, and into region `to` when there is one (people fleeing), or nowhere (the dead, recruits).
 */
export function carryBeliefs(rx: Reactions, s: State, from: number, per: number, to = -1) {
  const pp = peopleIn(s, from);
  if (pp <= 0) return;
  for (const b of BELIEFS) {
    const share = s.amount[cell(from, b)] / pp;
    rx.term(cell(from, b), -per * share);
    if (to >= 0) rx.term(cell(to, b), per * share);
  }
}
