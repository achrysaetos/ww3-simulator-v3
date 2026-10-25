import { type Params } from '../rules';
import { KIND, cell, seedOf, type Geography, type State, peopleIn } from '../world';
import type { DayReport, PoliticalEvent } from '../report';
import { nationalShares } from '../beliefs';
import { atWar, inNationAtWar } from './shared';

/**
 * Who governs, and what people do once their beliefs cross a line. Each nation's war clock and
 * casualty count are kept here. Where fewer than protestLine back the government, protests and
 * strikes spread (the output they cost is in laws/convert). A democracy holds its elections on
 * schedule, or puts them off while enemies hold part of it, and its government loses one when
 * backing has fallen well below where polls put it. Any government falls once fewer than
 * collapseLine have backed it for collapseDays; where no elections are held, the generals and the
 * party elite bring it down the same way once few back its war. A new government starts with some
 * people glad of the change and some months' grace; what it does first is the nation's habits' to decide.
 */
export function politics(g: Geography, s: State, P: Params, report: DayReport) {
  const O = g.owners.length;
  for (const c of report.captures) {
    const o = c.from;
    if (o >= 0 && g.capital[o] === c.region && atWar(s, O, o, c.to)) report.politics.push({ owner: o, kind: 'capital' });
  }
  const shares = nationalShares(g, s);
  for (let o = 0; o < O; o++) {
    const war = inNationAtWar(s, O, o);
    if (!war) { s.warStart[o] = -1; s.casualties[o] = 0; }
    else {
      if (s.warStart[o] < 0) s.warStart[o] = s.day;
      s.casualties[o] += report.casualties[o];
    }
    if (g.owners[o].depth !== 'deep') continue;
    const backing = shares[o * 3], warSupport = shares[o * 3 + 1];
    if (backing < 0) continue;
    let occupied = false;
    for (let r = 0; r < g.regions.length && !occupied; r++) {
      const h = s.holder[r];
      occupied = g.homeOwner[r] === o && g.regions[r].kind === 'land' && h !== o && h >= 0 && atWar(s, O, o, h);
    }
    const event = (kind: PoliticalEvent['kind']) => report.politics.push({ owner: o, kind });

    const protesting = backing < P.protestLine ? 1 : 0;
    if (protesting !== s.protesting[o]) event(protesting ? 'protests' : 'calm');
    s.protesting[o] = protesting;

    // A new government's grace shows as negative unrest: bad days count it up, good days leave it.
    const elections = g.electionTerm[o] > 0;
    const generals = !elections && war && warSupport < P.coupWar;
    s.unrest[o] = backing < P.collapseLine || generals ? s.unrest[o] + 1 : Math.min(0, s.unrest[o]);
    const due = s.nextElection[o] >= 0 && s.day >= s.nextElection[o];
    let fell = s.unrest[o] >= P.collapseDays;
    if (fell) {
      event(backing >= P.collapseLine ? 'coup' : 'toppled');
      // The fallen government's election is not held as well; the cycle carries on from here.
      if (due) s.nextElection[o] += Math.round(g.electionTerm[o]);
    } else if (due) {
      if (occupied) {
        s.nextElection[o] += P.postponeDays;
        event('postponed');
      } else {
        s.nextElection[o] += Math.round(g.electionTerm[o]);
        fell = backing < seedOf(g, o, KIND.backing) - P.electionSwing;
        event(fell ? 'lost' : 'held');
      }
    }
    if (!fell) continue;
    s.unrest[o] = -P.graceDays;
    for (let r = 0; r < g.regions.length; r++) {
      if (g.homeOwner[r] !== o || s.holder[r] !== o) continue;
      const pp = peopleIn(s, r), c = cell(r, KIND.backing);
      s.amount[c] = Math.min(pp, s.amount[c] + P.honeymoon * pp);
    }
  }
}
