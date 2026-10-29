import { type Params } from '../rules';
import { BUILD, COHORTS, EQUIP, FORCE, FORCE_KINDS, FORM, KIND, MAX_FORMATIONS, buildCell, cell, depthKm, formCell, peopleIn, siteCell, type Geography, type SiteBuildKind, type State } from '../world';
import { KIT } from '../kit';
import { hopCapacity, hopKm, loadOf, type Intent } from '../orders';
import { TALLY, TALLY_KINDS, detach, forceTotal, forcesAt, formsAt, kitAt, kitOf, lossTerms, peopleOf, splitOff, type Relocations, type Tally } from '../formations';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { condition, isBuilt, kmToPoint, nationShares, progress, regionShare, siteSize, sizeIn } from '../sites';
import { seaStateIn } from '../season';
import { atWar, depthOf, distanceKm, enemyForcesAt, enemyStrength, fightingWeight, fire, fleetsAt, friendly, inNationAtWar, linkBetween, strengthOf } from './shared';
import { carryBeliefs } from '../beliefs';
import { believedEnemies } from '../knowledge';

/**
 * An order carries what its formations hold where they stand today, after yesterday's losses and
 * top-ups; of a formation it shares with the people staying behind today, only its part.
 */
function refreshLoad(g: Geography, s: State, it: Intent, here: number, part: ReadonlyMap<number, number>) {
  const f = s.forms;
  it.forms = it.forms.filter((i) => f.alive[i] && f.region[i] === here && f.owner[i] === it.owner);
  const load = loadOf(g, s, it.forms.map((i) => (part.has(i) ? { slot: i, gen: f.gen[i], people: part.get(i)! * peopleOf(g, s, i) } : i)));
  for (let k = 0; k < FORCE_KINDS; k++) it.carry[k] = load.carry[k];
  for (let e = 0; e < it.kit.length; e++) it.kit[e] = load.kit[e];
}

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
      if (!f.alive[r.slot] || f.gen[r.slot] !== r.gen || f.region[r.slot] !== it.path[it.at]) continue;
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
    }
    list[0].it.forms.push(i);
    part.set(i, first);
    list.slice(1).forEach((c, k) => { c.it.forms.push(parts[k]); forming.add(c.it); });
  }
  return { forming, part };
}

/**
 * A move intent carries committed forces along its path one region at a time. It advances at
 * march speed through friendly land, sail speed at sea, and slowly while the next region is held
 * by an enemy whose forces are still there.
 */
export function moveLaws(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], rx: Reactions, supplied: Float64Array, moves: Relocations) {
  const O = g.owners.length;
  // Troops waiting on each link today: columns that share a road or a port share what it carries.
  const { forming: formingUp, part } = formUp(g, s, intents, rx);
  const waiting = new Map<number, number>();
  const linkOf = (it: Intent) => (it.at < it.path.length - 1 ? linkBetween(g, it.path[it.at], it.path[it.at + 1]) : -1);
  for (const it of intents) {
    const l = it.status === 'moving' && !formingUp.has(it) ? linkOf(it) : -1;
    if (l >= 0 && Number.isFinite(hopCapacity(g, s, P, l))) waiting.set(l, (waiting.get(l) ?? 0) + it.carry[FORCE.troops]);
  }
  for (const it of intents) {
    if (it.status !== 'moving' || formingUp.has(it)) continue;
    const here = it.path[it.at];
    refreshLoad(g, s, it, here, part);
    const present = (f: number) => it.carry[f];
    const left = present(FORCE.troops) + present(FORCE.ships) + present(FORCE.planes);
    if (left <= 0) {
      it.status = 'impossible';
      it.reason = lostReason(g, it, supplied[here * O + it.owner]);
      continue;
    }
    // A take at its goal is done once the place is held by its side, and over if nobody there is its enemy any more.
    if (it.at >= it.path.length - 1) {
      const h = s.holder[here];
      if (h >= 0 && friendly(s, O, it.owner, h)) it.status = 'arrived';
      else if (h < 0 || !atWar(s, O, it.owner, h)) {
        it.status = 'impossible';
        it.reason = 'its holder is no longer an enemy';
      }
      continue;
    }
    let next = it.path[it.at + 1];
    const atSea = g.regions[next].kind === 'sea' || g.regions[here].kind === 'sea';
    const enemyThere = enemyStrength(g, s, t, P, next, it.owner) > 0;
    const group = fightingWeight(g, P, here, present(FORCE.troops), present(FORCE.ships), present(FORCE.planes)) *
      g.quality[it.owner] * t.readiness[here * O + it.owner];
    const enemyHere = enemyStrength(g, s, t, P, here, it.owner);
    if (enemyHere > 0 && enemyHere >= P.pinShare * group) continue; // pinned: it fights where it stands
    const flying = it.carry[FORCE.troops] <= 0 && it.carry[FORCE.ships] <= 0;
    const speed = flying ? P.flyKmPerDay : atSea ? P.sailKmPerDay : P.marchKmPerDay;
    it.progressKm += speed;
    // The column streams through the link at its share of what the link carries; the tail must be
    // through before the group counts as across.
    const link = linkBetween(g, here, next), cap = link >= 0 ? hopCapacity(g, s, P, link) : Infinity;
    const troops = present(FORCE.troops);
    if (Number.isFinite(cap) && troops > 0) {
      it.queued += (cap * troops) / Math.max(troops, waiting.get(link) ?? troops);
      if (it.queued < troops) { it.progressKm = Math.min(it.progressKm, hopKm(g, here, next)); continue; }
    }
    let reach = it.at + 1;
    // Links run centre to centre. Against enemies on land the fighting starts at the border, half
    // way, and the battle there decides the rest.
    let km = hopKm(g, here, next) * (enemyThere && !atSea && !flying ? 0.5 : 1);
    if (it.progressKm < km) continue;
    // A fast group covers several hops in a day, while the ground stays alike and nobody bars the
    // way: it stops at enemy forces and at enemy-held land, which it must take first.
    const barred = (r: number) => enemyStrength(g, s, t, P, r, it.owner) > 0 || (s.holder[r] >= 0 && atWar(s, O, it.owner, s.holder[r]));
    while (reach < it.path.length - 1 && !barred(it.path[reach])) {
      const a = it.path[reach], b = it.path[reach + 1];
      const step = hopKm(g, a, b);
      if (it.progressKm < km + step || barred(b)) break;
      if (!flying && g.regions[a].kind !== g.regions[b].kind) break;
      if (troops > hopCapacity(g, s, P, linkBetween(g, a, b))) break; // a column bigger than a day's passage queues again
      km += step;
      reach++;
    }
    next = it.path[reach];
    it.progressKm -= km;
    it.queued = 0;
    // A gift changes hands on arrival: the group's last step lands in the recipient's own forces.
    const last = reach === it.path.length - 1;
    const taker = it.verb === 'give' && last ? it.recipient : it.owner;
    if (it.verb === 'give' && last && s.holder[next] !== it.recipient) {
      it.status = 'impossible';
      it.reason = 'the place changed hands before the gift arrived';
      continue;
    }
    // The group moves what it carries, less any losses where it stands. Troops cross water only
    // as far as the ships moving with them can lift, and they embark only what the season's seas allow.
    let liftShare = 1, slowBeach = false;
    if (g.regions[next].kind === 'sea' && present(FORCE.troops) > 0) {
      const room = (present(FORCE.ships) * P.liftPerShip) / present(FORCE.troops);
      liftShare = Math.min(1, room);
      if (g.regions[here].kind === 'land') {
        it.liftCut = 1 - liftShare;
        const seas = Math.min(1, room * seaStateIn(g, next, s.day).share);
        it.seaCut = liftShare > 0 ? 1 - seas / liftShare : 0;
        liftShare = seas;
      }
    } else if (link >= 0 && g.links[link].kind === 'coast' && troops > cap) {
      slowBeach = seaStateIn(g, here, s.day).share < 0.9;
    }
    // Ships stay at sea on a landing: they stop in the last sea zone and the troops go on without them.
    const ashore = g.regions[next].kind !== 'sea' && present(FORCE.troops) > 0;
    const weatherBound = (atSea && it.seaCut >= 0.1) || slowBeach;
    // The formations go where their people went, carrying all they hold. Troops the ships could not
    // lift stay behind as a detachment; a landing's fleet stays in the last sea zone; a gift's
    // formations change hands.
    const limit = packLimit(weatherBound ? LIMIT.weather : LIMIT.order, it.id), keep: number[] = [];
    let moved = 0;
    for (const i of it.forms) {
      const arm = s.forms.arm[i];
      if ((arm === FORCE.ships && ashore) || (arm === FORCE.troops && liftShare <= 0)) continue;
      const held = part.get(i) ?? 1;
      if (arm === FORCE.troops && liftShare < 1) detach(g, s, i, (1 - liftShare) * held, limit, rx, held);
      moved += peopleOf(g, s, i) * held * (arm === FORCE.troops ? liftShare : 1);
      moves.push(i, next, taker);
      keep.push(i);
    }
    it.forms = keep;
    for (let f = 0; f < FORCE_KINDS; f++) it.carry[f] = f === FORCE.ships && ashore ? 0 : present(f) * (f === FORCE.troops ? liftShare : 1);
    for (let e = 0; e < it.kit.length; e++) it.kit[e] *= liftShare;
    it.at = reach;
    if (moved <= 0) {
      it.status = 'impossible';
      it.reason = 'nothing left to move';
      continue;
    }
    if (it.at >= it.path.length - 1 && (it.verb !== 'take' || s.holder[next] === it.owner)) it.status = 'arrived';
  }
}

/** Why a group's forces are gone, from where it stood and what cut it down on the way. */
function lostReason(g: Geography, it: Intent, supplied: number): string {
  const here = it.path[it.at];
  const what = it.at === 0 ? 'its forces were lost before they set off'
    : g.regions[here].kind === 'sea' ? 'its forces were sunk or lost at sea' : 'its forces were beaten back or lost';
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const why: string[] = [];
  if (it.liftCut >= 0.1) why.push(`its ships lifted only ${pct(1 - it.liftCut)} of the troops`);
  if (it.seaCut >= 0.1) why.push(`the seas kept ${pct(it.seaCut)} of those in port`);
  if (supplied < 0.5) why.push('it was short of food and fuel');
  if (!why.length) return what;
  const last = why.pop()!;
  return `${what}; ${why.length ? `${why.join(', ')} and ${last}` : last}`;
}

/**
 * Where forces of owners at war stand in the same region, each side loses a share of the other
 * side's strength per day, spread over its forces in proportion. Defenders of their own land fight
 * at a bonus. Sides are grouped by alliance with the region's holder.
 */
export function battleLaws(g: Geography, s: State, t: Tally, P: Params, report: DayReport, rx: Reactions, moves: Relocations) {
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
      if (fightingWeight(g, P, r, t.amount[c], t.amount[c + TALLY.sailors], t.amount[c + TALLY.airmen]) > 0) standing.push(o);
    }
    let pair = false;
    for (let i = 0; i < standing.length && !pair; i++) for (let j = i + 1; j < standing.length; j++) if (atWar(s, O, standing[i], standing[j])) { pair = true; break; }
    if (!pair) continue;
    let present = 0;
    for (let o = 0; o < O; o++) {
      str[o] = strengthOf(g, s, t, P, r, o);
      if (str[o] > 0) present++;
    }
    if (present < 2) continue;
    let fighting = false;
    for (let a = 0; a < O && !fighting; a++) for (let b = a + 1; b < O; b++) if (str[a] > 0 && str[b] > 0 && atWar(s, O, a, b)) { fighting = true; break; }
    if (!fighting) continue;
    // Defenders of their own ground fight at an advantage, more so in a dense city or in mountains.
    const holder = s.holder[r];
    if (holder >= 0) for (let o = 0; o < O; o++) if (str[o] > 0 && friendly(s, O, o, holder)) str[o] = strengthOf(g, s, t, P, r, o, true);
    // Formations that have fought before fight better.
    seasoned ??= seasonedAt(g, s);
    for (let o = 0; o < O; o++) if (str[o] > 0) str[o] *= 1 + P.veteranBonus * Math.min(1, seasoned[r * O + o] / P.veteranDays);
    const sides: number[] = [], fell: number[] = [];
    let losses = 0;
    for (let o = 0; o < O; o++) {
      if (str[o] <= 0) continue;
      let hostile = 0, worstEnemy = -1, worstStr = 0;
      for (let b = 0; b < O; b++) if (b !== o && str[b] > 0 && atWar(s, O, o, b)) {
        hostile += str[b];
        if (str[b] > worstStr) { worstStr = str[b]; worstEnemy = b; }
      }
      if (hostile <= 0) continue;
      sides.push(o);
      // Fleets fire missiles from their own magazines every day they fight, as far as those hold.
      if (g.regions[r].kind === 'sea') fire(g, s, o, fleetsAt(s, t, O, r, o), FORM.missiles, P.missilesPerSailor * forcesAt(t, O, r, o, TALLY.sailors), packLimit(LIMIT.enemy, worstEnemy), rx);
      const total = forceTotal(t, O, r, o);
      // A side worn down by its losses and still outmatched does not fight to the last man: it
      // falls back, losing some of its forces on the way, and with nowhere to go it surrenders.
      // Fresh enemy reserves behind the enemy's front counter-attack and pursue, so a beaten side
      // loses more falling back from a deep enemy than from one with nothing left to send.
      const forms = formsAt(t, O, r, o);
      if (t.readiness[r * O + o] < P.breakReadiness && str[o] < hostile) {
        const to = fallBack(g, s, t, r, o);
        let fresh = 0;
        for (let b = 0; b < O; b++) if (b !== o && str[b] > 0 && atWar(s, O, o, b)) fresh += depthOf(g, t, P, r, b);
        const beaten = fightingWeight(g, P, r, forcesAt(t, O, r, o, TALLY.troops), forcesAt(t, O, r, o, TALLY.sailors), forcesAt(t, O, r, o, TALLY.airmen));
        const retreatLoss = P.retreatLoss * Math.min(P.pursuitMax, 1 + fresh / Math.max(beaten, 1));
        fell.push(o);
        // The formations fall back whole, under their own names, abandoning kit at the rate they lose
        // people; a surrender gives everything up.
        rx.begin(LAW.battle, r, 1, packLimit(LIMIT.enemy, worstEnemy));
        lossTerms(g, s, forms, to >= 0 ? retreatLoss : 1, true, rx);
        if (to >= 0) for (const i of forms) moves.push(i, to, o);
        losses += to < 0 ? total : retreatLoss * total;
        continue;
      }
      const loss = Math.min(total, P.attrition * hostile);
      losses += loss;
      // Losses shake a force: readiness falls with the share of it lost today, and recovers in quiet.
      const shock = P.shock * (loss / Math.max(total, 1));
      for (const i of forms) s.forms.readiness[i] = Math.max(0, s.forms.readiness[i] - shock);
      // Every formation there loses its share; kit less where it is well protected, and all of it once nobody is left to man it.
      rx.begin(LAW.battle, r, loss, packLimit(LIMIT.enemy, worstEnemy));
      lossTerms(g, s, forms, 1 / total, loss >= total, rx);
    }
    report.battles.push({ region: r, sides, str: sides.map((o) => str[o]), fell, losses });
  }
}

/**
 * Air wings strike a target from their base each day. On enemy land part of the damage falls on
 * the enemy forces there and the rest on the place itself: its output capacity, its energy stocks,
 * its arms industry and the people killed as it is wrecked. Where no enemy forces stand, all of it
 * falls on the place; on friendly ground, all of it on the enemy forces and their kit. Enemy planes
 * and air defence in and next to the target defend: they cut the damage and the attacker loses a
 * share of the smaller air force. The day's report says whether a strike
 * hit anything. Off enemy land a wing aims at the forces its nation last saw (knowledge.ts), so it can
 * hit empty sea.
 */
export function strikeLaws(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], report: DayReport, rx: Reactions) {
  const O = g.owners.length;
  const air = new Float64Array(O), kitDefence = new Float64Array(O), batteries: number[][] = Array.from({ length: O }, () => []);
  const wrecking = new Map<number, number>();
  // Missile brigades and coastal batteries: army formations holding missiles, which join every strike their side flies within reach.
  const launchers: number[][] = Array.from({ length: O }, () => []);
  for (let i = 0; i < MAX_FORMATIONS; i++) if (s.forms.alive[i] && s.forms.arm[i] === FORCE.troops && s.amount[formCell(g, i, FORM.missiles)] > 0) launchers[s.forms.owner[i]].push(i);
  for (const it of intents) {
    if (it.verb !== 'strike' || it.status !== 'striking') continue;
    const base = it.path[0], target = it.path[1], o = it.owner, aim = it.site;
    const planes = Math.min(it.carry[FORCE.planes], forcesAt(t, O, base, o, TALLY.airmen));
    if (planes <= 0) { it.status = 'impossible'; it.reason = 'no planes left at the base'; continue; }
    const kmFrom = (r: number) => (aim >= 0 ? kmToPoint(g, r, g.sites[aim].lon, g.sites[aim].lat) : distanceKm(g, r, target));
    const km = kmFrom(base);
    if (km > P.airRangeKm) { it.status = 'impossible'; it.reason = 'the target is out of range'; continue; }
    const holder = s.holder[target];
    const enemyLand = holder >= 0 && atWar(s, O, o, holder);
    const enemies = aim >= 0 ? 0 : enemyForcesAt(g, s, t, target, o);
    if (aim >= 0 && !enemyLand) { it.status = 'impossible'; it.reason = 'its holder is no longer an enemy'; continue; }
    // A wing flies at what its nation last saw there, so a force that has slipped away is missed once:
    // the strike itself is a look, and the next day the wing stands down.
    if (aim < 0 && !enemyLand && believedEnemies({ geo: g, state: s }, t, o, target) <= 0) { it.status = 'impossible'; it.reason = 'no enemy seen there any more'; continue; }
    // A wing flies as many sorties as its region's air bases can launch.
    const sortie = planes * g.quality[o] * t.readiness[base * O + o] * (1 - P.sortieBase * (1 - regionShare(g, s, base, 'airbase')));
    if (sortie <= 0) continue;
    // Fighters defend with what they carry; surface-to-air kit defends as far as its own formations'
    // magazines hold interceptors for today's share of the strike.
    let fighters = 0, kitOnly = 0;
    air.fill(0);
    kitDefence.fill(0);
    for (const list of batteries) list.length = 0;
    const defendFrom = (r: number, w: number) => {
      for (let b = 0; b < O; b++) {
        if (!atWar(s, O, o, b)) continue;
        const kit = w * kitAt(t, O, r, b, EQUIP.airDefence) * KIT[EQUIP.airDefence].airCover.value * g.quality[b];
        air[b] += w * forcesAt(t, O, r, b, TALLY.airmen) * g.quality[b];
        kitDefence[b] += kit;
        if (kit > 0) for (const i of formsAt(t, O, r, b)) if (kitOf(g, s, i, EQUIP.airDefence) > 0) batteries[b].push(i);
      }
    };
    defendFrom(target, 1);
    for (let k = g.adjStart[target]; k < g.adjStart[target + 1]; k++) {
      const l = g.links[g.adjLink[k]];
      defendFrom(l.a === target ? l.b : l.a, 0.5);
    }
    for (let b = 0; b < O; b++) { fighters += air[b]; kitOnly += kitDefence[b]; }
    const why = packLimit(LIMIT.order, it.id), engaged = fighters + kitOnly;
    let defence = 0, defender = -1, most = 0;
    for (let b = 0; b < O; b++) {
      const kit = kitDefence[b] > 0 ? kitDefence[b] * fire(g, s, b, batteries[b], FORM.interceptors, (P.interceptorsPerSortie * sortie * kitDefence[b]) / engaged, packLimit(LIMIT.enemy, o), rx) : 0;
      const d = air[b] + kit;
      defence += d;
      if (d > most) { most = d; defender = b; }
    }
    // Stand-off missiles do most of the damage, fired from the magazines of the wings and of the
    // missile brigades within reach; without them the wing bombs what it can reach.
    const shooters = formsAt(t, O, base, o).filter((i) => s.forms.arm[i] === FORCE.planes);
    for (const i of launchers[o]) if (kmFrom(s.forms.region[i]) <= P.airRangeKm) shooters.push(i);
    const missiles = fire(g, s, o, shooters, FORM.missiles, P.missilesPerSortie * sortie, why, rx);
    const damage = P.strikePower * sortie * (sortie / (sortie + defence)) * (1 - P.missileShare * (1 - missiles));
    if (aim >= 0) {
      const hit = siteStrike(g, s, t, P, aim, damage, why, wrecking, rx);
      lossesToDefence(g, s, t, P, base, o, sortie, defence, defender, rx);
      report.strikes.push({ from: base, to: target, site: aim, owner: o, damage, hit });
      continue;
    }
    const onForces = enemies <= 0 ? 0 : enemyLand ? P.strikeOnForces : 1;
    let hit = false;
    if (onForces > 0) {
      hit = true;
      rx.begin(LAW.strike, target, damage * onForces, why);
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
    lossesToDefence(g, s, t, P, base, o, sortie, defence, defender, rx);
    report.strikes.push({ from: base, to: target, site: -1, owner: o, damage, hit });
  }
}

/** Where the target is defended, the attacker loses a share of the smaller air force: air people, and their aircraft with them. */
function lossesToDefence(g: Geography, s: State, t: Tally, P: Params, base: number, o: number, sortie: number, defence: number, defender: number, rx: Reactions) {
  const airmen = forcesAt(t, g.owners.length, base, o, TALLY.airmen);
  if (defence <= 0 || airmen <= 0) return;
  rx.begin(LAW.strike, base, P.airDefence * Math.min(sortie, defence), packLimit(LIMIT.enemy, defender));
  lossTerms(g, s, airUnits(s, t, g.owners.length, base, o), 1 / airmen, true, rx);
}

/** An owner's air formations standing in a region. */
const airUnits = (s: State, t: Tally, O: number, r: number, o: number) => formsAt(t, O, r, o).filter((i) => s.forms.arm[i] === FORCE.planes);

/**
 * A strike aimed at one site wrecks it in proportion to the damage that gets through, out of what
 * today's earlier strikes on it left (`wrecking` counts those). At an air base it also catches planes
 * of the base's holder on the ground, in the base's share of the region's airfields. Returns whether
 * anything was left to hit. A base another nation runs (a US base in Japan) holds that nation's planes.
 */
function siteStrike(g: Geography, s: State, t: Tally, P: Params, aim: number, damage: number, why: number, wrecking: Map<number, number>, rx: Reactions): boolean {
  // A site still being built loses work done instead of condition.
  const site = g.sites[aim], building = !isBuilt(g, s, site);
  const left = (building ? progress(g, s, site) : condition(g, s, aim)) - (wrecking.get(aim) ?? 0);
  if (left <= 0) return false;
  const wrecked = Math.min(left, damage / P.siteHardness);
  wrecking.set(aim, (wrecking.get(aim) ?? 0) + wrecked);
  rx.begin(LAW.strike, site.region, wrecked, why);
  rx.term(building ? buildCell(g, site.region, BUILD[site.kind as SiteBuildKind]) : siteCell(g, aim), -1);
  if (building) return true;
  const owner = site.operator >= 0 ? site.operator : s.holder[site.region];
  if (site.kind === 'airbase' && owner >= 0) lossTerms(g, s, airUnits(s, t, g.owners.length, site.region, owner), P.planesOnGround * (siteSize(g, s, site) / sizeIn(g, s, site.region, 'airbase')), true, rx);
  return true;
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

/** Where a beaten side retreats: the neighbouring region held by it or an ally with most of its own forces, free of enemies; -1 if none. */
export function fallBack(g: Geography, s: State, t: Tally, r: number, o: number): number {
  const O = g.owners.length;
  let best = -1, bestForces = -1;
  for (let k = g.adjStart[r]; k < g.adjStart[r + 1]; k++) {
    const l = g.links[g.adjLink[k]];
    const v = l.a === r ? l.b : l.a;
    const h = s.holder[v];
    const safe = g.regions[v].kind === 'sea'
      ? forcesAt(t, O, v, o, TALLY.sailors) > 0 && enemyHeld(g, s, t, v, o) === 0
      : h >= 0 && friendly(s, O, o, h) && enemyHeld(g, s, t, v, o) === 0;
    if (!safe) continue;
    const mine = forceTotal(t, O, v, o);
    if (mine > bestForces) { bestForces = mine; best = v; }
  }
  return best;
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
      if (forcesAt(t, O, r, b, TALLY.troops) > 0) str[b] = strengthOf(g, s, t, P, r, b);
      if (str[b] > 0 && (lead < 0 || str[b] > str[lead])) lead = b;
    }
    // The leading side pushes as one, from the furthest any of its members has got.
    let att = 0, held = 0;
    for (let b = 0; b < O; b++) {
      if (lead >= 0 && str[b] > 0 && friendly(s, O, lead, b)) {
        att += str[b];
        held = Math.max(held, push[row + b]);
        push[row + b] = 0;
      } else if (push[row + b] > 0) push[row + b] = Math.max(0, push[row + b] - P.coveredKmPerDay);
    }
    if (lead < 0) continue;
    let def = 0;
    for (let o = 0; o < O; o++) if (friendly(s, O, o, h)) def += strengthOf(g, s, t, P, r, o, true);
    const empty = def < P.captureRatio * att || def < P.holdFloor;
    const odds = Math.min(1, Math.max(0, (att / def - 1) / (P.assaultRatio - 1)));
    const rate = empty ? P.marchKmPerDay / P.hostileGround
      : att > def ? P.coveredKmPerDay + (P.breakthroughKmPerDay - P.coveredKmPerDay) * odds
      : -P.coveredKmPerDay * Math.min(1, def / att - 1);
    const depth = depthKm(g, r);
    push[row + lead] = Math.min(depth, Math.max(0, held + rate));
    if (push[row + lead] < depth) continue;
    push.fill(0, row, row + O);
    const order = intents.find((it) => it.owner === lead && it.path.includes(r))?.id ?? -1;
    changeHands(s, O, r, h, lead);
    report.captures.push({ region: r, from: h, to: lead, order });
  }
}

/** A region passes to a new holder, and the front between the two has moved today. */
function changeHands(s: State, O: number, r: number, from: number, to: number) {
  s.holder[r] = to;
  if (from >= 0) s.front[from * O + to] = s.front[to * O + from] = s.day;
}

/**
 * Each formation's readiness settles toward how well it was supplied today. Fleets settle lower as
 * their nation's naval bases are wrecked.
 */
export function readinessDrift(g: Geography, s: State, P: Params, supplied: Float64Array) {
  const O = g.owners.length, f = s.forms;
  const bases = new Float64Array(O), unused = new Int32Array(O);
  nationShares(g, s, 'navalbase', bases, unused);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i]) continue;
    const o = f.owner[i];
    let target = 0.9 * supplied[f.region[i] * O + o];
    if (f.arm[i] === FORCE.ships) target *= 1 - P.navalBaseNeed * (1 - bases[o]);
    f.readiness[i] += (target - f.readiness[i]) / P.readinessTauDays;
  }
}

/**
 * Troops a link can pass in a day. Over land: its roads and railways, and a trickle across country
 * along the border. Between land and sea: the ports on the land side, and the beaches along the
 * coast for a landing as far as the season's seas allow; harbours are sheltered. Between sea zones,
 * ships are not held up.
 */
