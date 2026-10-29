import { type Params } from '../rules';
import { BUILD, COHORTS, EQUIP, FORCE, FORCE_KINDS, FORM, KIND, MAX_FORMATIONS, PRESSED, PRESSED_KINDS, buildCell, cell, depthKm, formCell, peopleIn, seatHolder, siteCell, type Geography, type SiteBuildKind, type State } from '../world';
import { KIT } from '../kit';
import { beatenOffText, hopCapacity, legCapacity, loadOf, moveDay, screenFor, seaLegOf, stallText, stopOf, type Intent, type Walker } from '../orders';
import { DEAD, NAMING, TALLY, byPlace, TALLY_KINDS, aircraftLossTerms, detach, aircraftCarried, forceTotal, forcesAt, formationName, formsAt, holds, isSalvo, salvoRounds, kitAt, kitOf, lossTerms, peopleOf, splitOff, surrenderTerms, whiteHulls, type Formations, type Relocations, type Tally } from '../formations';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport, Word } from '../report';
import { condition, isBuilt, kmToPoint, nationShares, progress, regionShare, siteSize, sizeIn } from '../sites';
import { postureOf } from '../postures';
import { atWar, coastsOf, intrudes, linkBetween, skyNeighbours, skyReaches, depthOf, distanceKm, enemyForcesAt, enemyStrength, fightingWeight, fire, fleetsAt, friendly, inNationAtWar, sameSide, strengthOf } from './shared';
import { carryBeliefs } from '../beliefs';
import { lookAt, strikesAt } from '../knowledge';
import { STREAM, noise } from '../noise';

/**
 * The parts of formations that orders given since yesterday send split off, as reactions. The first
 * order to claim part of a formation takes the formation itself, under a detachment's name, and sets
 * out today with its part; the people staying behind keep the name. Each further claim on it becomes a
 * detachment that forms up today and sets out tomorrow. Returns the orders forming up, and the part of
 * its formation each first claim carries today.
 */
function formUp(g: Geography, s: State, intents: Intent[], rx: Reactions): { forming: Set<Intent>; part: Map<number, number> } {
  const forming = new Set<Intent>(), part = new Map<number, number>(), claims = new Map<number, { it: Intent; people: number }[]>(), f = s.forms;
  for (const it of intents) {
    if (it.status !== 'moving' || !it.split.length) continue;
    for (const r of it.split) {
      if (!f.alive[r.slot] || f.gen[r.slot] !== r.gen || f.region[r.slot] !== it.path[0]) continue;
      const list = claims.get(r.slot) ?? [];
      list.push({ it, people: r.people ?? peopleOf(g, s, r.slot) });
      claims.set(r.slot, list);
    }
    it.split = [];
  }
  for (const [i, list] of [...claims].sort((a, b) => a[0] - b[0])) {
    const p = peopleOf(g, s, i), asked = list.reduce((a, c) => a + c.people, 0), stay = p - asked, scale = asked > p ? p / asked : 1;
    const first = p > 0 ? (list[0].people * scale) / p : 0;
    const rest = [...(stay > 1e-9 * p ? [stay] : []), ...list.slice(1).map((c) => c.people * scale)];
    const parts = rest.length ? splitOff(g, s, i, rest, packLimit(LIMIT.order, list[0].it.id), rx) : [];
    if (stay > 1e-9 * p) {
      const kept = parts.shift()!;
      [f.naming[i], f.naming[kept]] = [f.naming[kept], f.naming[i]];
      [f.forming[i], f.forming[kept]] = [f.forming[kept], f.forming[i]];
    }
    f.hop[i] = 0;
    f.km[i] = 0;
    list[0].it.forms.push(i);
    part.set(i, first);
    list.slice(1).forEach((c, k) => { c.it.forms.push(parts[k]); forming.add(c.it); });
  }
  return { forming, part };
}

/** Its waves rejoin each other on the way: a detachment shares the formation's name. */
const kinOf = (f: Formations, i: number) => (byPlace(f, i) ? -1 - f.nameOf[i] : f.nameOf[i]);

/**
 * Each move order's formations go along its path in waves (orders.ts moveDay, the rules the plan runs
 * too). Links, beaches and lift are shared by every order in the order they were given, and a wave
 * that splits off is a detachment, split by a reaction. Troops at sea are aboard one of the order's
 * fleets and stand where it stands; with no fleet of the order left they are lost with their ships.
 */
export function moveLaws(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], rx: Reactions, supplied: Float64Array, moves: Relocations) {
  const O = g.owners.length, f = s.forms;
  const { forming, part } = formUp(g, s, intents, rx);
  const left = new Map<number, number>(), off: Departure[] = [];
  for (const it of intents) {
    if (it.status !== 'moving' || forming.has(it)) continue;
    const path = it.path, to = path[path.length - 1];
    // A formation beaten off its route (or given away), or back aboard from the far shore, has left the order.
    const leg = it.beach >= 0 ? seaLegOf(g, P, path) : null;
    const at = (i: number) => (f.aboard[i] >= 0 ? (leg && f.hop[i] >= leg.land ? -1 : f.region[f.aboard[i]]) : path[Math.min(f.hop[i], path.length - 1)]);
    it.forms = it.forms.filter((i) => f.alive[i] && f.owner[i] === it.owner && f.region[i] === at(i)).sort((a, b) => a - b);
    const load = loadOf(g, s, it.forms.map((i) => (part.has(i) ? { slot: i, gen: f.gen[i], people: part.get(i)! * peopleOf(g, s, i) } : i)));
    for (let k = 0; k < FORCE_KINDS; k++) it.carry[k] = load.carry[k];
    for (let e = 0; e < it.kit.length; e++) it.kit[e] = load.kit[e];
    if (!it.forms.length || load.carry.every((x) => x <= 0)) {
      it.status = 'impossible';
      it.reason = lostReason(g, it, supplied[path[0] * O + it.owner]);
      continue;
    }
    if (it.verb === 'give' && s.holder[to] !== it.recipient) {
      it.status = 'impossible';
      it.reason = 'the place changed hands before the gift arrived';
      continue;
    }
    // A move whose way runs onto ground the enemy has taken since is over: nobody marches on into it
    // unordered, the last of its column no more than the first.
    const cut = it.verb === 'move' ? path.slice(Math.min(...it.forms.map((i) => f.hop[i])) + 1).find((r) => s.holder[r] >= 0 && atWar(s, O, it.owner, s.holder[r])) : undefined;
    if (cut !== undefined) {
      it.status = 'impossible';
      it.reason = cut === to ? `${g.regions[to].name} fell before they got there` : `the way to ${g.regions[to].name} was cut at ${g.regions[cut].name}`;
      continue;
    }
    if (leg && it.carry[FORCE.troops] <= 0) {
      it.status = 'impossible';
      it.reason = lostReason(g, it, supplied[path[0] * O + it.owner]);
      continue;
    }
    const walkers = it.forms.map((i): Walker => ({ arm: f.arm[i], kin: kinOf(f, i), people: peopleOf(g, s, i) * (part.get(i) ?? 1), hop: f.hop[i], km: f.km[i], aboard: f.aboard[i] >= 0 }));
    const slots = [...it.forms];
    let berths = 0;
    for (const i of it.forms) if (f.arm[i] === FORCE.ships) berths += holds(g, s, i, FORM.lift) * (part.get(i) ?? 1);
    const stranded = leg && berths <= 0 ? walkers.reduce((a, m) => a + (m.arm === FORCE.troops && m.hop <= leg.port && !m.aboard ? m.people : 0), 0) : 0;
    if (leg && stranded > 0) {
      it.status = 'impossible';
      it.reason = `its ships were lost, and ${Math.round(stranded)} troops could not sail from ${g.regions[path[leg.port]].name}`;
      continue;
    }
    const barred = (r: number) => enemyStrength(g, s, t, P, r, it.owner) > 0 || (s.holder[r] >= 0 && atWar(s, O, it.owner, s.holder[r]));
    // Forces fight where they stand, but can always leave the field the way a beaten side would: onto
    // friendly ground free of enemies, or out to sea where their own fleet stands unopposed.
    const next = path[1], out = s.holder[next] >= 0 ? friendly(s, O, it.owner, s.holder[next]) : g.regions[next].kind === 'sea' && forcesAt(t, O, next, it.owner, TALLY.sailors) > 0;
    const leaving = out && enemyHeld(g, s, t, next, it.owner) === 0;
    const pinned = (r: number) => {
      if (leaving && r === path[0]) return false;
      const enemy = enemyStrength(g, s, t, P, r, it.owner);
      if (enemy <= 0) return false;
      const c = (r * O + it.owner) * TALLY_KINDS;
      const own = fightingWeight(g, P, r, t.amount[c], t.amount[c + TALLY.sailors], t.amount[c + TALLY.aircraft]) * g.quality[it.owner] * t.readiness[r * O + it.owner];
      return enemy >= P.pinShare * own;
    };
    // A wave the season's seas cut short names the weather as its cause.
    const limit = packLimit(LIMIT.order, it.id), weather = leg && legCapacity(g, s, P, path, leg, berths, s.day).share < 0.9 ? packLimit(LIMIT.weather, it.id) : limit;
    const before = it.stall, stall = moveDay(g, s, P, path, leg, it.id, berths, walkers, {
      day: s.day, left, barred, pinned, enemyAt: (r) => enemyStrength(g, s, t, P, r, it.owner) > 0,
      assault: (r) => it.verb === 'take' && enemyStrength(g, s, t, P, r, it.owner) > 0,
      split: (m, people, into) => {
        const i = slots[walkers.indexOf(m)], held = part.get(i) ?? 1, p = peopleOf(g, s, i);
        const j = detach(g, s, i, p > 0 ? people / p : 0, leg && m.hop === leg.port ? weather : limit, rx, held, into ? slots[walkers.indexOf(into)] : -1);
        if (into) return into;
        slots.push(j);
        it.forms.push(j);
        const x: Walker = { arm: m.arm, kin: m.kin, people: 0, hop: m.hop, km: m.km, aboard: m.aboard };
        walkers.push(x);
        return x;
      },
    });
    it.stall = stall;
    // The fleet the troops at sea are aboard: the first of the order's fleets, where it stands tonight.
    const fleet = walkers.findIndex((m) => m.arm === FORCE.ships && m.people > 0);
    const fleetAt = fleet >= 0 ? path[walkers[fleet].hop] : -1;
    let lead = -1, done = true;
    walkers.forEach((m, k) => {
      const i = slots[k];
      if (m.aboard && fleet < 0) {
        rx.begin(LAW.move, f.region[i], 1, limit);
        lossTerms(g, s, [i], 1, true, rx);
        return;
      }
      const there = m.aboard ? fleetAt : path[m.hop], last = m.hop === path.length - 1 && !m.aboard;
      if (there !== f.region[i] && m.arm === FORCE.troops && m.people > 0) off.push({ slot: i, from: f.region[i], owner: it.owner, people: m.people, held: part.get(i) ?? 1, order: it.id });
      f.hop[i] = m.hop;
      f.km[i] = m.km;
      f.aboard[i] = m.aboard ? slots[fleet] : -1;
      if (there !== f.region[i] || (last && it.verb === 'give')) moves.push(i, there, last && it.verb === 'give' ? it.recipient : it.owner);
      if (m.people > 0 && m.hop < stopOf(m, path, leg)) done = false;
      if (m.aboard) done = false;
      const counts = it.carry[FORCE.troops] <= 0 || m.arm === FORCE.troops;
      if (counts && (lead < 0 || m.hop > walkers[lead].hop)) lead = k;
    });
    if (lead >= 0) { it.at = walkers[lead].hop; it.progressKm = walkers[lead].km; }
    if (!done) {
      // Nobody waits for the tail: a wave that has got where it was sent is free for its next order. A
      // take keeps its waves until the place falls, a landing its fleets until the last wave is ashore, and a rest the formations it sends to rest.
      if (it.verb !== 'take' && !it.rest) it.forms = slots.filter((i, k) => !(walkers[k].hop >= stopOf(walkers[k], path, leg) && !walkers[k].aboard && !(leg && f.arm[i] === FORCE.ships)));
      continue;
    }
    // A take is done once the place is held by its side, and over if nobody there is its enemy any more.
    const h = s.holder[to];
    if (it.verb !== 'take' || (h >= 0 && friendly(s, O, it.owner, h))) {
      it.status = 'arrived';
      // Ships that brought troops home put into the port.
      if (leg && it.verb === 'move' && h === it.owner) slots.forEach((i, k) => { if (f.arm[i] === FORCE.ships && walkers[k].people > 0) moves.push(i, to, it.owner); });
      const late = s.day + 1 - it.eta.last;
      const why = stall ?? before;
      if (late > 1 && why) it.reason = `${late} days late: ${stallText(g, why)}`;
    } else if (h < 0 || !atWar(s, O, it.owner, h)) {
      it.status = 'impossible';
      it.reason = 'its holder is no longer an enemy';
    }
  }
  leaveScreens(g, s, t, P, off, rx);
}

/** Troops of a move setting out today from where they stood: the formation, and the people of it that go. */
interface Departure { readonly slot: number; readonly from: number; readonly owner: number; readonly people: number; readonly held: number; readonly order: number }

/**
 * Where today's moves take a side below a screen's strength on held ground next to the enemy
 * (orders.ts screenFor), the largest formation setting out leaves a screen behind, split off by a
 * reaction under its order and standing on hold. A screen setting out leaves none of its own.
 */
function leaveScreens(g: Geography, s: State, t: Tally, P: Params, off: readonly Departure[], rx: Reactions) {
  const O = g.owners.length, f = s.forms, done = new Set<number>();
  for (const d of off) {
    const key = d.from * O + d.owner;
    if (done.has(key)) continue;
    done.add(key);
    let staying = 0, leaving = 0, src: Departure | null = null;
    for (let b = 0; b < O; b++) if (friendly(s, O, d.owner, b)) staying += forcesAt(t, O, d.from, b, TALLY.troops);
    for (const e of off) {
      if (e.from !== d.from || !friendly(s, O, d.owner, e.owner)) continue;
      staying -= e.people;
      if (e.owner !== d.owner) continue;
      leaving += e.people;
      if (f.naming[e.slot] !== NAMING.screen && peopleOf(g, s, e.slot) >= DEAD && (!src || e.people > src.people)) src = e;
    }
    const people = src ? Math.min(src.people, screenFor(g, s, P, d.owner, d.from, staying, leaving)) : 0;
    if (!src || people < DEAD) continue;
    const j = detach(g, s, src.slot, people / peopleOf(g, s, src.slot), packLimit(LIMIT.order, src.order), rx, src.held);
    if (!byPlace(f, j)) f.naming[j] = NAMING.screen;
    f.posture[j] = 0;
  }
}

/** Why a group's forces are gone, from where it stood and what cut it down on the way. */
function lostReason(g: Geography, it: Intent, supplied: number): string {
  const what = it.at === 0 ? 'its forces were lost before they set off'
    : g.regions[it.path[it.at]].kind === 'sea' ? 'its forces were sunk or lost at sea' : 'its forces were beaten back or lost';
  return supplied < 0.5 ? `${what}; it was short of food and fuel` : what;
}

/**
 * Where forces of owners at war stand in the same region, each side loses a share of the other
 * side's strength per day, spread over its forces in proportion. Defenders of their own land fight
 * at a bonus. Sides are grouped by alliance with the region's holder.
 */
export function battleLaws(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], report: DayReport, rx: Reactions, moves: Relocations) {
  const O = g.owners.length;
  const str = new Float64Array(O);
  let seasoned: Float64Array | undefined;
  // A battle needs two owners at war standing in one region. Strength is never above zero without
  // forces, so regions where no warring pair stands are passed over before strengths are weighed.
  const warring: number[] = [];
  for (let o = 0; o < O; o++) if (inNationAtWar(s, O, o)) warring.push(o);
  if (warring.length < 2) return;
  const standing: number[] = [];
  for (let r = 0; r < g.regions.length; r++) {
    standing.length = 0;
    for (const o of warring) {
      const c = (r * O + o) * TALLY_KINDS;
      if (fightingWeight(g, P, r, t.amount[c], t.amount[c + TALLY.sailors], t.amount[c + TALLY.aircraft]) >= DEAD) standing.push(o);
    }
    let pair = false;
    for (let i = 0; i < standing.length && !pair; i++) for (let j = i + 1; j < standing.length; j++) if (atWar(s, O, standing[i], standing[j])) { pair = true; break; }
    if (!pair) continue;
    // The last few of a formation folding into another (regroupLaws) are no side of their own.
    let present = 0;
    for (let o = 0; o < O; o++) {
      const c = (r * O + o) * TALLY_KINDS;
      str[o] = fightingWeight(g, P, r, t.amount[c], t.amount[c + TALLY.sailors], t.amount[c + TALLY.aircraft]) >= DEAD ? strengthOf(g, s, t, P, r, o, false, report.skyAir) : 0;
      if (str[o] > 0) present++;
    }
    if (present < 2) continue;
    let fighting = false;
    for (let a = 0; a < O && !fighting; a++) for (let b = a + 1; b < O; b++) if (str[a] > 0 && str[b] > 0 && atWar(s, O, a, b)) { fighting = true; break; }
    if (!fighting) continue;
    // Defenders of their own ground fight at an advantage, more so in a dense city or in mountains.
    const holder = s.holder[r];
    if (holder >= 0) for (let o = 0; o < O; o++) if (str[o] > 0 && friendly(s, O, o, holder)) str[o] = strengthOf(g, s, t, P, r, o, true, report.skyAir);
    // Formations that have fought before fight better.
    seasoned ??= seasonedAt(g, s);
    for (let o = 0; o < O; o++) if (str[o] > 0) str[o] *= 1 + P.veteranBonus * Math.min(1, seasoned[r * O + o] / P.veteranDays);
    const sides: number[] = [], fell: number[] = [], lost: number[] = [];
    let fought = 0;
    for (let o = 0; o < O; o++) {
      if (str[o] <= 0) continue;
      let hostile = 0, worstEnemy = -1, worstStr = 0;
      for (let b = 0; b < O; b++) if (b !== o && str[b] > 0 && atWar(s, O, o, b)) {
        hostile += str[b];
        if (str[b] > worstStr) { worstStr = str[b]; worstEnemy = b; }
      }
      if (hostile <= 0) continue;
      sides.push(o);
      lost.push(0);
      // Fleets fire missiles from their own magazines every day they fight, as far as those hold.
      if (g.regions[r].kind === 'sea') fire(g, s, o, fleetsAt(s, t, O, r, o), FORM.missiles, P.missilesPerSailor * forcesAt(t, O, r, o, TALLY.sailors), packLimit(LIMIT.enemy, worstEnemy), rx);
      // On land the troops hold the line: airmen and sailors in port share the losses but not the fight.
      const total = forceTotal(t, O, r, o), fighters = g.regions[r].kind === 'sea' ? total : forcesAt(t, O, r, o, TALLY.troops);
      // A side worn down by its losses and still outmatched does not fight to the last man: it falls
      // back onto friendly ground, or goes aboard its fleet off the district as far as the berths and
      // the beach allow, losing some of its forces on the way; whoever cannot get away surrenders.
      // Fresh enemy reserves behind the enemy's front counter-attack and pursue, so a beaten side
      // loses more falling back from a deep enemy than from one with nothing left to send.
      const forms = formsAt(t, O, r, o);
      if ((t.readiness[r * O + o] < P.breakReadiness || P.attrition * hostile >= fighters) && str[o] < hostile) {
        const out = wayOut(g, s, t, P, r, o, moves);
        let fresh = 0;
        for (let b = 0; b < O; b++) if (b !== o && str[b] > 0 && atWar(s, O, o, b)) fresh += depthOf(g, t, P, r, b);
        const beaten = fightingWeight(g, P, r, forcesAt(t, O, r, o, TALLY.troops), forcesAt(t, O, r, o, TALLY.sailors), forcesAt(t, O, r, o, TALLY.aircraft));
        const retreatLoss = P.retreatLoss * Math.min(P.pursuitMax, 1 + fresh / Math.max(beaten, 1));
        const away: number[] = [], given: number[] = [];
        let room = out ? out.room : 0, gone = 0, lifted = 0, prisoners = 0;
        for (const i of forms) {
          const p = peopleOf(g, s, i), berths = s.forms.arm[i] === FORCE.ships ? 0 : p * (1 - retreatLoss);
          if (out && berths <= room) { room -= berths; lifted += berths; away.push(i); gone += p; } else given.push(i);
        }
        // The formations go whole, under their own names, abandoning kit at the rate they lose people;
        // a surrender gives everything up.
        const limit = packLimit(LIMIT.enemy, worstEnemy);
        if (away.length) {
          fell.push(o);
          rx.begin(LAW.battle, r, 1, limit);
          lossTerms(g, s, away, retreatLoss, true, rx);
          for (const i of away) {
            moves.push(i, out!.to, o);
            if (out!.fleet >= 0 && s.forms.arm[i] !== FORCE.ships) s.forms.aboard[i] = out!.fleet;
          }
          if (out!.fleet >= 0 && lifted >= DEAD) report.evacuations.push({ region: r, zone: out!.to, owner: o, fleet: out!.fleet, forms: away.filter((i) => s.forms.arm[i] !== FORCE.ships), people: lifted });
        }
        if (given.length) {
          prisoners = surrenderTerms(g, s, given, r, limit, rx);
          if (prisoners >= DEAD) report.surrenders.push({ region: r, owner: o, by: worstEnemy, prisoners, names: given.map((i) => formationName(g, s.forms, i)) });
        }
        // A landing beaten off its beach, or an attack beaten where it went in, is over: whoever has
        // not sailed or set out stays where they are, rather than going into the same defeat one by one.
        for (const it of intents) {
          if (it.owner !== o || it.status !== 'moving' || !(it.beach === r || it.verb === 'take') || !it.forms.some((i) => forms.includes(i))) continue;
          it.status = 'impossible';
          it.reason = it.beach === r ? beatenOffText(g, r, it.stall) : `beaten back at ${g.regions[r].name}`;
        }
        continue;
      }
      const loss = Math.min(total, P.attrition * hostile);
      fought += loss;
      // Losses shake a force: readiness falls with the share of it lost today, and recovers in quiet.
      const shock = P.shock * (loss / Math.max(fighters, 1));
      for (const i of forms) s.forms.readiness[i] = Math.max(0, s.forms.readiness[i] - shock);
      // Every formation there loses its share; kit less where it is well protected, and all of it once nobody is left to man it.
      rx.begin(LAW.battle, r, loss, packLimit(LIMIT.enemy, worstEnemy));
      lossTerms(g, s, forms, 1 / total, loss >= total, rx);
    }
    // Civilians die with the fighting, as many as the troops where they crowd as close as a city's
    // streets, fewer where they are spread thin or have been evacuated.
    const civilians = peopleIn(s, r), dense = Math.min(1, civilians / Math.max(g.regions[r].areaKm2, 1) / P.denseKm2);
    if (g.regions[r].kind === 'land' && holder >= 0 && civilians > 0 && fought > 0) {
      let by = -1;
      for (const o of sides) if (atWar(s, O, o, holder) && (by < 0 || str[o] > str[by])) by = o;
      rx.begin(LAW.battle, r, Math.min(civilians, P.civiliansPerLoss * dense * fought), packLimit(LIMIT.enemy, Math.max(by, 0)));
      for (const k of COHORTS) rx.term(cell(r, k), -s.amount[cell(r, k)] / civilians);
      carryBeliefs(rx, s, r, 1);
    }
    report.battles.push({ region: r, sides, str: sides.map((o) => str[o]), fell, lost });
  }
}

/** A mission flying today: its order, where from and to, whether it strikes or covers, and the aircraft it puts over the target. */
export interface Raid {
  readonly it: Intent;
  readonly base: number;
  readonly target: number;
  readonly km: number;
  /** Whether it strikes the target today; otherwise it covers the sky there (knowledge.ts strikesAt). */
  readonly strikes: boolean;
  /** A rocket force's salvo: missiles and no aircraft, so nothing over the target to fight. */
  readonly salvo: boolean;
  /** Aircraft flying it. */
  readonly planes: number;
  /** Their sorties: aircraft times quality, readiness and the runways their base still has. A salvo counts the missiles it fires as the sorties that would fire them. */
  readonly sortie: number;
  /** Their weight over the target: sorties times the share of the day they can stay there. */
  readonly weight: number;
  /** Aircraft lost today, to fighters and to launchers. */
  byFighters: number;
  byLaunchers: number;
}

/** The air over the regions it was reckoned over today, after the fight. Scratch: it lives one day. */
export interface Sky {
  readonly raids: Raid[];
  /** The regions its sky was reckoned over: every mission's target, and the sea zones where a nation at war has forces. */
  readonly fought: number[];
  /** R x O, only over `fought`: aircraft weight over the region after the fight. */
  readonly air: Float64Array;
  /** R x O, only over `fought`: launcher weight, as far as their interceptors held today. */
  readonly sam: Float64Array;
  /** R x O, only over `fought`: launcher weight before interceptors ran short. */
  readonly sites: Float64Array;
}

/** The share of r's sky o's side holds today against its enemies, 0 to 1: their aircraft and launchers over both sides'. Its side is its allies and every nation fighting one of its enemies (sameSide). */
export function skyShare(g: Geography, s: State, sky: Sky, r: number, o: number): number {
  const O = g.owners.length;
  let ours = 0, theirs = 0;
  for (let b = 0; b < O; b++) {
    const x = sky.air[r * O + b] + sky.sam[r * O + b];
    if (sameSide(s, O, o, b)) ours += x;
    else if (atWar(s, O, o, b)) theirs += x;
  }
  return ours + theirs > 0 ? ours / (ours + theirs) : 1;
}

/**
 * The air fight. Every wing has one place a day: a wing on a mission is over its target, at a weight
 * that falls with the distance flown (less time on station), and a covering one over half of each
 * neighbour's sky as well; it covers nothing at home. Every other aircraft of a nation at war,
 * carriers' included, covers the sky over where it stands and half of each neighbour's. The sky is reckoned over every mission's target and every sea zone where a nation
 * at war has forces, so sea battles and blockades read who holds the air over them. Where a mission
 * flies or warring fleets meet, the warring sides fight: a side of weight A against B loses
 * `airLoss * min(A, B) * 2B / (A + B)` of its weight, so even numbers lose airLoss each and at 3 to 1
 * the small side loses three times what the big side does. Launchers there and next door fire
 * interceptors at the incoming missions from their own magazines, so dry batteries stop defending, and
 * take `samLoss * S * A / (A + S)` of the enemy's aircraft. Losses fall on each side's formations by
 * the aircraft each put over the region; a plane shot down takes its aircrew. A world with no missions
 * and no war does no work here.
 */
export function airLaws(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], report: DayReport, rx: Reactions): Sky {
  const O = g.owners.length, R = g.regions.length, w = { geo: g, state: s };
  const raids: Raid[] = [];
  for (const it of intents) {
    if (it.verb !== 'fly' || it.status !== 'flying') continue;
    const base = it.path[0], target = it.path[1], o = it.owner, aim = it.site;
    // The wings it names fly it, as many of their planes as it was given; a wing gone from the base has left it.
    const salvo = isSalvo(s, it);
    it.forms = it.forms.filter((i) => s.forms.alive[i] && s.forms.owner[i] === o && s.forms.region[i] === base);
    const planes = salvo ? 0 : aircraftCarried(g, s, it);
    if (!salvo && planes <= 0) { it.status = 'impossible'; it.reason = 'no planes left at the base'; continue; }
    if (salvo && !it.forms.length) { it.status = 'impossible'; it.reason = 'no rocket forces left there'; continue; }
    if (salvo && it.forms.every((i) => holds(g, s, i, FORM.missiles) < 1)) { it.status = 'impossible'; it.reason = 'its missiles are spent'; continue; }
    const km = aim >= 0 ? kmToPoint(g, base, g.sites[aim].lon, g.sites[aim].lat) : distanceKm(g, base, target);
    if (km > P.airRangeKm) { it.status = 'impossible'; it.reason = 'the target is out of range'; continue; }
    if (it.look) {
      const lost = lookLosses(g, s, t, P, it, planes, rx);
      lookAt(w, t, o, target);
      it.status = 'arrived';
      it.reason = lost > 0 ? `${g.owners[s.holder[target]].name}'s air defence brought down ${lost === 1 ? 'one' : lost} of the ${Math.round(planes)} aircraft` : '';
      continue;
    }
    const holder = s.holder[target];
    if (aim >= 0 && !(holder >= 0 && atWar(s, O, o, holder))) { it.status = 'impossible'; it.reason = 'its holder is no longer an enemy'; continue; }
    // A wing flies at what its nation last saw there, so a force that has slipped away is missed once:
    // the mission itself is a look, and from the next day the wing covers the empty sky it was sent to.
    const strikes = salvo || aim >= 0 || strikesAt(w, t, o, target);
    // A wing flies as many sorties as its region's air bases can launch; a rocket force fires its launchers' day.
    if (salvo) {
      const rounds = salvoRounds(g, s, P.salvoShare, it);
      raids.push({ it, base, target, km, strikes, salvo, planes: 0, sortie: rounds / P.missilesPerSortie, weight: 0, byFighters: 0, byLaunchers: 0 });
      continue;
    }
    // A patrol flown at peace meets no one in the air: presence reckons it (presenceLaws), the sky does not.
    if (!inNationAtWar(s, O, o)) continue;
    const sortie = planes * g.quality[o] * t.readiness[base * O + o] * (1 - P.sortieBase * (1 - regionShare(g, s, base, 'airbase')));
    raids.push({ it, base, target, km, strikes, salvo, planes, sortie, weight: sortie * (1 - (P.stationFalloff * km) / P.airRangeKm), byFighters: 0, byLaunchers: 0 });
  }
  // Where missions fly, and the sea zones where a nation at war has forces: those where two warring sides stand fight.
  const flown = new Set(raids.map((x) => x.target)), over = new Set(flown), meet = new Set(flown);
  const warring: number[] = [];
  for (let o = 0; o < O; o++) if (inNationAtWar(s, O, o)) warring.push(o);
  if (warring.length >= 2) {
    for (let z = 0; z < R; z++) {
      if (g.regions[z].kind !== 'sea') continue;
      let first = -1;
      for (const o of warring) {
        if (forcesAt(t, O, z, o, TALLY.sailors) + forcesAt(t, O, z, o, TALLY.aircraft) < 1) continue;
        over.add(z);
        if (first < 0) first = o;
        else if (atWar(s, O, first, o)) meet.add(z);
      }
    }
  }
  const fought = [...over].sort((x, y) => x - y);
  const air = new Float64Array(fought.length ? R * O : 0), sam = new Float64Array(air.length), sites = new Float64Array(air.length);
  const sky: Sky = { raids, fought, air, sam, sites };
  if (!fought.length) return sky;
  // The share of each formation's aircraft out on missions today: those cover nothing at home.
  const away = new Map<number, number>();
  for (const x of raids) {
    if (x.salvo) continue;
    const held = x.it.forms.reduce((a, i) => a + holds(g, s, i, FORM.aircraft), 0);
    for (const i of x.it.forms) away.set(i, Math.min(1, (away.get(i) ?? 0) + x.planes / held));
  }
  const exposed = new Map<number, number>(), contributors: number[][] = Array.from({ length: O }, () => []);
  for (const r of fought) {
    exposed.clear();
    for (const list of contributors) list.length = 0;
    const cover = (x: number, wt: number) => {
      for (let b = 0; b < O; b++) {
        if (!inNationAtWar(s, O, b) || forcesAt(t, O, x, b, TALLY.aircraft) <= 0) continue;
        const runway = 1 - P.sortieBase * (1 - regionShare(g, s, x, 'airbase'));
        for (const i of formsAt(t, O, x, b)) {
          const n = holds(g, s, i, FORM.aircraft) * (1 - (away.get(i) ?? 0)) * wt;
          if (n <= 0) continue;
          air[r * O + b] += n * g.quality[b] * s.forms.readiness[i] * runway;
          if (!exposed.has(i)) contributors[b].push(i);
          exposed.set(i, (exposed.get(i) ?? 0) + n);
        }
      }
      for (let b = 0; b < O; b++) {
        if (!inNationAtWar(s, O, b)) continue;
        const kit = wt * kitAt(t, O, x, b, EQUIP.airDefence) * KIT[EQUIP.airDefence].airCover.value * g.quality[b];
        if (kit > 0) sites[r * O + b] += kit;
      }
    };
    cover(r, 1);
    skyNeighbours(g, r, (v) => cover(v, 0.5));
    // A mission is over its target; a cover also reaches half of each neighbour's sky, as a wing at home does.
    for (const x of raids) {
      const wt = x.salvo ? 0 : x.target === r ? 1 : !x.strikes && skyReaches(g, x.target, r) ? 0.5 : 0;
      if (wt <= 0) continue;
      const o = x.it.owner;
      air[r * O + o] += wt * x.weight;
      const held = x.it.forms.reduce((a, i) => a + holds(g, s, i, FORM.aircraft), 0);
      for (const i of x.it.forms) {
        if (!exposed.has(i)) contributors[o].push(i);
        exposed.set(i, (exposed.get(i) ?? 0) + (wt * x.planes * holds(g, s, i, FORM.aircraft)) / held);
      }
    }
    if (meet.has(r)) {
      // Launchers fire at the missions coming in, two interceptors for each missile their sorties fire,
      // shared with the launchers of their side there: fighters meet aircraft, not missiles.
      for (let d = 0; d < O; d++) {
        const kit = sites[r * O + d];
        if (kit <= 0) continue;
        let incoming = 0, side = 0, enemy = -1;
        for (const x of raids) if (x.target === r && atWar(s, O, d, x.it.owner)) { incoming += x.sortie; if (enemy < 0) enemy = x.it.owner; }
        for (let b = 0; b < O; b++) if (sameSide(s, O, d, b)) side += sites[r * O + b];
        if (incoming <= 0) continue;
        const batteries: number[] = [];
        const add = (x: number) => { for (const i of formsAt(t, O, x, d)) if (kitOf(g, s, i, EQUIP.airDefence) > 0) batteries.push(i); };
        add(r);
        skyNeighbours(g, r, add);
        sam[r * O + d] = kit * fire(g, s, d, batteries, FORM.interceptors, (P.interceptorsPerSortie * incoming * kit) / side, packLimit(LIMIT.enemy, enemy), rx);
      }
      fight(g, s, P, sky, r, contributors, exposed, rx);
    }
    let lead = -1, best = 0;
    for (let b = 0; b < O; b++) if (air[r * O + b] + sam[r * O + b] > best) { best = air[r * O + b] + sam[r * O + b]; lead = b; }
    report.skyLead[r] = lead;
    report.skyShare[r] = lead >= 0 ? skyShare(g, s, sky, r, lead) : 0;
    for (let b = 0; b < O; b++) { report.skyAir[r * O + b] = air[r * O + b]; report.skySam[r * O + b] = sam[r * O + b]; }
  }
  return sky;
}

/**
 * Aircraft a look loses to the launchers of the holder of the ground it flies over, at peace or at
 * war: reconLoss of them as far as the launchers there outweigh them, as samLoss weighs a raid. Whole
 * aircraft, the fraction settled by the run's noise on the place and the day. None over its own
 * side's ground or the sea.
 */
function lookLosses(g: Geography, s: State, t: Tally, P: Params, it: Intent, planes: number, rx: Reactions): number {
  const O = g.owners.length, o = it.owner, base = it.path[0], r = it.path[1], h = s.holder[r];
  if (h < 0 || friendly(s, O, o, h)) return 0;
  const S = kitAt(t, O, r, h, EQUIP.airDefence) * KIT[EQUIP.airDefence].airCover.value * g.quality[h], A = planes * g.quality[o] * t.readiness[base * O + o];
  if (S <= 0) return 0;
  const lost = Math.min(Math.floor(planes), Math.floor((planes * P.lookLoss * S) / (A + S) + noise(s.seed, o, r, STREAM.look, s.day)));
  if (lost <= 0) return 0;
  const held = it.forms.map((i) => holds(g, s, i, FORM.aircraft)), all = held.reduce((a, x) => a + x, 0);
  rx.begin(LAW.air, r, lost, packLimit(LIMIT.enemy, h));
  aircraftLossTerms(g, it.forms, held.map((x) => x / all), P.crewPerAircraft, rx);
  return lost;
}

/** The fight over r, closed form: each owner loses its side's loss in proportion to what it put over the region. */
function fight(g: Geography, s: State, P: Params, sky: Sky, r: number, contributors: readonly number[][], exposed: ReadonlyMap<number, number>, rx: Reactions) {
  const O = g.owners.length, { air, sam, raids } = sky;
  const before = air.slice(r * O, r * O + O);
  for (let o = 0; o < O; o++) {
    const mine = before[o];
    if (mine <= 0) continue;
    let A = 0, B = 0, S = 0, foe = -1, most = 0;
    for (let b = 0; b < O; b++) {
      if (sameSide(s, O, o, b)) A += before[b];
      else if (atWar(s, O, o, b)) {
        B += before[b];
        S += sam[r * O + b];
        if (before[b] + sam[r * O + b] > most) { most = before[b] + sam[r * O + b]; foe = b; }
      }
    }
    const toFighters = B > 0 ? (P.airLoss * Math.min(A, B) * 2 * B) / ((A + B) * A) : 0;
    const toLaunchers = S > 0 ? (P.samLoss * S) / (A + S) : 0;
    const share = Math.min(1, toFighters + toLaunchers);
    if (share <= 0) continue;
    air[r * O + o] = mine * (1 - share);
    const forms = contributors[o], lost = forms.map((i) => share * exposed.get(i)!);
    const total = lost.reduce((a, x) => a + x, 0);
    rx.begin(LAW.air, r, total, packLimit(LIMIT.enemy, foe));
    aircraftLossTerms(g, forms, lost.map((x) => x / total), P.crewPerAircraft, rx);
    for (const x of raids) {
      if (x.target !== r || x.it.owner !== o) continue;
      x.byFighters += x.planes * Math.min(toFighters, share);
      x.byLaunchers += x.planes * (share - Math.min(toFighters, share));
    }
  }
}

/**
 * Air wings strike a target from their base each day. On enemy land part of the damage falls on
 * the enemy forces there and the rest on the place itself: its output capacity, its energy stocks,
 * its arms industry and the people killed as it is wrecked. Where no enemy forces stand, all of it
 * falls on the place; on friendly ground, all of it on the enemy forces and their kit. The damage
 * that gets through is the raiders' side's share of the sky over the target after the air fight
 * (airLaws). The day's report says whether a strike hit anything and what it lost. Off enemy land a
 * wing aims at the forces its nation last saw (knowledge.ts), so it can hit empty sea.
 */
export function strikeLaws(g: Geography, s: State, t: Tally, P: Params, sky: Sky, report: DayReport, rx: Reactions) {
  const O = g.owners.length;
  const wrecking = new Map<number, number>();
  // Missile brigades and coastal batteries: army formations holding missiles, which join every strike their side flies within reach unless they fire a salvo of their own.
  const launchers: number[][] = Array.from({ length: O }, () => []);
  const salvoes = new Set(sky.raids.flatMap((x) => (x.salvo ? x.it.forms : [])));
  if (sky.raids.length) for (let i = 0; i < MAX_FORMATIONS; i++) if (s.forms.alive[i] && s.forms.arm[i] === FORCE.troops && s.amount[formCell(g, i, FORM.missiles)] > 0 && !salvoes.has(i)) launchers[s.forms.owner[i]].push(i);
  for (const x of sky.raids) {
    if (!x.strikes) continue;
    const { it, base, target } = x, o = it.owner, aim = it.site;
    const kmFrom = (r: number) => (aim >= 0 ? kmToPoint(g, r, g.sites[aim].lon, g.sites[aim].lat) : distanceKm(g, r, target));
    const holder = s.holder[target];
    const enemyLand = holder >= 0 && atWar(s, O, o, holder);
    const enemies = aim >= 0 ? 0 : enemyForcesAt(g, s, t, target, o);
    const why = packLimit(LIMIT.order, it.id);
    const sortie = x.sortie;
    // Stand-off missiles do most of the damage, fired from the magazines of the wings and of the
    // missile brigades within reach; without them the wing bombs what it can reach.
    // A salvo is the missiles' part of a strike alone: what the launchers over the target do not stop.
    const shooters = [...it.forms];
    if (!x.salvo) for (const i of launchers[o]) if (kmFrom(s.forms.region[i]) <= P.airRangeKm) shooters.push(i);
    const missiles = fire(g, s, o, shooters, FORM.missiles, P.missilesPerSortie * sortie, why, rx);
    // The sorties that get through: those of its side's share of the sky, at less effect without missiles.
    const aimed = g.quality[o] * t.readiness[base * O + o];
    const hits = x.salvo ? sortie * aimed * P.missileShare * missiles * salvoThrough(g, s, sky, target, o, sortie * aimed * missiles)
      : sortie * skyShare(g, s, sky, target, o) * (1 - P.missileShare * (1 - missiles));
    const damage = P.strikePower * hits;
    const record = (hit: boolean) => {
      let dry = false;
      for (let b = 0; b < O; b++) if (atWar(s, O, o, b) && sky.sites[target * O + b] > 0 && sky.sam[target * O + b] <= 0) dry = true;
      report.strikes.push({ from: base, to: target, site: aim, owner: o, order: it.id, damage, hit, planes: x.planes, byFighters: x.byFighters, byLaunchers: x.byLaunchers, dry, caught });
    };
    let caught = 0;
    if (aim >= 0) {
      const done = siteStrike(g, s, t, P, aim, damage, why, wrecking, rx);
      caught = done.caught;
      record(done.hit);
      continue;
    }
    const onForces = enemies <= 0 ? 0 : enemyLand ? P.strikeOnForces : 1;
    let hit = false;
    if (onForces > 0) {
      hit = true;
      // Troops ashore are lost one by one; a fleet hit at sea loses whole hulls with their crews and the troops aboard.
      const perHit = g.regions[target].kind === 'sea' ? P.sortieAtSea * aboard(g, s, t, target, o, enemies) : P.sortieCasualties;
      rx.begin(LAW.strike, target, perHit * hits * onForces, why);
      for (let b = 0; b < O; b++) {
        if (atWar(s, O, o, b)) lossTerms(g, s, formsAt(t, O, target, b), 1 / enemies, false, rx);
      }
    }
    if (enemyLand && onForces < 1) {
      const exposed = s.amount[cell(target, KIND.capacity)] - P.strikeFloor * g.regions[target].output0;
      const lost = exposed > 0 ? Math.min(1, (damage * (1 - onForces) * P.strikeCapacityUsd) / exposed) : 0;
      if (lost > 0) {
        hit = true;
        rx.begin(LAW.strike, target, lost, why);
        rx.term(cell(target, KIND.capacity), -exposed);
        rx.term(cell(target, KIND.wrecked), exposed);
        // Arms works are wrecked in the same proportion as the rest of the place's capacity.
        const cap = s.amount[cell(target, KIND.capacity)];
        rx.term(cell(target, KIND.arms), (-s.amount[cell(target, KIND.arms)] * exposed) / cap);
        // Fuel depots and tank farms burn with it.
        for (const k of [KIND.crude, KIND.fuel, KIND.gas, KIND.coal]) rx.term(cell(target, k), -s.amount[cell(target, k)]);
        // The dead are counted against the share of the whole place wrecked, so rebuilt ground bombed again kills again.
        const wrecked = exposed / Math.max(g.regions[target].output0, 1);
        for (const k of COHORTS) rx.term(cell(target, k), -P.strikeKill * wrecked * s.amount[cell(target, k)]);
        carryBeliefs(rx, s, target, P.strikeKill * wrecked * peopleIn(s, target));
      }
    }
    record(hit);
  }
}

/** Everyone aboard o's enemies' ships in sea zone r for each of their crew: a hull sunk takes its share of the troops it carries. */
function aboard(g: Geography, s: State, t: Tally, r: number, o: number, enemies: number): number {
  const O = g.owners.length;
  let crews = 0;
  for (let b = 0; b < O; b++) if (atWar(s, O, o, b)) crews += forcesAt(t, O, r, b, TALLY.sailors);
  return crews > 0 ? Math.max(1, enemies / crews) : 1;
}

/** The share of a salvo of this weight that o's enemies' launchers over r do not stop: missiles against launchers, as skyShare weighs them. */
function salvoThrough(g: Geography, s: State, sky: Sky, r: number, o: number, weight: number): number {
  const O = g.owners.length;
  let stop = 0;
  for (let b = 0; b < O; b++) if (atWar(s, O, o, b)) stop += sky.sam[r * O + b];
  return weight > 0 ? weight / (weight + stop) : 0;
}

/** An owner's air formations standing in a region. */
const airUnits = (s: State, t: Tally, O: number, r: number, o: number) => formsAt(t, O, r, o).filter((i) => s.forms.arm[i] === FORCE.planes);

/**
 * A strike aimed at one site wrecks it in proportion to the damage that gets through, out of what
 * today's earlier strikes on it left (`wrecking` counts those). At an air base it also catches planes
 * of the base's holder on the ground, in the base's share of the region's airfields. Returns whether
 * anything was left to hit and the aircraft caught. A base another nation runs (a US base in Japan) holds that nation's planes.
 */
function siteStrike(g: Geography, s: State, t: Tally, P: Params, aim: number, damage: number, why: number, wrecking: Map<number, number>, rx: Reactions): { hit: boolean; caught: number } {
  // A site still being built loses work done instead of condition.
  const site = g.sites[aim], building = !isBuilt(g, s, site);
  const left = (building ? progress(g, s, site) : condition(g, s, aim)) - (wrecking.get(aim) ?? 0);
  if (left <= 0) return { hit: false, caught: 0 };
  const wrecked = Math.min(left, damage / P.siteHardness);
  wrecking.set(aim, (wrecking.get(aim) ?? 0) + wrecked);
  rx.begin(LAW.strike, site.region, wrecked, why);
  rx.term(building ? buildCell(g, site.region, BUILD[site.kind as SiteBuildKind]) : siteCell(g, aim), -1);
  if (building) return { hit: true, caught: 0 };
  const owner = site.operator >= 0 ? site.operator : s.holder[site.region];
  if (site.kind !== 'airbase' || owner < 0) return { hit: true, caught: 0 };
  const wings = airUnits(s, t, g.owners.length, site.region, owner), share = P.planesOnGround * (siteSize(g, s, site) / sizeIn(g, s, site.region, 'airbase'));
  const lost = wings.map((i) => share * holds(g, s, i, FORM.aircraft));
  aircraftLossTerms(g, wings, lost, 0, rx);
  return { hit: true, caught: wrecked * lost.reduce((a, x) => a + x, 0) };
}

/** Per region and owner, the days of battle its formations have lived through, weighted by their people. */
function seasonedAt(g: Geography, s: State): Float64Array {
  const f = s.forms, O = g.owners.length, out = new Float64Array(g.regions.length * O), people = new Float64Array(out.length);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i]) continue;
    const k = f.region[i] * O + f.owner[i], p = peopleOf(g, s, i);
    out[k] += f.seasoned[i] * p;
    people[k] += p;
  }
  for (let k = 0; k < out.length; k++) if (people[k] > 0) out[k] /= people[k];
  return out;
}

/**
 * Where a beaten side can go: `to` with `fleet` -1, the neighbouring region held by it or an ally with
 * most of its own forces, free of enemies (at sea, also a sea zone where its own fleets stand); or,
 * from land with no such ground, `to` the sea zone off it, free of enemies, where its own fleet with
 * the most free berths stands, and `room`, the people that fleet and today's beach there can take.
 * Fleets sailing elsewhere today (`moves`) take no one. Null when there is no way out: it surrenders.
 */
export function wayOut(g: Geography, s: State, t: Tally, P: Params, r: number, o: number, moves: Relocations = []): { readonly to: number; readonly fleet: number; readonly room: number } | null {
  const O = g.owners.length, f = s.forms, atSea = g.regions[r].kind === 'sea';
  let best = -1, bestForces = -1;
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.links[g.adjLink[k]];
    const v = l.a === r ? l.b : l.a;
    const h = s.holder[v];
    if (g.regions[v].kind === 'home') continue;
    const safe = g.regions[v].kind === 'sea'
      ? atSea && forcesAt(t, O, v, o, TALLY.sailors) > 0 && enemyHeld(g, s, t, v, o) === 0
      : h >= 0 && friendly(s, O, o, h) && enemyHeld(g, s, t, v, o) === 0;
    if (!safe) continue;
    const mine = forceTotal(t, O, v, o);
    if (mine > bestForces) { bestForces = mine; best = v; }
  }
  if (best >= 0 || atSea) return best >= 0 ? { to: best, fleet: -1, room: Infinity } : null;
  const sailing = new Set<number>();
  for (let k = 0; k < moves.length; k += 3) if (f.arm[moves[k]] === FORCE.ships) sailing.add(moves[k]);
  let out: { to: number; fleet: number; room: number } | null = null, most = 0;
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.adjLink[k], z = g.links[l].a === r ? g.links[l].b : g.links[l].a;
    if (g.regions[z].kind !== 'sea' || enemyHeld(g, s, t, z, o) > 0) continue;
    for (let i = t.head[z * O + o]; i >= 0; i = t.next[i]) {
      if (f.arm[i] !== FORCE.ships || sailing.has(i)) continue;
      let free = holds(g, s, i, FORM.lift);
      for (let j = 0; j < MAX_FORMATIONS; j++) if (f.alive[j] && f.aboard[j] === i) free -= peopleOf(g, s, j);
      if (free > most) { most = free; out = { to: z, fleet: i, room: Math.min(free, hopCapacity(g, s, P, l)) }; }
    }
  }
  return out;
}

/** Raw enemy forces standing in a region, without weights: any at all makes it unsafe to retreat into. */
function enemyHeld(g: Geography, s: State, t: Tally, r: number, o: number): number {
  const O = g.owners.length;
  let e = 0;
  for (let b = 0; b < O; b++) if (b !== o && atWar(s, O, o, b)) e += forceTotal(t, O, r, b);
  return e;
}

/**
 * Ground is held by degrees. In each land district where troops at war with its holder stand, the
 * strongest such side pushes across it, faster the better its odds: at a march slowed by hostile
 * ground where nobody holds the district (fighting strength under holdFloor, or under captureRatio of
 * the attackers), from coveredKmPerDay at even odds up to breakthroughKmPerDay at assaultRatio, while
 * a stronger defender wins ground back. The district changes hands once the push has crossed it, so
 * an empty port falls in a day and a defended province takes a campaign. A side that has left a
 * district loses its push there at coveredKmPerDay; one no longer at war with the holder loses it at once.
 * An occupied district with none of its occupier's troops left goes back to its own nation by the
 * same push at coveredKmPerDay, so an abandoned district returns in a third of its depth in days.
 */
export function controlLaws(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], report: DayReport) {
  const O = g.owners.length, push = s.push;
  let war = false;
  for (let o = 0; o < O && !war; o++) war = inNationAtWar(s, O, o);
  if (!war) {
    for (let k = 0; k < push.length; k++) if (push[k] !== 0) push[k] = 0;
    return;
  }
  const str = new Float64Array(O);
  for (let r = 0; r < g.regions.length; r++) {
    const h = s.holder[r], row = r * O;
    if (g.regions[r].kind !== 'land' || h < 0) continue;
    let lead = -1;
    for (let b = 0; b < O; b++) {
      str[b] = 0;
      if (!atWar(s, O, h, b)) { push[row + b] = 0; continue; }
      if (forcesAt(t, O, r, b, TALLY.troops) >= DEAD) str[b] = strengthOf(g, s, t, P, r, b);
      if (str[b] > 0 && (lead < 0 || str[b] > str[lead])) lead = b;
    }
    const home = g.homeOwner[r];
    let rising = lead < 0 && home >= 0 && home !== h && atWar(s, O, h, home);
    for (let o = 0; o < O && rising; o++) if (friendly(s, O, o, h) && forcesAt(t, O, r, o, TALLY.troops) >= DEAD) rising = false;
    // The leading side pushes as one, from the furthest any of its members has got.
    let att = 0, held = 0;
    for (let b = 0; b < O; b++) {
      if (lead >= 0 && str[b] > 0 && friendly(s, O, lead, b)) {
        att += str[b];
        held = Math.max(held, push[row + b]);
        push[row + b] = 0;
      } else if (push[row + b] > 0 && !(rising && b === home)) push[row + b] = Math.max(0, push[row + b] - P.coveredKmPerDay);
    }
    let by = lead, rate = P.coveredKmPerDay;
    if (rising) {
      by = home;
      held = push[row + home];
    } else if (lead < 0) continue;
    else {
      let def = 0;
      for (let o = 0; o < O; o++) if (friendly(s, O, o, h)) def += strengthOf(g, s, t, P, r, o, true);
      rate = pushRate(P, att, def);
    }
    const depth = depthKm(g, r);
    push[row + by] = Math.min(depth, Math.max(0, held + rate));
    if (push[row + by] < depth) continue;
    push.fill(0, row, row + O);
    // Ground is taken by troops: a mission flown over it took none.
    const order = intents.find((it) => it.owner === by && it.verb !== 'fly' && it.path.includes(r))?.id ?? -1;
    changeHands(s, O, r, h, by);
    report.captures.push({ region: r, from: h, to: by, order });
  }
}

/**
 * Km a day an attacking side pushes across a held district, at its strength against the defenders':
 * at a march across ground nobody holds (under holdFloor, or captureRatio of the attackers), from
 * coveredKmPerDay at even odds up to breakthroughKmPerDay at assaultRatio, and backwards where the
 * defender is the stronger. The will reckons attacks by it too (will/campaign).
 */
export function pushRate(P: Params, att: number, def: number): number {
  if (def < P.captureRatio * att || def < P.holdFloor) return P.marchKmPerDay / P.hostileGround;
  const odds = Math.min(1, Math.max(0, (att / def - 1) / (P.assaultRatio - 1)));
  return att > def ? P.coveredKmPerDay + (P.breakthroughKmPerDay - P.coveredKmPerDay) * odds : -P.coveredKmPerDay * Math.min(1, def / att - 1);
}

/** A region passes to a new holder, and the front between the two has moved today. */
function changeHands(s: State, O: number, r: number, from: number, to: number) {
  s.holder[r] = to;
  if (from >= 0) s.front[from * O + to] = s.front[to * O + from] = s.day;
}

/** The weight a formation brings to waters it stands in or watches: its sailors, and a quarter of its planes' fighting weight in sailors, as sea control weighs them. */
const seaWeight = (g: Geography, s: State, P: Params, i: number) =>
  s.forms.arm[i] === FORCE.ships ? peopleOf(g, s, i) : s.forms.arm[i] === FORCE.planes ? (0.25 * P.planeWeight * holds(g, s, i, FORM.aircraft)) / P.shipWeight : 0;

/** b's formations that meet foreign forces in sea zone z: its wings on defend within meetKm and its fleets on patrol in z or next to it. */
export function meeters(g: Geography, s: State, P: Params, b: number, z: number): number[] {
  const f = s.forms, out: number[] = [];
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || f.owner[i] !== b) continue;
    const posture = postureOf(f, i), r = f.region[i];
    if (posture === 'defend' && distanceKm(g, r, z) <= P.meetKm) out.push(i);
    else if (posture === 'patrol' && (r === z || linkBetween(g, r, z) >= 0)) out.push(i);
  }
  return out;
}

/**
 * Presence: forces of a nation at peace in another nation's waters (shared.ts intrudes), and its
 * aircraft flying missions over them, weighed as sea control weighs them. Where the nation whose waters they are meets them, with wings on defend within
 * meetKm or fleets on patrol in the zone or next to it, it pays meetUsd per 1,000 weight met, and the
 * formations that meet them tire: each one's load is the intruding weight it met over the weight meeting
 * it, summed over zones, which readinessDrift reads. Unmet presence costs nothing. Each day is added to
 * the week's sums in State.pressed. Returns the loads, or null on a day with no presence.
 */
export function presenceLaws(g: Geography, s: State, t: Tally, P: Params, intents: readonly Intent[], report: DayReport, rx: Reactions): Float64Array | null {
  const O = g.owners.length, coasts = coastsOf(g);
  // Aircraft flying a mission over a zone are there as much as a carrier's standing in it.
  const flown = new Map<number, number>();
  for (const it of intents) {
    if (it.verb !== 'fly' || it.status !== 'flying' || isSalvo(s, it) || !coasts[it.path[1]].length) continue;
    const k = it.path[1] * O + it.owner;
    flown.set(k, (flown.get(k) ?? 0) + aircraftCarried(g, s, it));
  }
  let load: Float64Array | null = null;
  for (let z = 0; z < g.regions.length; z++) {
    if (!coasts[z].length) continue;
    for (let x = 0; x < O; x++) {
      const c = (z * O + x) * TALLY_KINDS, over = flown.get(z * O + x) ?? 0;
      const weight = t.amount[c + TALLY.sailors] + (0.25 * P.planeWeight * (t.amount[c + TALLY.aircraft] + over)) / P.shipWeight;
      if (weight <= 0) continue;
      for (const b of coasts[z]) {
        if (!intrudes(g, s, x, b, z)) continue;
        let aircraft = over, ships = 0;
        for (const i of formsAt(t, O, z, x)) {
          aircraft += holds(g, s, i, FORM.aircraft);
          ships += holds(g, s, i, FORM.warships) + whiteHulls(g, s, i);
        }
        const meet = meeters(g, s, P, b, z), against = meet.reduce((a, i) => a + seaWeight(g, s, P, i), 0);
        const met = against > 0, usd = met ? (P.meetUsd * weight) / 1000 : 0;
        if (met) {
          load ??= new Float64Array(MAX_FORMATIONS);
          for (const i of meet) load[i] += weight / against;
          rx.begin(LAW.presence, z, usd, packLimit(LIMIT.presence, x));
          rx.term(cell(seatHolder(g, b), KIND.money), -1);
        }
        report.presence.push({ zone: z, by: x, on: b, weight, aircraft, ships, met, usd });
        const k = (x * O + b) * 2 * PRESSED_KINDS, w = s.pressed;
        w[k + PRESSED.aircraft] += aircraft;
        w[k + PRESSED.ships] += ships;
        if (met) w[k + PRESSED.met] += aircraft + ships;
        w[k + PRESSED.usd] += usd;
        s.pressedDay[z * O + x] = s.day;
      }
    }
  }
  return load;
}

/**
 * Each 7th day, what each nation's forces did in another's waters over the week, said as the nation
 * whose waters they are counted it; the week's sums become last week's. Coast radar and patrols watch
 * a nation's own waters live, so its count is the truth (knowledge.ts REACH).
 */
export function sayPressure(g: Geography, s: State, words: Word[]) {
  if (s.day === 0 || s.day % 7 !== 0) return;
  const O = g.owners.length, w = s.pressed;
  for (let x = 0; x < O; x++) for (let b = 0; b < O; b++) {
    const k = (x * O + b) * 2 * PRESSED_KINDS;
    w.copyWithin(k + PRESSED_KINDS, k, k + PRESSED_KINDS);
    w.fill(0, k, k + PRESSED_KINDS);
    const last = k + PRESSED_KINDS;
    if (w[last + PRESSED.aircraft] + w[last + PRESSED.ships] > 0) {
      words.push({ kind: 'pressure', owner: x, toward: b, aircraft: w[last + PRESSED.aircraft], ships: w[last + PRESSED.ships], met: w[last + PRESSED.met], usd: w[last + PRESSED.usd] });
    }
  }
}

/**
 * Each formation's readiness settles toward how well it was supplied today. Fleets settle lower as
 * their nation's naval bases are wrecked, and formations meeting foreign forces in their nation's
 * waters lower by their load of them (presenceLaws). A formation resting out of battle (orders.ts
 * restingOf) settles over restTauDays instead.
 */
export function readinessDrift(g: Geography, s: State, P: Params, supplied: Float64Array, load: Float64Array | null, resting: ReadonlySet<number>, fought: ReadonlySet<number>) {
  const O = g.owners.length, f = s.forms;
  const bases = new Float64Array(O), unused = new Int32Array(O);
  nationShares(g, s, 'navalbase', bases, unused);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i]) continue;
    const o = f.owner[i];
    let target = 0.9 * supplied[f.region[i] * O + o];
    if (f.arm[i] === FORCE.ships) target *= 1 - P.navalBaseNeed * (1 - bases[o]);
    if (load) target *= 1 - P.meetWear * Math.min(1, load[i]);
    const rests = resting.has(i) && !fought.has(f.region[i]);
    f.readiness[i] += (target - f.readiness[i]) / (rests ? P.restTauDays : P.readinessTauDays);
  }
}

/**
 * Troops a link can pass in a day. Over land: its roads and railways, and a trickle across country
 * along the border. Between land and sea: the ports on the land side, and the beaches along the
 * coast for a landing as far as the season's seas allow; harbours are sheltered. Between sea zones,
 * ships are not held up.
 */
