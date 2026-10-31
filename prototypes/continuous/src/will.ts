// The will of each people to go on: a target built from labelled causes, which the will eases toward over about a day.
// Taiwan and China decide the war's end; the US and Japan decide escorts, basing and entry from theirs. Near a threshold
// the losing side offers a way out, and the player may take it.

import { TUNE, YIELD_AT, alive, fmt, onLand, powerLeft, say, wake, G, type Side, type State } from './sim';
import { cellOf } from './geo';

export type Wills = Record<Side, number>;
export interface Part { what: string; v: number }
export interface Offer { from: 'TWN' | 'USA'; text: string; ending: string; t: number }

/** Each people's will before any crisis, on a 0 to 100 scale (guess). */
export const WILL0: Wills = { CHN: 50, TWN: 60, USA: 55, JPN: 40 };
/** guess: will moves a twenty-fourth of the way to its target each hour, so a cause takes a few days to show in full. */
const EASE = 24;
const GAS_FELT = 9;

const days = (s: State, since: number) => (since < 0 ? 0 : (s.t - since) / 24);
const ashore = (s: State) => s.units.some((u) => alive(u) && u.side === 'CHN' && onLand(u) && G.owner[cellOf(u)] === 2);

/** The labelled causes of each people's will; all coefficients are guesses. */
export function parts(s: State, side: Side): Part[] {
  const p: Part[] = [];
  const push = (what: string, v: number) => { if (Math.abs(v) >= 0.05) p.push({ what, v }); };
  const held = s.sites.filter((k) => k.owner === 'TWN' && k.holder === 'CHN' && k.weight > 0);
  const hw = held.reduce((a, k) => a + k.weight, 0);
  const atWar = s.war.TWN;
  if (side === 'TWN') {
    if (hw) push(`${held.length} key ${held.length === 1 ? 'point' : 'points'} lost`, -hw);
    /** guess: the grid only notices once stocks fall below 9 days. */
    const shortGas = Math.max(0, (GAS_FELT - s.lng) / GAS_FELT);
    if (shortGas > 0.01) push(s.lng <= 0 ? 'gas run out, blackouts' : `gas for ${s.lng.toFixed(1)} days`, -(20 * shortGas + (s.lng <= 0 ? 10 : 0)));
    const dark = 1 - powerLeft(s);
    if (dark > 0.02) push('power plants knocked out', -15 * dark);
    if (s.casualties.TWN > 100) push(`${fmt(s.casualties.TWN)} of its own lost`, -Math.min(25, s.casualties.TWN / 400));
    if (atWar) push('rallying under attack', 10 * Math.exp(-(s.t - s.warAt) / 120));
    if (s.strikes.cities) push('anger at missiles on cities', Math.min(12, 4 * s.strikes.cities));
    if (s.war.USA) push('the United States fights', 10);
    else if (s.usEscort) push('US warships escort', 5);
    else if (s.crisisAt >= 0 && !s.usWithdrawn) push('US carriers on the way', 3);
    if (s.war.JPN) push('Japan fights', 4);
    const relief = s.war.USA || s.usEscort;
    if (s.crisisAt >= 0 && !relief) push('no relief in sight', -Math.min(15, 0.35 * days(s, s.crisisAt)));
    if (s.casualties.CHN > 100) push(`${fmt(s.casualties.CHN)} Chinese lost`, Math.min(10, s.casualties.CHN / 4000));
  } else if (side === 'CHN') {
    if (s.casualties.CHN > 100) push(`${fmt(s.casualties.CHN)} of its own lost`, -Math.min(30, s.casualties.CHN / 4000));
    if (s.liftLost > 200) push(`${fmt(s.liftLost)} troops of sealift sunk`, -Math.min(8, s.liftLost / 2500));
    if (atWar) push('war drags on with no gain', -Math.min(20, 0.4 * days(s, Math.max(s.warAt, s.lastGain))));
    else if (s.crisisAt >= 0) push('a long standoff', -Math.min(10, 0.15 * days(s, s.crisisAt)));
    if (s.war.USA) push('the United States fights', -8);
    if (s.war.JPN) push('Japan fights', -5);
    if (hw) push(`${held.length} key ${held.length === 1 ? 'point' : 'points'} taken`, 0.4 * hw);
    if (s.lng <= 0) push('the squeeze works: Taiwan in blackout', 4);
    if (atWar) push('rallying at the outset', 8 * Math.exp(-days(s, s.warAt) / 10));
    if (s.strikes.cities) push('the world condemns strikes on cities', -Math.min(8, 2 * s.strikes.cities));
  } else if (side === 'USA') {
    if (s.strikes.usShips) push('American ships fired on', 20);
    if (s.strikes.kadena) push('Kadena struck', 15);
    if (s.demand === 'surrender') push("China demands Taiwan's surrender", 5);
    if (ashore(s)) push('Chinese troops on Taiwan', 5);
    if (s.war.JPN) push('Japan fights', 5);
    if (s.casualties.USA > 50) push(`${fmt(s.casualties.USA)} Americans lost`, -Math.min(40, s.casualties.USA / 250));
    if (s.war.USA) push('a long war far from home', -Math.min(15, 0.25 * days(s, s.warAt)));
  } else {
    if (s.strikes.kadena) push('Kadena struck', 35);
    if (s.war.USA) push('its ally fights', 12);
    push('Chinese missiles in range', -Math.min(6, s.missiles / 170));
    if (s.casualties.JPN > 50) push(`${fmt(s.casualties.JPN)} Japanese lost`, -Math.min(30, s.casualties.JPN / 200));
  }
  return p;
}

export const target = (s: State, side: Side) => WILL0[side] + TUNE.will * parts(s, side).reduce((a, x) => a + x.v, 0);

/** Ease every will toward its target, wake the player at thresholds, make offers near the end, and end the war. */
export function will(s: State) {
  const before = { ...s.wills };
  for (const side of ['CHN', 'TWN', 'USA', 'JPN'] as const) s.wills[side] += (target(s, side) - s.wills[side]) / EASE;
  const tw = s.wills.TWN, cn = s.wills.CHN;
  const yieldAt = s.demand ? YIELD_AT[s.demand] : -1;
  if (s.demand && before.TWN > yieldAt + 10 && tw <= yieldAt + 10) wake(s, 'will', "Taiwan's will nears breaking");
  if ((s.war.TWN || s.crisisAt >= 0) && before.CHN > 15 && cn <= 15) wake(s, 'will', "China's will runs low");
  if (s.demand && tw <= yieldAt) {
    s.over = { winner: 'CHN', text: s.demand === 'talks' ? 'Taiwan accepts unification talks' : 'Taiwan surrenders' };
    say(s, s.over.text, true);
    return;
  }
  if (cn <= 0 && (s.war.TWN || s.crisisAt >= 0)) {
    s.over = { winner: 'TWN', text: 'China stands down: its people will bear no more' };
    say(s, s.over.text, true);
    return;
  }
  if (s.offer || s.t - s.offerAt < 120) return;
  if (s.demand && tw <= yieldAt + 7) {
    s.offer = { from: 'TWN', t: s.t, text: 'Taipei offers a ceasefire and talks on trade and travel, but not unification', ending: 'Ceasefire: Taipei talks trade and travel, not unification' };
  } else if ((s.war.TWN || s.crisisAt >= 0) && cn <= 7) {
    const held = s.sites.filter((k) => k.owner === 'TWN' && k.holder === 'CHN' && k.weight > 0).length;
    s.offer = { from: 'USA', t: s.t, text: `Washington offers a ceasefire on current lines${held ? `, China keeping ${held} key points` : ''}`, ending: 'Ceasefire on current lines' };
  } else return;
  s.offerAt = s.t;
  say(s, s.offer.text, true);
  wake(s, 'decision', s.offer.text);
}

export function acceptOffer(s: State) {
  if (!s.offer) return;
  s.over = { winner: 'none', text: s.offer.ending };
  say(s, s.over.text, true);
  s.offer = null;
}

export function declineOffer(s: State) {
  if (!s.offer) return;
  say(s, `China refuses: ${s.offer.from === 'TWN' ? "Taipei's" : "Washington's"} offer lapses`);
  s.offer = null;
}
