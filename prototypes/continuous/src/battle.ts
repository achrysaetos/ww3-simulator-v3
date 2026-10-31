// Battles: the land fights the clock groups by place, so each has a name, a two-call card while it lasts, and one line
// afterwards that ranks why it broke. The same factors give the odds a drag shows before an order lands.

import type { Pt } from './geo';
import { dist } from './geo';
import { G, airMod, alive, beachSupply, command, defence, onLand, placeName, powerNow, say, wake, type Side, type State, type Unit } from './sim';
import { cellOf } from './geo';

export type Camp = 'CHN' | 'DEF';
export const campOf = (side: Side): Camp => (side === 'CHN' ? 'CHN' : 'DEF');

/** Time-weighted sums of what each camp brought to the fight; divided by `power` they give averages. */
interface Acc { power: number; supply: number; air: number; ready: number; def: number; defW: number }
const acc = (): Acc => ({ power: 0, supply: 0, air: 0, ready: 0, def: 0, defW: 0 });

export interface Factor { name: 'force' | 'air' | 'supply' | 'ground' | 'readiness'; mult: number; text: string }

export interface Battle {
  id: number; name: string; x: number; y: number; t0: number; tLast: number; open: boolean;
  start: Map<number, number>;
  camp: Record<Camp, Acc>;
  /** `explained`: the factors the line names, taken together, account for the gap between the camps. */
  result: { loser: Camp; text: string; why: Factor[]; explained: boolean } | null;
}

/** km within which a new land fight joins an open battle rather than starting its own (guess). */
const JOIN_KM = 45;

/** Record one step of a land unit firing on enemy armies: find or open the battle, and add what each camp brought. */
export function joinBattle(s: State, a: Unit, b: Unit, air: number, ready: number) {
  let bt = a.battle >= 0 && s.battles[a.battle].open ? s.battles[a.battle] : b.battle >= 0 && s.battles[b.battle].open ? s.battles[b.battle] : null;
  if (!bt) bt = s.battles.find((x) => x.open && dist(x, a) < JOIN_KM) ?? null;
  if (!bt) {
    const p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    bt = { id: s.battles.length, name: `near ${placeName(p)}`, x: p.x, y: p.y, t0: s.t, tLast: s.t, open: true, start: new Map(), camp: { CHN: acc(), DEF: acc() }, result: null };
    s.battles.push(bt);
    say(s, `Battle ${bt.name}`, true);
    wake(s, 'battle', `Battle ${bt.name}`);
  }
  for (const u of [a, b]) {
    if (!bt.start.has(u.id)) bt.start.set(u.id, u.frac);
    u.battle = bt.id;
  }
  bt.tLast = s.t;
  const p = powerNow(a), c = bt.camp[campOf(a.side)], dc = bt.camp[campOf(b.side)];
  c.power += p; c.supply += p * a.supply; c.air += p * air; c.ready += p * ready;
  dc.def += powerNow(b) * defence(s, b); dc.defW += powerNow(b);
}

const avg = (c: Acc) => ({
  power: c.power, supply: c.power ? c.supply / c.power : 1, air: c.power ? c.air / c.power : 1,
  ready: c.power ? c.ready / c.power : 1, def: c.defW ? c.def / c.defW : 1,
});

/** The factors that made `loser` weaker than `winner`, worst first, each as the multiplier it cost. */
export function rankWhy(loser: Camp, l: ReturnType<typeof avg>, w: ReturnType<typeof avg>): Factor[] {
  const name = (c: Camp) => (c === 'CHN' ? 'China' : 'Taiwan');
  const other = loser === 'CHN' ? 'DEF' : 'CHN';
  const f: Factor[] = [
    { name: 'force', mult: Math.max(0.05, l.power / Math.max(1e-6, w.power)), text: l.power < 0.05 * w.power ? 'overwhelmed before it could fight' : `outnumbered 1 to ${(w.power / Math.max(1e-6, l.power)).toFixed(1)}` },
    { name: 'air', mult: l.air / w.air, text: `${name(other)} held the air over it` },
    { name: 'supply', mult: l.supply / w.supply, text: `supply down to ${Math.round(l.supply * 100)}%` },
    { name: 'ground', mult: l.def / w.def, text: loser === 'CHN' ? 'fought coming ashore or in the open against troops dug in' : 'caught in the open' },
    { name: 'readiness', mult: l.ready / w.ready, text: loser === 'DEF' ? 'caught before it was ready' : 'Taiwan was ready and waiting' },
  ];
  return f.filter((x) => x.mult < 0.92).sort((a, b) => a.mult - b.mult);
}

/** Close battles nobody has fought in for two hours, judge who broke, and write the why line. */
export function closeBattles(s: State) {
  for (const bt of s.battles) {
    if (!bt.open || s.t - bt.tLast < 2) continue;
    bt.open = false;
    const lossOf = (c: Camp) => {
      let start = 0, lost = 0, broke = 0, n = 0;
      for (const [id, f0] of bt.start) {
        const u = s.units[id];
        if (campOf(u.side) !== c) continue;
        n++;
        start += f0 * u.power0;
        lost += (f0 - (u.dead ? 0 : u.frac)) * u.power0;
        if (u.dead || u.posture === 'withdraw') broke++;
      }
      return start ? lost / start + 0.5 * broke / n : 0;
    };
    const loser: Camp = lossOf('CHN') >= lossOf('DEF') ? 'CHN' : 'DEF';
    const l = avg(bt.camp[loser]), w = avg(bt.camp[loser === 'CHN' ? 'DEF' : 'CHN']);
    const why = rankWhy(loser, l, w);
    const eff = (x: typeof l, y: typeof l) => (x.power * x.supply * x.air * x.ready * x.def) / Math.max(1e-6, y.power * y.supply * y.air * y.ready * y.def);
    const ratio = eff(l, w);
    const decisive = why.length > 0 && ratio / why.slice(0, 3).reduce((a, x) => a * x.mult, 1) >= 0.9;
    const who = loser === 'CHN' ? 'China' : 'Taiwan';
    const text = `Battle ${bt.name}: ${who} broke.${why.length ? ` Why: ${why.slice(0, 3).map((x) => x.text).join('; ')}.` : ' Evenly matched; it broke on losses.'}`;
    bt.result = { loser, text, why, explained: decisive };
    say(s, text, true);
  }
}

export const battles = (s: State) => s.battles;

/** The open battle China's forces are in that matters most now, for the card with the two calls. */
export function currentBattle(s: State): Battle | null {
  const open = s.battles.filter((b) => b.open && [...b.start.keys()].some((id) => s.units[id].side === 'CHN' && alive(s.units[id])));
  return open.sort((a, b) => b.t0 - a.t0)[0] ?? null;
}

/** The units of one camp still fighting in a battle. */
export const inBattle = (s: State, bt: Battle, c: Camp) => [...bt.start.keys()].map((id) => s.units[id]).filter((u) => alive(u) && campOf(u.side) === c && u.battle === bt.id);

/** Cal's first call: throw every idle army of the camp within 120 km into the battle and send every wing with sorties to cover it. */
export function commitReserve(s: State, bt: Battle, side: Side): number {
  const c = campOf(side), ids: number[] = [];
  for (const u of s.units) {
    if (!alive(u) || campOf(u.side) !== c || u.side !== side) continue;
    if (u.arm === 'army' && onLand(u) && u.battle !== bt.id && !u.engaged && u.phase === 'idle' && dist(u, bt) < 120 && G.mass[cellOf(u)] === G.mass[cellOf(bt)]) ids.push(u.id);
    if (u.arm === 'air' && u.sorties > 0.3 * 2 * u.aircraft0 * u.frac && dist(u.home, bt) < u.range) ids.push(u.id);
  }
  if (ids.length) command(s, ids, { x: bt.x, y: bt.y });
  say(s, ids.length ? `${side === 'CHN' ? 'China' : 'Taiwan'} commits its reserve ${bt.name}: ${ids.length} formations` : `No reserve within reach ${bt.name}`, side === 'CHN');
  return ids.length;
}

/** Cal's second call: the camp's units in the battle break off toward their beach, port or home, fighting less and harder to hurt. */
export function pullBack(s: State, bt: Battle, side: Side): number {
  const us = inBattle(s, bt, campOf(side)).filter((u) => u.side === side);
  for (const u of us) {
    const to = side === 'CHN' ? fallback(s, u) : u.home;
    command(s, [u.id], to);
    u.posture = 'withdraw';
  }
  if (us.length) say(s, `${side === 'CHN' ? 'China' : 'Taiwan'} pulls back ${bt.name}`, side === 'CHN');
  return us.length;
}

/** Where a Chinese army on Taiwan falls back to: the nearest held port or beach. */
function fallback(s: State, u: Unit): Pt {
  const pts: Pt[] = [...s.sites.filter((k) => k.holder === 'CHN' && k.owner !== 'CHN' && k.kinds.includes('port')), ...s.beaches];
  return pts.sort((a, b) => dist(a, u) - dist(b, u))[0] ?? u.home;
}

/**
 * The odds of sending armies `ids` at point p, as `viewer` sees it: its own strength against the enemy armies it knows
 * within 40 km, each scaled by air over the point, supply there, the ground and the defender's readiness. US and Japanese
 * wings and Taiwan's SAM batteries are counted as they truly are (a simplification).
 */
export function odds(s: State, viewer: 'CHN' | 'TWN', ids: number[], p: Pt): { ratio: number; why: Factor[]; enemy: number } | null {
  const mine = ids.map((id) => s.units[id]).filter((u) => alive(u) && u.arm === 'army');
  if (!mine.length) return null;
  const own = mine.reduce((a, u) => a + powerNow(u), 0);
  let enemy = 0;
  for (const u of s.units) {
    if (!alive(u) || u.arm !== 'army' || (viewer === 'CHN' ? u.side === 'CHN' : u.side !== 'CHN')) continue;
    const at = viewer === 'CHN' ? (u.visible ? u : u.seen) : (u.tvisible ? u : u.tseen);
    if (at && dist(at, p) < 40) enemy += powerNow(u);
  }
  if (!enemy) return { ratio: Infinity, why: [], enemy: 0 };
  const twnGround = G.owner[cellOf(p)] === 2;
  const supply = viewer === 'CHN' && twnGround ? Math.max(0.8, ...s.sites.filter((k) => k.holder === 'CHN' && k.owner === 'TWN' && k.kinds.includes('port') && dist(k, p) < 150).map((k) => 0.4 + 0.6 * k.health), ...s.beaches.filter((b) => dist(b, p) < 50).map((b) => beachSupply(s, b))) : 1;
  const me = { power: own, supply, air: airMod(s, viewer, p), ready: viewer === 'TWN' ? s.ready : 1, def: viewer === 'CHN' && twnGround ? 0.85 : 1.2 };
  const probe = { side: viewer === 'CHN' ? 'TWN' : 'CHN', arm: 'army', phase: 'idle', posture: 'hold', x: p.x, y: p.y } as Unit;
  const them = { power: enemy, supply: 1, air: airMod(s, viewer === 'CHN' ? 'TWN' : 'CHN', p), ready: viewer === 'CHN' ? s.ready : 1, def: defence(s, probe) };
  const ratio = (me.power * me.supply * me.air * me.ready * me.def) / (them.power * them.supply * them.air * them.ready * them.def);
  return { ratio, why: rankWhy(viewer === 'CHN' ? 'CHN' : 'DEF', me, them), enemy };
}

