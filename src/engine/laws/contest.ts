import { type Params } from '../rules';
import { BUILD, COHORTS, EQUIP, FORCE, FORCE_KINDS, KIND, buildCell, cell, equipCell, forceCell, peopleIn, siteCell, type Geography, type SiteBuildKind, type State } from '../world';
import { EQUIP_LIST, KIT } from '../kit';
import { loadOf, type Intent } from '../orders';
import { MAX_FORMATIONS, TALLY, TALLY_KINDS, forceTotal, forcesAt, formationsAt, kitAt, split, type Tally } from '../formations';
import { LAW, LIMIT, packLimit, type Reactions } from '../reactions';
import type { DayReport } from '../report';
import { condition, effectivePorts, isBuilt, kmToPoint, nationShares, progress, regionShare, siteSize, sizeIn } from '../sites';
import { seaStateIn } from '../season';
import { ammoOf, atWar, depthOf, distanceKm, enemyForcesAt, enemyStrength, fightingWeight, fire, friendly, inNationAtWar, linkBetween, strengthOf, type GoodsDay } from './shared';
import { carryBeliefs } from '../beliefs';
import { believedEnemies } from '../knowledge';

/** An order carries what its formations hold where they stand today, after yesterday's losses and top-ups. */
function refreshLoad(s: State, it: Intent, here: number) {
  const f = s.forms;
  it.forms = it.forms.filter((i) => f.alive[i] && f.region[i] === here && f.owner[i] === it.owner);
  const load = loadOf(s, it.forms);
  for (let k = 0; k < FORCE_KINDS; k++) it.carry[k] = load.carry[k];
  for (const e of EQUIP_LIST) it.kit[e] = load.kit[e];
}

/**
 * The formations go where their people went. Troops the ships could not lift stay behind as a
 * detachment; a landing's fleet stays in the last sea zone; a gift's formations change hands.
 */
function moveForms(s: State, it: Intent, next: number, taker: number, liftShare: number, ashore: boolean) {
  const f = s.forms, keep: number[] = [];
  for (const i of it.forms) {
    if (f.arm[i] === FORCE.ships && ashore) continue;
    if (f.arm[i] === FORCE.troops && liftShare < 1) split(f, i, f.people[i] * (1 - liftShare));
    f.region[i] = next;
    f.owner[i] = taker;
    keep.push(i);
  }
  it.forms = keep;
}

/**
 * A move intent carries committed forces along its path one region at a time. It advances at
 * march speed through friendly land, sail speed at sea, and slowly while the next region is held
 * by an enemy whose forces are still there.
 */
export function moveLaws(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], rx: Reactions, supplied: Float64Array) {
  const O = g.owners.length;
  // Troops waiting on each link today: columns that share a road or a port share what it carries.
  const waiting = new Map<number, number>();
  const linkOf = (it: Intent) => (it.at < it.path.length - 1 ? linkBetween(g, it.path[it.at], it.path[it.at + 1]) : -1);
  for (const it of intents) {
    const l = it.status === 'moving' ? linkOf(it) : -1;
    if (l >= 0 && Number.isFinite(throughput(g, s, P, l))) waiting.set(l, (waiting.get(l) ?? 0) + it.carry[FORCE.troops]);
  }
  for (const it of intents) {
    if (it.status !== 'moving') continue;
    const here = it.path[it.at];
    refreshLoad(s, it, here);
    const present = (f: number) => Math.min(it.carry[f], s.amount[forceCell(g, here, it.owner, f as 0 | 1 | 2)]);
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
      g.quality[it.owner] * s.readiness[here * O + it.owner];
    const enemyHere = enemyStrength(g, s, t, P, here, it.owner);
    if (enemyHere > 0 && enemyHere >= P.pinShare * group) continue; // pinned: it fights where it stands
    const flying = it.carry[FORCE.troops] <= 0 && it.carry[FORCE.ships] <= 0;
    const speed = flying ? P.flyKmPerDay : atSea ? P.sailKmPerDay : P.marchKmPerDay;
    it.progressKm += speed;
    // The column streams through the link at its share of what the link carries; the tail must be
    // through before the group counts as across.
    const link = linkBetween(g, here, next), cap = link >= 0 ? throughput(g, s, P, link) : Infinity;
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
      if (troops > throughput(g, s, P, linkBetween(g, a, b))) break; // a column bigger than a day's passage queues again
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
    rx.begin(LAW.move, next, 1, packLimit(weatherBound ? LIMIT.weather : LIMIT.order, it.id));
    let moved = 0;
    for (let f = 0; f < FORCE_KINDS; f++) {
      const amount = f === FORCE.ships && ashore ? 0 : present(f) * (f === FORCE.troops ? liftShare : 1);
      it.carry[f] = amount;
      if (amount <= 0) continue;
      moved += amount;
      rx.term(forceCell(g, here, it.owner, f as 0 | 1 | 2), -amount);
      rx.term(forceCell(g, next, taker, f as 0 | 1 | 2), amount);
    }
    // Kit rides with its troops, through the same roads and on the same ships, and lands with them.
    for (const e of EQUIP_LIST) {
      const amount = it.carry[FORCE.troops] > 0 ? Math.min(it.kit[e], s.amount[equipCell(g, here, it.owner, e)]) * liftShare : 0;
      it.kit[e] = amount;
      if (amount <= 0) continue;
      rx.term(equipCell(g, here, it.owner, e), -amount);
      rx.term(equipCell(g, next, taker, e), amount);
    }
    moveForms(s, it, next, taker, liftShare, ashore);
    // Readiness travels with the force: merge by weight at arrival.
    const rFrom = here * O + it.owner, rTo = next * O + taker;
    const wTo = forceTotal(t, O, next, taker);
    if (moved + wTo > 0) s.readiness[rTo] = (s.readiness[rFrom] * moved + s.readiness[rTo] * wTo) / (moved + wTo);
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
export function battleLaws(g: Geography, s: State, t: Tally, P: Params, report: DayReport, rx: Reactions, day: GoodsDay) {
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
      // Fleets fire missiles every day they fight, as far as the nation has them.
      if (g.regions[r].kind === 'sea') fire(g, o, P.munitionsPerSailor * forcesAt(t, O, r, o, TALLY.sailors), packLimit(LIMIT.enemy, worstEnemy), day, rx);
      const total = forceTotal(t, O, r, o);
      // A side worn down by its losses and still outmatched does not fight to the last man: it
      // falls back, losing some of its forces on the way, and with nowhere to go it surrenders.
      // Fresh enemy reserves behind the enemy's front counter-attack and pursue, so a beaten side
      // loses more falling back from a deep enemy than from one with nothing left to send.
      const ready = r * O + o;
      if (s.readiness[ready] < P.breakReadiness && str[o] < hostile) {
        const to = fallBack(g, s, t, r, o);
        let fresh = 0;
        for (let b = 0; b < O; b++) if (b !== o && str[b] > 0 && atWar(s, O, o, b)) fresh += depthOf(g, t, P, r, b);
        const beaten = fightingWeight(g, P, r, forcesAt(t, O, r, o, TALLY.troops), forcesAt(t, O, r, o, TALLY.sailors), forcesAt(t, O, r, o, TALLY.airmen));
        const retreatLoss = P.retreatLoss * Math.min(P.pursuitMax, 1 + fresh / Math.max(beaten, 1));
        fell.push(o);
        // The formations fall back whole, under their own names.
        if (to >= 0) for (const i of formationsAt(s.forms, r, o)) s.forms.region[i] = to;
        rx.begin(LAW.battle, r, 1, packLimit(LIMIT.enemy, worstEnemy));
        for (let f = 0; f < FORCE_KINDS; f++) {
          const c = forceCell(g, r, o, f as 0 | 1 | 2);
          if (s.amount[c] <= 0) continue;
          rx.term(c, -s.amount[c]);
          if (to >= 0) rx.term(forceCell(g, to, o, f as 0 | 1 | 2), (1 - retreatLoss) * s.amount[c]);
        }
        // Kit falls back with its crews and is abandoned at the same rate; a surrender gives it all up.
        for (const e of EQUIP_LIST) {
          const c = equipCell(g, r, o, e);
          if (s.amount[c] <= 0) continue;
          rx.term(c, -s.amount[c]);
          if (to >= 0) rx.term(equipCell(g, to, o, e), (1 - retreatLoss) * s.amount[c]);
        }
        losses += to < 0 ? total : retreatLoss * total;
        continue;
      }
      const loss = Math.min(total, P.attrition * hostile);
      losses += loss;
      // Losses shake a force: readiness falls with the share of it lost today, and recovers in quiet.
      s.readiness[ready] = Math.max(0, s.readiness[ready] - P.shock * (loss / Math.max(total, 1)));
      rx.begin(LAW.battle, r, loss, packLimit(LIMIT.enemy, worstEnemy));
      for (let f = 0; f < FORCE_KINDS; f++) {
        const c = forceCell(g, r, o, f as 0 | 1 | 2);
        if (s.amount[c] > 0) rx.term(c, -s.amount[c] / total);
      }
      // Kit is destroyed with its formation, less where it is well protected, and all of it once nobody is left to man it.
      for (const e of EQUIP_LIST) {
        const c = equipCell(g, r, o, e);
        if (s.amount[c] > 0) rx.term(c, (-s.amount[c] * (loss >= total ? 1 : 1 - KIT[e].protection.value)) / total);
      }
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
export function strikeLaws(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], report: DayReport, rx: Reactions, day: GoodsDay) {
  const O = g.owners.length;
  const kitDefence = new Float64Array(O);
  const wrecking = new Map<number, number>();
  for (const it of intents) {
    if (it.verb !== 'strike' || it.status !== 'striking') continue;
    const base = it.path[0], target = it.path[1], o = it.owner, aim = it.site;
    const planes = Math.min(it.carry[FORCE.planes], s.amount[forceCell(g, base, o, FORCE.planes)]);
    if (planes <= 0) { it.status = 'impossible'; it.reason = 'no planes left at the base'; continue; }
    const km = aim >= 0 ? kmToPoint(g, base, g.sites[aim].lon, g.sites[aim].lat) : distanceKm(g, base, target);
    if (km > P.airRangeKm) { it.status = 'impossible'; it.reason = 'the target is out of range'; continue; }
    const holder = s.holder[target];
    const enemyLand = holder >= 0 && atWar(s, O, o, holder);
    const enemies = aim >= 0 ? 0 : enemyForcesAt(g, s, t, target, o);
    if (aim >= 0 && !enemyLand) { it.status = 'impossible'; it.reason = 'its holder is no longer an enemy'; continue; }
    // A wing flies at what its nation last saw there, so a force that has slipped away is missed once:
    // the strike itself is a look, and the next day the wing stands down.
    if (aim < 0 && !enemyLand && believedEnemies({ geo: g, state: s }, t, o, target) <= 0) { it.status = 'impossible'; it.reason = 'no enemy seen there any more'; continue; }
    // A wing flies as many sorties as its region's air bases can launch.
    const sortie = planes * g.quality[o] * s.readiness[base * O + o] * (1 - P.sortieBase * (1 - regionShare(g, s, base, 'airbase')));
    if (sortie <= 0) continue;
    // Fighters defend with what they carry; surface-to-air kit defends as far as its nation has munitions.
    let defence = 0, defender = -1, most = 0, kitOnly = 0, fighters = 0;
    kitDefence.fill(0);
    const defendFrom = (r: number, w: number) => {
      for (let b = 0; b < O; b++) {
        if (!atWar(s, O, o, b)) continue;
        const kit = w * kitAt(t, O, r, b, EQUIP.airDefence) * KIT[EQUIP.airDefence].airCover.value * g.quality[b];
        const air = w * forcesAt(t, O, r, b, TALLY.airmen) * g.quality[b];
        const d = air + kit * ammoOf(g, s, b);
        fighters += air;
        kitDefence[b] += kit;
        kitOnly += kit;
        defence += d;
        if (d > most) { most = d; defender = b; }
      }
    };
    defendFrom(target, 1);
    for (let k = g.adjStart[target]; k < g.adjStart[target + 1]; k++) {
      const l = g.links[g.adjLink[k]];
      defendFrom(l.a === target ? l.b : l.a, 0.5);
    }
    const why = packLimit(LIMIT.order, it.id);
    // Stand-off missiles do most of the damage; without them the wing bombs what it can reach.
    const damage = P.strikePower * sortie * (sortie / (sortie + defence)) * (1 - P.missileShare * (1 - ammoOf(g, s, o)));
    fire(g, o, P.munitionsPerSortie * sortie, why, day, rx);
    // Each defender fires munitions at the share of the strike its surface-to-air kit takes on.
    const engaged = fighters + kitOnly;
    for (let b = 0; b < O; b++) if (kitDefence[b] > 0) fire(g, b, (P.interceptPerSortie * sortie * kitDefence[b]) / engaged, packLimit(LIMIT.enemy, o), day, rx);
    if (aim >= 0) {
      const hit = siteStrike(g, s, P, aim, damage, why, wrecking, rx);
      lossesToDefence(g, P, base, o, sortie, defence, defender, rx);
      report.strikes.push({ from: base, to: target, site: aim, owner: o, damage, hit });
      continue;
    }
    const onForces = enemies <= 0 ? 0 : enemyLand ? P.strikeOnForces : 1;
    let hit = false;
    if (onForces > 0) {
      hit = true;
      rx.begin(LAW.strike, target, damage * onForces, why);
      for (let b = 0; b < O; b++) {
        if (!atWar(s, O, o, b)) continue;
        for (let f = 0; f < FORCE_KINDS; f++) {
          const c = forceCell(g, target, b, f as 0 | 1 | 2);
          if (s.amount[c] > 0) rx.term(c, -s.amount[c] / enemies);
        }
        for (const e of EQUIP_LIST) {
          const c = equipCell(g, target, b, e);
          if (s.amount[c] > 0) rx.term(c, (-s.amount[c] * (1 - KIT[e].protection.value)) / enemies);
        }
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
    lossesToDefence(g, P, base, o, sortie, defence, defender, rx);
    report.strikes.push({ from: base, to: target, site: -1, owner: o, damage, hit });
  }
}

/** Where the target is defended, the attacker loses a share of the smaller air force. */
function lossesToDefence(g: Geography, P: Params, base: number, o: number, sortie: number, defence: number, defender: number, rx: Reactions) {
  if (defence <= 0) return;
  rx.begin(LAW.strike, base, P.airDefence * Math.min(sortie, defence), packLimit(LIMIT.enemy, defender));
  rx.term(forceCell(g, base, o, FORCE.planes), -1);
}

/**
 * A strike aimed at one site wrecks it in proportion to the damage that gets through, out of what
 * today's earlier strikes on it left (`wrecking` counts those). At an air base it also catches planes
 * of the base's holder on the ground, in the base's share of the region's airfields. Returns whether
 * anything was left to hit. A base another nation runs (a US base in Japan) holds that nation's planes.
 */
function siteStrike(g: Geography, s: State, P: Params, aim: number, damage: number, why: number, wrecking: Map<number, number>, rx: Reactions): boolean {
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
  if (site.kind === 'airbase' && owner >= 0) {
    const planes = forceCell(g, site.region, owner, FORCE.planes);
    if (s.amount[planes] > 0) rx.term(planes, -P.planesOnGround * (siteSize(g, s, site) / sizeIn(g, s, site.region, 'airbase')) * s.amount[planes]);
  }
  return true;
}

/** Per region and owner, the days of battle its formations have lived through, weighted by their people. */
function seasonedAt(g: Geography, s: State): Float64Array {
  const f = s.forms, O = g.owners.length, out = new Float64Array(g.regions.length * O), people = new Float64Array(out.length);
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i]) continue;
    const k = f.region[i] * O + f.owner[i];
    out[k] += f.seasoned[i] * f.people[i];
    people[k] += f.people[i];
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
 * A land region changes hands when the holder's side has almost nothing left there and an enemy
 * does. The new holder is the strongest enemy present; the cause is that enemy's move order.
 */
export function captures(g: Geography, s: State, t: Tally, P: Params, intents: Intent[], report: DayReport) {
  const O = g.owners.length;
  // Only an enemy takes ground: with no war anywhere, nothing changes hands.
  let war = false;
  for (let o = 0; o < O && !war; o++) war = inNationAtWar(s, O, o);
  if (!war) return;
  for (const b of report.battles) {
    const r = b.region;
    if (g.regions[r].kind !== 'land') continue;
    const holder = s.holder[r];
    let defend = 0, bestEnemy = -1, bestStr = 0;
    for (let o = 0; o < O; o++) {
      const st = strengthOf(g, s, t, P, r, o);
      if (st <= 0) continue;
      if (holder >= 0 && friendly(s, O, o, holder)) defend += st;
      else if (holder < 0 || atWar(s, O, o, holder)) if (st > bestStr) { bestStr = st; bestEnemy = o; }
    }
    // Only troops take ground; ships and planes can beat its defenders but not hold it.
    if (bestEnemy >= 0 && defend < P.captureRatio * bestStr && forcesAt(t, O, r, bestEnemy, TALLY.troops) > 0) {
      const order = intents.find((it) => it.owner === bestEnemy && it.path.includes(r))?.id ?? -1;
      changeHands(s, O, r, holder, bestEnemy);
      report.captures.push({ region: r, from: holder, to: bestEnemy, order });
    }
  }
  // A region its holder's side has left empty falls to the enemy with most troops standing in it:
  // an army walking in, or the occupied people's own fighters rising.
  for (let r = 0; r < g.regions.length; r++) {
    const holder = s.holder[r];
    if (g.regions[r].kind !== 'land' || holder < 0) continue;
    let defenders = 0, taker = -1, best = 0;
    for (let o = 0; o < O; o++) {
      const f = forceTotal(t, O, r, o);
      if (f <= 0) continue;
      const troops = forcesAt(t, O, r, o, TALLY.troops);
      if (friendly(s, O, o, holder)) defenders += f;
      else if (atWar(s, O, o, holder) && troops > best) { best = troops; taker = o; }
    }
    if (taker < 0 || defenders > 0) continue;
    const order = intents.find((it) => it.owner === taker && it.path[it.at] === r)?.id ?? -1;
    changeHands(s, O, r, holder, taker);
    report.captures.push({ region: r, from: holder, to: taker, order });
  }
}

/** A region passes to a new holder, and the front between the two has moved today. */
function changeHands(s: State, O: number, r: number, from: number, to: number) {
  s.holder[r] = to;
  if (from >= 0) s.front[from * O + to] = s.front[to * O + from] = s.day;
}

/**
 * Readiness settles toward how well each force was supplied today. Ships settle lower as their
 * nation's naval bases are wrecked, in the share of the group that is ships.
 */
export function readinessDrift(g: Geography, s: State, t: Tally, P: Params, supplied: Float64Array) {
  const O = g.owners.length;
  const bases = new Float64Array(O), unused = new Int32Array(O);
  nationShares(g, s, 'navalbase', bases, unused);
  const amount = t.amount, readiness = t.readiness;
  const need = P.navalBaseNeed, tau = P.readinessTauDays;
  for (let i = 0; i < readiness.length; i += O) {
    for (let o = 0; o < O; o++) {
      const j = i + o;
      let target = 0.9 * supplied[j];
      if (bases[o] < 1) {
        const c = j * TALLY_KINDS, ships = amount[c + TALLY.sailors];
        if (ships > 0) target *= 1 - need * (1 - bases[o]) * ships / (amount[c] + ships + amount[c + TALLY.airmen]);
      }
      readiness[j] += (target - readiness[j]) / tau;
    }
  }
}

/**
 * Troops a link can pass in a day. Over land: its roads and railways, and a trickle across country
 * along the border. Between land and sea: the ports on the land side, and the beaches along the
 * coast for a landing as far as the season's seas allow; harbours are sheltered. Between sea zones,
 * ships are not held up.
 */
export function throughput(g: Geography, s: State, P: Params, l: number): number {
  const link = g.links[l];
  if (link.kind === 'land') return P.roadPerDay * link.roads + P.railPerDay * link.rails + P.offRoadPerKm * link.borderKm;
  if (link.kind === 'coast') {
    const land = g.regions[link.a].kind === 'sea' ? link.b : link.a;
    const sea = land === link.a ? link.b : link.a;
    return P.portPerDay * effectivePorts(g, s, land) + P.beachPerKm * link.borderKm * seaStateIn(g, sea, s.day).share;
  }
  return Infinity;
}

function hopKm(g: Geography, a: number, b: number): number {
  const link = linkBetween(g, a, b);
  return link >= 0 ? g.links[link].km : 100;
}
