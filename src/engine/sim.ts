// The public face of the engine. The map, the harness and tests use this and nothing deeper.

import { AIM_VERBS } from './aims';
import { BANS } from './statecraft';
import { defaultParams, type Params } from './rules';
import { parseWorld, type RawSites, type RawWorld } from './snapshot';
import { createCauses, type Causes } from './reactions';
import type { DayReport, Word } from './report';
import { createScratch, step, type StepScratch } from './step';
import { fillStores } from './laws/supply';
import { MAX_FORMATIONS, pickForms, tallyOf, type Tally } from './formations';
import { issue, type Arm, type FormRef, type Intent, type Issued, type Order } from './orders';
import { decide } from './will/will';
import { POSTURES, standing } from './postures';
import { watch } from './knowledge';
import { distanceKm } from './laws/shared';
import { kmToPoint } from './sites';
import { openSave, writeSave, type SaveFile, type SimParts } from './save';
import { cutOff, tellDay, tellTies, tiesOf } from './chronicle';
import { BUILD_KINDS, COMMIT, EQUIP_KINDS, FOOTING, SETTINGS, STANCE, cellCount, cloneState, fingerprint, type World } from './world';

export interface Sim {
  readonly world: World;
  readonly params: Params;
  readonly causes: Causes;
  readonly intents: Intent[];
  /** The owner the player inhabits, or -1 to watch with every nation on its habits. */
  player: number;
  /** The last day's report. */
  readonly report: () => DayReport;
  /** The forces standing in each place, as of the last day's step or the opened game. */
  readonly tally: Tally;
  advance(days: number): DayReport[];
  order(order: Order): Issued;
  /** The owner's formations making up `share` of an arm's forces in a region, not already on the way: what an order sends (formations.ts pickForms). */
  pick(owner: number, region: number, arm?: Arm, share?: number): FormRef[];
  fingerprint(): string;
  /** The game as it stands, to continue later with `open`. */
  save(): SaveFile;
  /** Checks a saved game against this sim, changing nothing: `resume` then continues it here. */
  open(file: unknown): Opened;
}

export type Opened =
  | { readonly ok: true; readonly day: number; readonly player: number; resume(): void }
  | { readonly ok: false; readonly reason: string };

export interface SimOptions {
  readonly params?: Partial<Params>;
  readonly player?: number;
  /** Whether AI nations act on their habits. Off gives a world with no decisions; postures still give their standing orders (postures.ts). */
  readonly habits?: boolean;
  /**
   * The run's seed (State.seed): polls start within their margin, opinion wanders and estimates err by it.
   * Default 1: of seeds 0 to 5, Taiwan under blockade loses two thirds of its output by day 180 in all
   * but seed 0, where one strike on a different fleet leaves a fifth of its lanes open (measured), so
   * the default plays the common case.
   */
  readonly seed?: number;
}

export function createSim(raw: RawWorld, sites: RawSites, opts: SimOptions = {}): Sim {
  const world = parseWorld(raw, sites, opts.seed ?? 1);
  const params = { ...defaultParams(), ...opts.params };
  fillStores(world.geo, world.state, params);
  const causes = createCauses(cellCount(world.geo));
  const scratch: StepScratch = createScratch(world.geo, world.state, cellCount(world.geo));
  const intents: Intent[] = [];
  let id = 0;
  const nextId = () => id++;
  const habits = opts.habits ?? true;
  let player = -1;
  const parts = (): SimParts => ({ state: world.state, causes, report: scratch.report, intents });

  const sim: Sim = {
    world, params, causes, intents, tally: scratch.tally,
    get player() { return player; },
    /** The nation the player takes starts keeping its picture of the others at once. */
    set player(p: number) { player = p; watch(world, scratch.tally, p); },
    report: () => scratch.report,
    advance(days) {
      const out: DayReport[] = [];
      for (let d = 0; d < days; d++) {
        const said: Word[] = [], ties = tiesOf(world, player), short = cutOff(world, scratch.tally, scratch.report, player);
        if (habits) {
          for (const order of decide(world, scratch.tally, intents, scratch.report, params, sim.player)) {
            const act = order.act, O = world.geo.owners.length;
            const joined = act.verb === 'enter' && world.state.stance[order.owner * O + act.against] !== STANCE.war;
            if (!issue(world, scratch.tally, params, intents, order, nextId).ok) continue;
            if (act.verb === 'enter') said.push({ kind: 'enter', owner: order.owner, toward: act.against, level: act.level, beside: act.beside ?? -1, joined, reasons: act.reasons });
            if ((act.verb === 'aim' || act.verb === 'footing') && act.step) said.push({ kind: 'step', owner: order.owner, ...act.step });
          }
        }
        for (let o = 0; o < world.geo.owners.length; o++) {
          for (const order of standing(world, scratch.tally, params, intents, scratch.report, o)) issue(world, scratch.tally, params, intents, order, nextId);
        }
        const report = step(world, intents, params, causes, scratch, sim.player);
        report.words.push(...said);
        tellDay(world, scratch.tally, params, causes, intents, report, player, ties, short);
        out.push(report);
        // Keep the intent list short: finished intents older than a month are dropped.
        for (let i = intents.length - 1; i >= 0; i--) {
          const it = intents[i];
          if (it.status !== 'moving' && it.status !== 'flying' && world.state.day - it.issuedDay > 30) intents.splice(i, 1);
        }
      }
      return out;
    },
    order(order) {
      const bad = malformed(world, order) ?? outOfReach(world, params, order);
      if (bad) return { ok: false, reason: bad };
      const ties = tiesOf(world, player), res = issue(world, scratch.tally, params, intents, order, nextId);
      tellTies(world, player, ties);
      return res;
    },
    pick: (owner, region, arm = 'all', share = 1) => pickForms(world, intents, owner, region, arm, share),
    fingerprint: () => fingerprint(world.state),
    save: () => writeSave(world.geo, parts(), sim.player, id),
    open(file) {
      const got = openSave(world.geo, parts(), file);
      if (!got.ok) return got;
      return {
        ok: true, day: got.day, player: got.player,
        resume() {
          got.apply(parts());
          tallyOf(world.geo, world.state, scratch.tally);
          sim.player = got.player;
          id = got.nextId;
        },
      };
    },
  };
  sim.player = opts.player ?? -1;
  return sim;
}

/** A strike beyond the air wings' range is refused before it can declare a war it could not wage. */
function outOfReach(w: World, P: Params, order: Order): string | null {
  const act = order.act;
  if (act.verb !== 'fly' || !act.forms.length) return null;
  const from = w.state.forms.region[act.forms[0].slot];
  const site = act.site === undefined ? null : w.geo.sites[act.site];
  const km = site ? kmToPoint(w.geo, from, site.lon, site.lat) : distanceKm(w.geo, from, act.to);
  return km > P.airRangeKm ? 'the target is out of range of that air base' : null;
}

/** Formation refs: real slots, and a part of one only as a positive number of people. */
const refs = (forms: unknown): boolean => Array.isArray(forms) && forms.every((r: Partial<FormRef>) =>
  Number.isInteger(r?.slot) && r.slot! >= 0 && r.slot! < MAX_FORMATIONS && Number.isInteger(r.gen) && (r.people === undefined || (Number.isFinite(r.people) && r.people > 0)));

/** Orders come from outside the engine; below this point their places, nations and amounts are trusted. */
function malformed(w: World, order: Order): string | null {
  const R = w.geo.regions.length, O = w.geo.owners.length, act = order.act;
  const place = (r: number) => Number.isInteger(r) && r >= 0 && r < R;
  const nation = (o: number) => Number.isInteger(o) && o >= 0 && o < O;
  if (!nation(order.owner)) return 'no such nation';
  if ('forms' in act && !refs(act.forms)) return 'no such formation';
  switch (act.verb) {
    case 'move': case 'take': case 'give':
      if (act.attack !== undefined && !nation(act.attack)) return 'no such nation';
      return place(act.to) ? null : 'no such place';
    case 'fly':
      if (!place(act.to)) return 'no such place';
      if (act.attack !== undefined && !nation(act.attack)) return 'no such nation';
      if (act.site === undefined) return null;
      return Number.isInteger(act.site) && act.site >= 0 && act.site < w.geo.sites.length ? (w.geo.sites[act.site].region === act.to ? null : 'that site is not in that place') : 'no such site';
    case 'blockade': return place(act.coast) ? null : 'no such place';
    case 'hold': return null;
    case 'evacuate': return place(act.at) ? (typeof act.on === 'boolean' ? null : 'say whether to evacuate') : 'no such place';
    case 'posture': return POSTURES.some((row) => (row as readonly string[]).includes(act.posture)) ? null : 'no such posture';
    case 'produce': return act.kind === -1 || (Number.isInteger(act.kind) && act.kind >= 0 && act.kind < EQUIP_KINDS) ? null : 'no such equipment';
    case 'aim': return act.aim === null || AIM_VERBS.includes(act.aim) ? (act.aim === null || place(act.at) ? null : 'no such place') : 'no such aim';
    case 'peace': case 'trade': return nation(act.with) ? null : 'no such nation';
    case 'footing':
      if (!nation(act.toward)) return 'no such nation';
      return Object.values(FOOTING).includes(act.footing) && Number.isInteger(act.why) ? null : 'no such footing';
    case 'ban': return nation(act.with) ? (Number.isInteger(act.good) && act.good >= 0 && act.good < BANS ? null : 'no such good') : 'no such nation';
    case 'aid': return nation(act.to) ? (Number.isFinite(act.usd) && act.usd > 0 ? null : 'not a usable amount') : 'no such nation';
    case 'enter':
      if (!nation(act.against) || (act.beside !== undefined && !nation(act.beside))) return 'no such nation';
      return act.level === COMMIT.limited || act.level === COMMIT.full ? null : 'no such commitment';
    case 'build': return place(act.at) ? (BUILD_KINDS.includes(act.what) ? null : 'no such thing to build') : 'no such place';
    case 'raise': return place(act.at) ? (Number.isFinite(act.people) && act.people >= 1 ? null : 'not a usable number of people') : 'no such place';
    case 'change':
      if (!Number.isInteger(act.setting) || act.setting < 0 || act.setting >= SETTINGS) return 'no such setting';
      return Number.isFinite(act.value) && act.value >= 0 ? null : 'not a usable value';
  }
}

export { cloneState };
