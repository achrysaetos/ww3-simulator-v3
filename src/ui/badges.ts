// Formations: what the player can see of every nation's forces, merged by screen distance, cut to
// the ones that matter at this zoom and pushed apart. Each is a framed token with its kit inside.

import { FADE_DAYS, LOOK, believed, lastLook, type Look } from '../engine/knowledge';
import { EQUIP, FORCE, STANCE, type Geography, type World } from '../engine/world';
import { MAX_FORMATIONS, NAMING, firesSalvos, flies, formationName, isForming, formationParent, kitOf as kitHeld, peopleOf, unitCount, type Tally } from '../engine/formations';
import { POSTURES, type PostureName } from '../engine/postures';
import { coastsOf } from '../engine/laws/shared';
import { INK, OWNER_INK, SANS, fmt } from './paint';
import { kitPath, type Kit } from './kit';
import type { Convoy } from './motion';
import type { Commands } from './commands';

export type BadgeArm = 'army' | 'fleet' | 'air';
export const ARMS: readonly BadgeArm[] = ['army', 'fleet', 'air'];
export const ARM_FORCE: Record<BadgeArm, 0 | 1 | 2> = { army: FORCE.troops, fleet: FORCE.ships, air: FORCE.planes };

export interface View { k: number; tx: number; ty: number }

export interface Group {
  owner: number;
  /** Troops march, ships sail and planes fly. They are drawn and dragged apart. */
  arm: BadgeArm;
  regions: number[];
  total: number;
  /** How the player knows it: the worst look over its regions, and the oldest look's age in days (0 for its own). */
  how: Look;
  age: number;
  /** World position (force-weighted centre), then its screen position and radius in pixels. */
  x: number;
  y: number;
  sx: number;
  sy: number;
  radius: number;
  /** Set for a group on the move: drawn where it is along its path, never merged. */
  moving?: Convoy;
  /** The command whose forces it gathers (all of them zoomed out, its garrisons behind the lines in between), else -1. */
  command: number;
  /** The formations it is made of, for the player's own and its allies'; none for forces known only by sightings. */
  forms: number[];
  /** What it is called: a formation's name, the command its formations share, or '' for forces known only by sightings. */
  name: string;
  /** The kit drawn on its token, and its size mark (XXX a corps or group army, XX a division, X a brigade), '' for fleets and air wings. */
  kit: Kit;
  echelon: string;
  /**
   * The posture its token shows: for the player's own and its allies', the one most of its people stand
   * on; for another nation's, an active posture (counter, patrol, support) where most of its people
   * stand on one and the player watches every district it covers today; else null.
   */
  posture: PostureName | null;
  /** Set for a battalion still taking in its reservists, drawn on its own and always named. */
  forming?: true;
}

/** What a battalion called up today, before its first reservists report, weighs in placing its token. */
const FORMING_WEIGHT = 1e-6;

/** A token's frame in pixels at scale 1; its radius is half its width. */
export const TOKEN_W = 38;
export const TOKEN_H = 22;

/** Forces of one owner and arm closer than this on screen share a badge. */
const MERGE_PX = 90;
/** Formations of one command (a group army, a corps) closer than this share its badge, above CLOSE_K. */
const PARENT_PX = 170;
/** From this scale up each formation has a badge of its own. */
export const CLOSE_K = 240;
/** Personnel below which a formation is not drawn at the strait zoom; zoomed out the bar rises. */
const MIN_SHOWN: Record<BadgeArm, number> = { army: 6000, fleet: 3000, air: 2500 };
/** People one of a token's counted units weighs like on the map: an aircraft like a Chinese wing's 196 members per plane (measured, orbat.json). */
const AS_PEOPLE: Record<BadgeArm, number> = { army: 1, fleet: 1, air: 196 };
const LABEL_PX = 10;
const SPREAD_ROUNDS = 8;
/** Below this scale a nation's forces at home are drawn one mark per command and arm, at its headquarters. */
export const THEATRE_K = 45;
/** Below this scale a nation keeps its garrisons behind the lines in one mark per command and arm. */
const RESERVE_K = 100;
/** Where a command's fleet and air wing sit beside its army, in units of the army's radius. */
const ARM_SLOT: Record<BadgeArm, readonly [number, number]> = { army: [0, 0], fleet: [1.25, 0.55], air: [-1.25, 0.55] };

interface Seed { group: Group; sx: number; sy: number; active: number }

/** Per arm, per region: the world point its forces gather at (air wings at an air base, fleets at a naval base or port). */
export type Anchors = Partial<Record<BadgeArm, readonly ((readonly [number, number]) | undefined)[]>>;
/** How far, in world units, a district's forces will be drawn away from its centre to reach a base. */
const ANCHOR_REACH = 0.9;

/** Each land region's anchor: the first of `bases` (best first) inside it, else the nearest one in reach. */
export function anchorsFor(g: Geography, centre: readonly [number, number][], bases: readonly { region: number; x: number; y: number }[]): ((readonly [number, number]) | undefined)[] {
  return centre.map(([x, y], r) => {
    if (g.regions[r].kind !== 'land') return undefined;
    const own = bases.find((b) => b.region === r);
    if (own) return [own.x, own.y] as const;
    let best: (readonly [number, number]) | undefined, bd = ANCHOR_REACH;
    for (const b of bases) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bd) { bd = d; best = [b.x, b.y]; }
    }
    return best;
  });
}

/**
 * The formations the player knows of: its own and its allies' as they are, and everyone else's where
 * and as its nation last saw them, which may be days old and somewhere they have since left.
 */
export function groupForces(w: World, t: Tally, player: number, seen: Uint8Array, centre: readonly [number, number][], v: View, cmds: Commands, anchors: Anchors = {}, moving: readonly Convoy[] = []): Group[] {
  const g = w.geo, s = w.state, O = g.owners.length, R = g.regions.length;
  const theatre = v.k < THEATRE_K;
  const reserve = v.k < RESERVE_K;
  // Behind the lines: inland ground whose neighbours all have the same holder, so no front touches it.
  const rear = new Uint8Array(R);
  if (reserve) {
    for (let r = 0; r < R; r++) {
      if (!cmds.inland[r]) continue;
      let calm = 1;
      for (let k = g.adjStart[r]; k < g.adjStart[r + 1] && calm; k++) {
        const l = g.links[g.adjLink[k]];
        if (s.holder[l.a === r ? l.b : l.a] !== s.holder[r]) calm = 0;
      }
      rear[r] = calm;
    }
  }
  const exact = (o: number) => player < 0 || o === player || s.stance[player * O + o] === STANCE.ally;
  // A battalion raised by order stands apart from its command, as its own small token, forming and after.
  const apart = (i: number) => isForming(s, i) || f.naming[i] === NAMING.raised;
  // Forces on the move are drawn where they travel, so they leave the badge of the region they are counted in.
  const away = new Map<string, number>();
  for (const c of moving) {
    for (const arm of ARMS) {
      const key = `${c.here},${c.owner},${arm}`;
      away.set(key, (away.get(key) ?? 0) + c.carry[ARM_FORCE[arm]]);
    }
  }
  // Biggest forces seed badges first; a smaller one joins the nearest seed of its owner and arm in
  // reach, so badges never split along an arbitrary grid line.
  const parts: { r: number; o: number; arm: BadgeArm; total: number; sx: number; sy: number; how: Look; age: number; command: number; form: number; parent: string; active: number }[] = [];
  // The player's own and its allies' forces are their formations, those not on the move.
  const f = s.forms, close = v.k >= CLOSE_K, carried = new Set(moving.flatMap((c) => c.forms));
  const formsAt = new Map<number, number[]>();
  for (let i = 0; i < MAX_FORMATIONS; i++) {
    if (!f.alive[i] || carried.has(i)) continue;
    const key = f.region[i] * O + f.owner[i];
    (formsAt.get(key) ?? formsAt.set(key, []).get(key)!).push(i);
  }
  for (const r of g.regions) {
    const [x, y] = centre[r.id];
    const sx = x * v.k + v.tx, sy = y * v.k + v.ty;
    const offscreen = sx < -MERGE_PX || sy < -MERGE_PX || sx > innerWidth + MERGE_PX || sy > innerHeight + MERGE_PX;
    if (offscreen && !theatre) continue;
    const look = lastLook(w, player, r.id), live = seen[r.id] >= LOOK.watched;
    for (let o = 0; o < O; o++) {
      const known = exact(o);
      if (!known && look.how === LOOK.none) continue;
      const command = () => (theatre || (rear[r.id] && s.holder[r.id] === o) ? cmds.of[o * R + r.id] : -1);
      if (known) {
        for (const i of formsAt.get(r.id * O + o) ?? []) {
          const c = apart(i) ? -1 : command();
          if (offscreen && c < 0) continue;
          // A carrier group shows twice: its fleet, and the air wing it flies.
          for (const arm of f.arm[i] === FORCE.ships && flies(s, i) ? (['fleet', 'air'] as const) : [ARMS[f.arm[i]]]) {
            const [ax, ay] = anchors[arm]?.[r.id] ?? [x, y];
            parts.push({ r: r.id, o, arm, total: Math.max(unitCount(g, s, i, ARM_FORCE[arm]), isForming(s, i) ? FORMING_WEIGHT : 0), sx: ax * v.k + v.tx, sy: ay * v.k + v.ty, how: LOOK.own, age: 0, command: c, form: i, parent: formationParent(g, f, i), active: 0 });
          }
        }
        continue;
      }
      for (const arm of ARMS) {
        // Most regions hold none of most owners' forces: those are passed over before a key is built.
        const here = believed(w, t, player, r.id, o, ARM_FORCE[arm]);
        if (here < 1) continue;
        // A convoy is drawn apart where the player watches it; elsewhere the sighting already left it out or never saw it go.
        const gone = live ? (away.get(`${r.id},${o},${arm}`) ?? 0) : 0;
        const total = here - gone;
        if (total < 1) continue;
        // Zoomed out, forces at home join their command; in between, so do garrisons behind the lines.
        const c = command();
        if (offscreen && c < 0) continue;
        const [ax, ay] = anchors[arm]?.[r.id] ?? [x, y];
        // What a watched district shows of how its forces stand: the people of its formations on an active posture. Unwatched, none.
        let active = 0;
        if (live) for (const i of formsAt.get(r.id * O + o) ?? []) if (f.arm[i] === ARM_FORCE[arm] && f.posture[i] === 1) active += unitCount(g, s, i);
        parts.push({ r: r.id, o, arm, total, sx: ax * v.k + v.tx, sy: ay * v.k + v.ty, how: look.how, age: s.day - look.day, command: c, form: -1, parent: '', active: live ? active : -Infinity });
      }
    }
  }
  parts.sort((a, b) => b.total - a.total || a.r - b.r);
  const seeds = new Map<string, Seed[]>();
  for (const p of parts) {
    // Forces gathered by command share its one mark. Close in, each formation is its own; further out a
    // command's formations gather, and the rest join the nearest seed in reach.
    const key = p.command >= 0 ? `c${p.command},${p.arm}` : p.form >= 0 && (close || apart(p.form)) ? `f${p.form}` : p.parent ? `p${p.o},${p.arm},${p.parent}` : `${p.o},${p.arm}`;
    const list = seeds.get(key) ?? [];
    let near: Seed | undefined = p.command >= 0 ? list[0] : undefined, best = p.parent ? PARENT_PX : MERGE_PX;
    if (p.command < 0) {
      for (const sd of list) {
        const d = Math.hypot(sd.sx - p.sx, sd.sy - p.sy);
        if (d < best) { best = d; near = sd; }
      }
    }
    if (!near) {
      near = { group: { owner: p.o, arm: p.arm, regions: [], total: 0, how: LOOK.own, age: 0, x: 0, y: 0, sx: 0, sy: 0, radius: 0, command: p.command, forms: [], name: '', kit: 'tank', echelon: '', posture: null }, sx: p.sx, sy: p.sy, active: 0 };
      list.push(near);
      seeds.set(key, list);
    }
    const gr = near.group;
    if (!gr.regions.includes(p.r)) gr.regions.push(p.r);
    if (p.form >= 0) gr.forms.push(p.form);
    gr.how = Math.min(gr.how, p.how) as Look;
    gr.age = Math.max(gr.age, p.age);
    gr.sx += p.sx * p.total;
    gr.sy += p.sy * p.total;
    gr.total += p.total;
    near.active += p.active;
  }
  const groups = [...seeds.values()].flat().map((sd) => {
    sd.group.posture = sd.group.forms.length ? postureOfGroup(w, sd.group) : sd.active * 2 > sd.group.total ? POSTURES[ARM_FORCE[sd.group.arm]][1] : null;
    return sd.group;
  });
  // Below the strait view, columns of one owner and arm marching close together share one mark, drawn at the biggest of them.
  const columns: Group[] = [];
  const byTotal = [...moving].sort((a, b) => b.carry[ARM_FORCE[b.arm]] - a.carry[ARM_FORCE[a.arm]]);
  for (const c of byTotal) {
    const total = c.carry[ARM_FORCE[c.arm]];
    if (!seen[c.here] || total < 1) continue;
    const sx = c.x * v.k + v.tx, sy = c.y * v.k + v.ty;
    const lead = reserve ? columns.find((gr) => gr.owner === c.owner && gr.arm === c.arm && Math.hypot(gr.moving!.x * v.k + v.tx - sx, gr.moving!.y * v.k + v.ty - sy) < MERGE_PX) : undefined;
    if (lead) {
      lead.total += total;
      lead.regions.push(c.here);
      lead.how = Math.min(lead.how, seen[c.here]) as Look;
      if (exact(c.owner)) lead.forms.push(...c.forms);
      continue;
    }
    columns.push({ owner: c.owner, arm: c.arm, regions: [c.here], total, how: seen[c.here] as Look, age: 0, x: 0, y: 0, sx, sy, radius: 0, moving: c, command: -1, forms: exact(c.owner) ? [...c.forms] : [], name: '', kit: 'tank', echelon: '', posture: null });
  }
  for (const gr of columns) if (gr.forms.length) gr.posture = postureOfGroup(w, gr);
  for (const gr of columns) {
    gr.sx *= gr.total;
    gr.sy *= gr.total;
  }
  groups.push(...columns);
  // Only formations that matter at this zoom are drawn; small garrisons stay in their district's panel.
  // A column the player ordered always shows while it travels, and so does a foreign force in the player's waters.
  const zoomFactor = v.k < 60 ? 3 : close ? 0.1 : 1, coasts = coastsOf(g);
  const intruding = (gr: Group) => player >= 0 && gr.owner !== player && gr.regions.some((r) => coasts[r].includes(player) && s.pressedDay[r * O + gr.owner] >= s.day - 1);
  for (const gr of groups) if (gr.forms.length === 1 && isForming(s, gr.forms[0])) gr.forming = true;
  const formations = groups.filter((gr) => gr.total * AS_PEOPLE[gr.arm] >= MIN_SHOWN[gr.arm] * zoomFactor * (gr.moving ? 0.25 : 1) || (gr.moving?.will && gr.owner === player) || (gr.owner === player && gr.forms.length === 1 && apart(gr.forms[0])) || intruding(gr));
  // Formations too small to draw join a drawn token of their owner and arm in the same district, so a
  // drag of that token sends every force of its kind there, as an order for the district does.
  const shown = new Set(formations);
  for (const gr of groups) {
    if (shown.has(gr) || gr.moving || !gr.forms.length) continue;
    const into = formations.find((x) => !x.moving && x.owner === gr.owner && x.arm === gr.arm && !(x.forms.length === 1 && apart(x.forms[0])) && x.regions.some((r) => gr.regions.includes(r)));
    if (!into) continue;
    into.forms.push(...gr.forms);
    for (const r of gr.regions) if (!into.regions.includes(r)) into.regions.push(r);
    into.total += gr.total;
    into.sx += gr.sx;
    into.sy += gr.sy;
  }
  for (const gr of formations) {
    gr.name = groupName(w, gr, cmds);
    gr.kit = kitOf(w, gr);
    gr.echelon = echelonOf(gr.arm, gr.name, gr.total);
    gr.sx /= gr.total;
    gr.sy /= gr.total;
    gr.radius = tokenScale(gr.total * AS_PEOPLE[gr.arm]) * (gr.moving ? 0.85 : 1) * TOKEN_W / 2;
  }
  // A command's army sits on its headquarters, sized by its strength, with its fleet and air wing tucked beside it.
  const armyOf = new Map(formations.filter((gr) => gr.command >= 0 && gr.arm === 'army').map((gr) => [gr.command, gr]));
  for (const gr of formations) {
    if (gr.command < 0 || !theatre) continue;
    gr.echelon = echelonOf(gr.arm, gr.name, Math.max(gr.total, 25000));
    gr.radius = (gr.arm === 'army' ? 1.1 : 0.7) * TOKEN_W / 2;
    const [hx, hy] = cmds.hq[gr.command], ar = armyOf.get(gr.command)?.radius ?? 0, [dx, dy] = ARM_SLOT[gr.arm];
    gr.sx = hx * v.k + v.tx + dx * (ar + gr.radius) * 0.8;
    gr.sy = hy * v.k + v.ty + dy * (ar + gr.radius) * 0.8;
  }
  spread(formations);
  for (const gr of formations) {
    gr.x = (gr.sx - v.tx) / v.k;
    gr.y = (gr.sy - v.ty) / v.k;
  }
  return formations;
}

/**
 * One formation's name; the service its formations all belong to, at the district of the biggest
 * (every parent in the order of battle is a whole service, so the service alone names several tokens
 * alike); or, for several, the biggest and how many more.
 */
function groupName(w: World, gr: Group, cmds: Commands): string {
  const g = w.geo, f = w.state.forms;
  if (gr.command >= 0) return cmds.name[gr.command];
  if (!gr.forms.length) return '';
  if (gr.forms.length === 1 && gr.arm === 'air' && f.arm[gr.forms[0]] === FORCE.ships) return wingName(formationName(g, f, gr.forms[0]));
  if (gr.forming) return `Forming ${fmt(peopleOf(g, w.state, gr.forms[0]))} of ${fmt(f.full[gr.forms[0]])}`;
  if (gr.forms.length === 1) return formationName(g, f, gr.forms[0]);
  const big = [...gr.forms].sort((a, b) => peopleOf(g, w.state, b) - peopleOf(g, w.state, a))[0];
  const parent = formationParent(g, f, big);
  // Named for the service most of its people belong to: a small unit of another beside them does not rename it.
  const of = (pick: (i: number) => boolean) => gr.forms.reduce((n, i) => n + (pick(i) ? peopleOf(g, w.state, i) : 0), 0);
  if (parent && of((i) => formationParent(g, f, i) === parent) * 2 > of(() => true)) return `${parent} at ${g.regions[f.region[big]].name}`;
  return `${formationName(g, f, big)} and ${gr.forms.length - 1} more`;
}

/** A carrier's air wing, named from its group's: "CVW-2 from the Carl Vinson" for "Carrier Strike Group 1 (Carl Vinson, CVW-2)". */
function wingName(group: string): string {
  const m = /\(([^,()]+), ([^()]+)\)$/.exec(group);
  return m ? `${m[2]} from the ${m[1]}` : `${group} air wing`;
}

/** A token's scale: 0.75 for a battalion-sized force, 1 for a brigade of 5,000, growing with the log of strength to 1.15. */
function tokenScale(total: number): number {
  return Math.min(1.15, Math.max(0.75, 1 + 0.3 * Math.log10(total / 5000)));
}

/** What its token shows: a ship or a carrier, a jet, a launcher for rocket forces alone, or for an army the kit it holds most of, weighted by what each piece does. */
function kitOf(w: World, gr: Group): Kit {
  if (gr.arm === 'air') return 'jet';
  if (gr.arm === 'fleet') return /carrier/i.test(gr.name) ? 'carrier' : 'ship';
  if (gr.forms.length && gr.forms.every((i) => firesSalvos(w.state, i))) return 'rocket';
  let armour = 0, guns = 0, sams = 0;
  for (const i of gr.forms) {
    armour += kitHeld(w.geo, w.state, i, EQUIP.armour);
    guns += kitHeld(w.geo, w.state, i, EQUIP.artillery) * 1.5;
    sams += kitHeld(w.geo, w.state, i, EQUIP.airDefence) * 2;
  }
  if (!gr.forms.length || armour >= guns && armour >= sams) return gr.forms.length && armour < 1 ? 'ifv' : 'tank';
  return guns >= sams ? 'gun' : 'sam';
}

/** Its size mark, from what its name says it is, else from its strength. */
export function echelonOf(arm: BadgeArm, name: string, total: number): string {
  if (arm !== 'army') return '';
  if (/theat(re|er)|front\b/i.test(name)) return 'XXXX';
  if (/group army|corps|expeditionary force|army\b/i.test(name)) return 'XXX';
  if (/division/i.test(name)) return 'XX';
  if (/brigade/i.test(name)) return 'X';
  if (/regiment|battalion/i.test(name)) return 'III';
  return total >= 25000 ? 'XXX' : total >= 9000 ? 'XX' : total >= 2500 ? 'X' : '';
}

/** Push overlapping badges apart, counts included, each by half the overlap, for a few rounds. */
function spread(groups: Group[]) {
  for (let round = 0; round < SPREAD_ROUNDS; round++) {
    let moved = false;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i], b = groups[j];
        let dx = b.sx - a.sx, dy = b.sy - a.sy;
        const need = a.radius + b.radius + LABEL_PX;
        const d = Math.hypot(dx, dy);
        if (d >= need) continue;
        if (d < 1e-6) { dx = 1; dy = 0; } else { dx /= d; dy /= d; }
        const push = (need - Math.max(d, 1e-6)) / 2;
        a.sx -= dx * push; a.sy -= dy * push;
        b.sx += dx * push; b.sy += dy * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** How strongly a formation is drawn: whole for what the player counts exactly, faint for what it saw from afar, fading with the sighting's age. */
export function inkOf(gr: Group): number {
  if (gr.how === LOOK.own) return 1;
  const far = gr.how <= LOOK.open ? 0.8 : 1;
  return far * (1 - 0.6 * Math.min(1, gr.age / FADE_DAYS));
}

/** A formation's mark: a framed paper token, its nation's bar down the left and its kit inside; a sighting is a dotted ghost. */
export function drawBadges(ctx: CanvasRenderingContext2D, world: World, groups: readonly Group[], px: number, selected?: Group | null) {
  const g = world.geo;
  for (const gr of groups) {
    if (!gr.moving) continue;
    ctx.globalAlpha = inkOf(gr);
    drawWake(ctx, gr, OWNER_INK[g.owners[gr.owner].iso] ?? INK.ink2, px);
  }
  ctx.save();
  const dpr = devicePixelRatio;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const gr of groups) {
    const ink = OWNER_INK[g.owners[gr.owner].iso] ?? INK.ink2, own = gr.how === LOOK.own;
    const s = gr.radius / TOKEN_W * 2, w = TOKEN_W * s, h = TOKEN_H * s, x = gr.sx - w / 2, y = gr.sy - h / 2;
    ctx.globalAlpha = inkOf(gr);
    if (selected && sameGroup(selected, gr)) {
      ctx.strokeStyle = INK.ink;
      ctx.lineWidth = 0.75;
      ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
    }
    ctx.fillStyle = own ? 'rgba(250,250,247,0.96)' : 'rgba(245,246,244,0.55)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = own ? INK.ink : ink;
    ctx.lineWidth = own ? 1.1 : 1;
    if (!own) ctx.setLineDash([1.6, 2.2]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    if (own) {
      ctx.fillStyle = ink;
      ctx.fillRect(x, y, 2.2 * s, h);
    }
    const ks = (w - 12 * s) / 24;
    ctx.save();
    ctx.translate(gr.sx - 12 * ks + (own ? s : 0), gr.sy - 6 * ks);
    ctx.scale(ks, ks);
    ctx.fillStyle = ink;
    ctx.fill(kitPath(gr.moving?.afloat ? 'amphib' : gr.kit));
    ctx.restore();
    if (gr.posture) drawPosture(ctx, gr.posture, postureMark(gr), own ? INK.ink : ink, own);
    if (gr.echelon) {
      ctx.font = `600 ${Math.round(8 * s)}px ${SANS}`;
      ctx.fillStyle = own ? INK.ink : ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      spaced(ctx, gr.echelon, gr.sx, y - 1.5, 1.2);
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

/** The posture most of a group's people stand on, or null for forces known only by sightings. */
export function postureOfGroup(w: World, gr: Group): PostureName | null {
  const f = w.state.forms, by = [0, 0];
  for (const i of gr.forms) by[f.posture[i]] += peopleOf(w.geo, w.state, i);
  return gr.forms.length ? POSTURES[ARM_FORCE[gr.arm]][by[1] > by[0] ? 1 : 0] : null;
}

/** Where a token's posture mark sits on screen: a small disc on its frame's top right corner. */
export function postureMark(gr: Group): { x: number; y: number; r: number } {
  const s = gr.radius / TOKEN_W * 2;
  return { x: gr.sx + TOKEN_W * s / 2, y: gr.sy - TOKEN_H * s / 2, r: 4.6 * s };
}

/**
 * A posture's mark: the default ones (hold, port, defend) a quiet open disc, the active ones a solid
 * disc in ink. Another nation's is quieter still: an open disc in its ink, the glyph alone.
 */
function drawPosture(ctx: CanvasRenderingContext2D, posture: PostureName, at: { x: number; y: number; r: number }, ink: string, own: boolean) {
  const solid = own && POSTURES.some((row) => row[1] === posture), { x, y, r } = at;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = solid ? ink : 'rgba(250,250,247,0.96)';
  ctx.fill();
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = solid ? ink : own ? INK.ink3 : ink;
  ctx.stroke();
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r * 0.55, r * 0.55);
  ctx.strokeStyle = solid ? INK.paper : own ? INK.ink2 : ink;
  ctx.lineWidth = 0.42;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  GLYPH[posture](ctx);
  ctx.stroke();
  ctx.restore();
}

/** Each posture's glyph in a box from -1 to 1. */
const GLYPH: Record<PostureName, (ctx: CanvasRenderingContext2D) => void> = {
  // A line held.
  hold: (c) => { c.moveTo(-0.9, 0.1); c.lineTo(0.9, 0.1); c.moveTo(-0.9, -0.45); c.lineTo(-0.9, 0.55); c.moveTo(0.9, -0.45); c.lineTo(0.9, 0.55); },
  // An arrow forward.
  counter: (c) => { c.moveTo(-0.85, 0.55); c.lineTo(0, -0.5); c.lineTo(0.85, 0.55); },
  // An anchor.
  port: (c) => { c.moveTo(0, -0.95); c.lineTo(0, 0.85); c.moveTo(-0.5, -0.55); c.lineTo(0.5, -0.55); c.moveTo(-0.85, 0.2); c.quadraticCurveTo(-0.6, 0.85, 0, 0.85); c.quadraticCurveTo(0.6, 0.85, 0.85, 0.2); },
  // A loop round.
  patrol: (c) => { c.arc(0, 0, 0.75, -Math.PI * 0.35, Math.PI * 1.35); c.moveTo(0.85, -0.95); c.lineTo(0.55, -0.55); c.lineTo(1.0, -0.38); },
  // A dome overhead.
  defend: (c) => { c.moveTo(-0.95, 0.55); c.quadraticCurveTo(0, -1.25, 0.95, 0.55); c.moveTo(-0.95, 0.55); c.lineTo(0.95, 0.55); },
  // A strike down onto the fight.
  support: (c) => { c.moveTo(0, -0.95); c.lineTo(0, 0.75); c.moveTo(-0.55, 0.2); c.lineTo(0, 0.8); c.lineTo(0.55, 0.2); },
};

/** Text with extra letter spacing, centred on x. */
function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, gap: number) {
  const chars = [...text], widths = chars.map((c) => ctx.measureText(c).width);
  let at = x - (widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1)) / 2;
  ctx.textAlign = 'left';
  chars.forEach((c, i) => { ctx.fillText(c, at, y); at += widths[i] + gap; });
}

/** The same mark from one frame to the next: same owner and arm, and the same formations or the same first district. */
export function sameGroup(a: Group, b: Group): boolean {
  if (a.owner !== b.owner || a.arm !== b.arm) return false;
  if (a.forms.length && b.forms.length) return a.forms.some((f) => b.forms.includes(f));
  return a.regions[0] === b.regions[0];
}

/**
 * Behind a moving group, the road it just covered in its nation's ink; at sea, a pale wake as well,
 * so a landing reads as boats crossing.
 */
function drawWake(ctx: CanvasRenderingContext2D, gr: Group, ink: string, px: number) {
  const c = gr.moving!, pts = c.trail.slice(0, -1);
  pts.push([gr.x, gr.y]);
  if (pts.length < 2) return;
  const alpha = ctx.globalAlpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const line = (w: number, colour: string) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = w * px;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  };
  ctx.globalAlpha = alpha * 0.5;
  if (c.afloat || gr.arm === 'fleet') line(gr.radius * 0.7, 'rgba(255,255,255,0.8)');
  ctx.setLineDash([3 * px, 2.5 * px]);
  line(1.2, ink);
  ctx.setLineDash([]);
  ctx.globalAlpha = alpha;
}
