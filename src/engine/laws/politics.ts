import { type Params } from '../rules';
import { KIND, cell, type Geography, type State } from '../world';
import type { DayReport, PoliticalEvent } from '../report';
import { atWar } from './shared';

/**
 * Who governs. A democracy holds its elections on schedule, or puts them off while enemies hold part
 * of it, and its government loses one when the public has turned well below its settled mood. Any
 * government falls once its people have stayed turned against it for long enough. A new government
 * starts with a public glad of the change and some months' grace; what it does first is the
 * nation's habits' to decide.
 */
export function politics(g: Geography, s: State, P: Params, report: DayReport) {
  const O = g.owners.length;
  // A capital falling to the enemy shakes the whole nation.
  for (const c of report.captures) {
    const o = c.from;
    if (o < 0 || g.capital[o] !== c.region || !atWar(s, O, o, c.to)) continue;
    for (let r = 0; r < g.regions.length; r++) {
      if (g.homeOwner[r] !== o || s.holder[r] !== o) continue;
      const m = cell(r, KIND.mood);
      s.amount[m] = Math.max(0, s.amount[m] - P.moodCapital * s.amount[cell(r, KIND.people)]);
    }
    report.politics.push({ owner: o, kind: 'capital' });
  }
  for (let o = 0; o < O; o++) {
    if (g.owners[o].depth !== 'deep') continue;
    let people = 0, mood = 0, occupied = false;
    for (let r = 0; r < g.regions.length; r++) {
      if (g.homeOwner[r] !== o || g.regions[r].kind !== 'land') continue;
      const h = s.holder[r];
      if (h !== o) { occupied ||= h >= 0 && atWar(s, O, o, h); continue; }
      people += s.amount[cell(r, KIND.people)];
      mood += s.amount[cell(r, KIND.mood)];
    }
    if (people <= 0) continue;
    const m = mood / people;
    const event = (kind: PoliticalEvent['kind']) => report.politics.push({ owner: o, kind });

    // A new government's grace shows as negative unrest: bad days count it up, good days leave it.
    s.unrest[o] = m < P.collapseMood ? s.unrest[o] + 1 : Math.min(0, s.unrest[o]);
    const due = s.nextElection[o] >= 0 && s.day >= s.nextElection[o];
    let fell = s.unrest[o] >= P.collapseDays;
    if (fell) {
      event('toppled');
      // The fallen government's election is not held as well; the cycle carries on from here.
      if (due) s.nextElection[o] += Math.round(g.electionTerm[o]);
    } else if (due) {
      if (occupied) {
        s.nextElection[o] += P.postponeDays;
        event('postponed');
      } else {
        s.nextElection[o] += Math.round(g.electionTerm[o]);
        fell = m < P.moodBase - P.electionSwing;
        event(fell ? 'lost' : 'held');
      }
    }
    if (!fell) continue;
    s.unrest[o] = -P.graceDays;
    for (let r = 0; r < g.regions.length; r++) {
      if (g.homeOwner[r] !== o || s.holder[r] !== o) continue;
      const pp = s.amount[cell(r, KIND.people)], c = cell(r, KIND.mood);
      s.amount[c] = Math.min(pp, s.amount[c] + P.honeymoon * pp);
    }
  }
}
