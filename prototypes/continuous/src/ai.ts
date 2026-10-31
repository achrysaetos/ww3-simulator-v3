// The rival and the outside powers decide each hour from what they see. Taiwan fights in fog with its own plan:
// garrisons hold the ports and the capital, a small armoured reserve waits until a landing is sure, then commits and
// stays committed. The US and Japan act by their wills: escorts, basing and entry.

import type { Pt } from './geo';
import { dist } from './geo';
import { commitReserve, inBattle, odds, pullBack } from './battle';
import {
  G, MAIN_TWN, alive, aircraftOf, blockade, command, liftOf, onLand, placeName, powerNow, say, short, type State, type Unit,
} from './sim';
import { cellOf, centreOf, nearestCell, project } from './geo';

/** Hours Taiwan must watch a threat before it commits its reserve to it, and hours a commitment holds (guess). */
const COMMIT_H = 3, STICK_H = 24;
/** km from a garrison's post within which it marches on a landing (guess). */
const GARRISON_KM = 45;
/** guess: Taiwan reads a lift group's danger as 1.6 power per thousand troops it could carry, full or empty. */
const POWER_PER_K = 1.6;
/** km from its own cities and ports within which Taiwan's navy hunts; beyond, China's shore missiles rule (guess). */
const WATERS_KM = 150;

interface Threat { u: Unit; aim: Pt; power: number }

const landingPoint = (u: Unit): Pt => {
  const l = u.legs.find((x) => x.kind === 'landing');
  return l && l.kind === 'landing' ? l.beach : { x: u.x, y: u.y };
};

/** The landings Taiwan believes are coming or ashore, from what it sees: armies on its ground or afloat, and lift groups making for its coast. */
function threats(s: State): Threat[] {
  const main = MAIN_TWN(), out: Threat[] = [];
  for (const u of s.units) {
    if (!alive(u) || u.side !== 'CHN' || !u.tvisible) continue;
    if (u.arm === 'army' && (u.phase === 'afloat' || G.owner[cellOf(u)] === 2)) {
      const aim = landingPoint(u);
      if (G.mass[nearestCell(G, aim, 'land')] === main) out.push({ u, aim, power: powerNow(u) });
    } else if (u.arm === 'lift' && u.carrying < 0 && u.legs.length) {
      const leg = u.legs[u.legs.length - 1], end = leg.kind === 'go' ? leg.path[leg.path.length - 1] : null;
      if (!end) continue;
      const shore = nearestCell(G, end, 'land');
      if (G.mass[shore] === main && dist(centreOf(shore), end) < 60) out.push({ u, aim: centreOf(shore), power: liftOf(u) / 1000 * POWER_PER_K });
    }
  }
  return out.sort((a, b) => b.power - a.power);
}

const firstSeen = new WeakMap<State, Map<number, number>>();
const committedAt = new WeakMap<State, Map<number, { threat: number; t: number }>>();

function taiwan(s: State) {
  const seen = firstSeen.get(s) ?? new Map<number, number>();
  firstSeen.set(s, seen);
  const stuck = committedAt.get(s) ?? new Map<number, { threat: number; t: number }>();
  committedAt.set(s, stuck);
  const th = threats(s);
  for (const t of th) if (!seen.has(t.u.id)) seen.set(t.u.id, s.t);
  const sure = th.filter((t) => s.t - seen.get(t.u.id)! >= COMMIT_H);
  const main = MAIN_TWN();
  const army = s.units.filter((u) => alive(u) && u.side === 'TWN' && u.arm === 'army' && u.role !== 'coastal' && G.mass[nearestCell(G, u, 'land')] === main);

  for (const u of army) {
    const bt = u.battle >= 0 ? s.battles[u.battle] : null;
    if (bt?.open && u.posture !== 'withdraw' && u.frac < 0.45) {
      const o = odds(s, 'TWN', inBattle(s, bt, 'DEF').map((x) => x.id), bt);
      if (!o || o.ratio < 0.8) { pullBack(s, bt, 'TWN'); continue; }
    }
  }

  const busy = new Set<number>();
  for (const u of army) {
    const c = stuck.get(u.id);
    if (c && s.t - c.t < STICK_H && th.some((t) => t.u.id === c.threat)) busy.add(u.id);
  }
  for (const t of sure) {
    let sent = army.filter((u) => busy.has(u.id) && stuck.get(u.id)!.threat === t.u.id).reduce((a, u) => a + powerNow(u), 0);
    const pool = army.filter((u) => !busy.has(u.id) && u.posture !== 'withdraw' && (u.role === 'reserve' || dist(u.home, t.aim) < GARRISON_KM)).sort((a, b) => dist(a, t.aim) - dist(b, t.aim));
    for (const u of pool) {
      if (sent >= 1.3 * t.power) break;
      if (u.role === 'reserve' && dist(u, t.aim) > 250) continue;
      command(s, [u.id], t.aim, t.u.arm === 'army' ? t.u.id : -1);
      const was = stuck.get(u.id)?.threat;
      busy.add(u.id); stuck.set(u.id, { threat: t.u.id, t: s.t });
      sent += powerNow(u);
      if (u.role === 'reserve' && was !== t.u.id) say(s, `Taiwan's ${short(u)} moves against the landing near ${placeName(t.aim)}`);
    }
  }
  for (const u of army) {
    if (busy.has(u.id) || u.engaged || u.legs.length || dist(u, u.home) < 5 || u.posture === 'withdraw' && u.legs.length) continue;
    command(s, [u.id], u.home);
  }

  const home = s.sites.filter((k) => k.owner === 'TWN' && k.weight > 0);
  const boats = s.units.filter((u) => alive(u) && u.side === 'CHN' && u.tvisible && (u.phase === 'afloat' || u.arm === 'fleet' || u.arm === 'lift' && u.carrying < 0)
    && home.some((k) => dist(k, u) < WATERS_KM));
  for (const f of s.units) {
    if (!alive(f) || f.side !== 'TWN' || f.arm !== 'fleet') continue;
    const prey = boats.filter((b) => dist(b, f) < 250).sort((a, b) => (a.phase === 'afloat' ? 0 : 1) - (b.phase === 'afloat' ? 0 : 1) || dist(a, f) - dist(b, f))[0];
    if (prey && f.orders[0]?.unit !== prey.id) command(s, [f.id], prey, prey.id);
    else if (!prey && f.orders[0]?.unit >= 0) command(s, [f.id], f.home);
  }

  const big = th[0];
  for (const w of s.units) {
    if (!alive(w) || w.side !== 'TWN' || w.arm !== 'air') continue;
    const full = w.sorties > 0.4 * 2 * aircraftOf(w);
    const to = big && full && dist(w.home, big.aim) < w.range ? big.aim : w.home;
    if (dist(w.orders[0]?.to ?? w, to) < 30) continue;
    command(s, [w.id], to);
  }

  const bt = s.battles.find((b) => b.open && inBattle(s, b, 'DEF').length && !(b as { twnCommitted?: boolean }).twnCommitted && s.t - b.t0 > COMMIT_H);
  if (bt) { (bt as { twnCommitted?: boolean }).twnCommitted = true; commitReserve(s, bt, 'TWN'); }
}

/** The United States: escorts once an approach has been blockaded a day, fights when troops are ashore or its anger runs high, leaves when its will breaks. */
function usa(s: State) {
  if (s.usWithdrawn) return;
  const ashore = s.units.some((u) => alive(u) && u.side === 'CHN' && onLand(u) && G.owner[cellOf(u)] === 2);
  if (ashore && s.ashoreSince < 0) s.ashoreSince = s.t;
  if (!ashore) s.ashoreSince = -1;
  const w = s.wills.USA;
  const blockaded = s.lanes.some((l) => blockade(s, l));
  if (!s.war.USA && ((s.ashoreSince >= 0 && s.t - s.ashoreSince >= 12 && w >= 50) || w >= 70)) {
    s.war.USA = true;
    if (s.warAt < 0) s.warAt = s.t;
    say(s, ashore ? 'The United States enters the war: Chinese troops are ashore on Taiwan' : 'The United States enters the war', true);
  } else if (!s.usEscort && !s.war.USA && blockaded && w >= 40 && s.crisisAt >= 0 && s.t - s.crisisAt >= 24) {
    s.usEscort = true;
    say(s, 'The United States sends warships to escort tankers to Taiwan', true);
  }
  if ((s.war.USA || s.usEscort) && w < 25) {
    s.usWithdrawn = true; s.war.USA = false; s.usEscort = false;
    say(s, 'The United States pulls back: its losses outweigh its stake', true);
    for (const u of s.units) if (u.side === 'USA' && alive(u) && u.arm === 'fleet') command(s, [u.id], { x: u.x + 400, y: u.y });
    return;
  }
  const fleets = s.units.filter((u) => u.side === 'USA' && alive(u) && u.arm === 'fleet');
  const china = s.units.filter((u) => u.side === 'CHN' && alive(u) && (u.arm === 'fleet' || u.phase === 'afloat' || u.arm === 'lift' && u.carrying < 0));
  fleets.forEach((f, i) => {
    if (s.war.USA && china.length) {
      const prey = china.sort((a, b) => dist(a, f) - dist(b, f))[0];
      if (f.orders[0]?.unit !== prey.id) command(s, [f.id], prey, prey.id);
      return;
    }
    if (!s.usEscort) return;
    const lanes = s.lanes.filter((l) => blockade(s, l));
    const lane = lanes[i % Math.max(1, lanes.length)] ?? s.lanes[i % s.lanes.length];
    const to = { x: lane.x + 30, y: lane.y };
    if (dist(f.orders[0]?.to ?? f, to) > 20) command(s, [f.id], to);
  });
  if (s.war.USA) {
    const landed = s.units.find((u) => u.side === 'CHN' && alive(u) && onLand(u) && G.owner[cellOf(u)] === 2);
    const over = landed ? { x: landed.x, y: landed.y } : project(121.0, 23.8);
    for (const w of s.units) if (w.side === 'USA' && alive(w) && w.arm === 'air' && w.sorties > 0.4 * 2 * aircraftOf(w) && dist(w.orders[0]?.to ?? w, over) > 40) command(s, [w.id], over);
  }
}

/** Japan: lets the US fly from Kadena above a will of 45, joins the war above 65, and stops basing below 35. */
function japan(s: State) {
  const w = s.wills.JPN;
  if (!s.japanBasing && w >= 45 && (s.war.USA || s.usEscort)) { s.japanBasing = true; say(s, 'Japan lets US aircraft fly from Kadena', true); }
  else if (s.japanBasing && w < 35) { s.japanBasing = false; say(s, 'Japan closes Kadena to US combat flights', true); }
  if (!s.war.JPN && w >= 65) {
    s.war.JPN = true;
    say(s, 'Japan enters the war', true);
  }
  if (s.war.JPN) {
    const over = project(122.4, 24.6);
    for (const u of s.units) if (u.side === 'JPN' && alive(u) && u.arm === 'air' && u.sorties > 0.4 * 2 * aircraftOf(u) && dist(u.orders[0]?.to ?? u, over) > 40) command(s, [u.id], over);
  }
}

export function aiTurn(s: State) {
  if (s.war.TWN) taiwan(s);
  usa(s);
  japan(s);
}

