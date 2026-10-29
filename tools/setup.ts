// Setting up a world for a test or a check, never a player's path: forces put in place as if they
// had always stood there, written straight into formation cells, with the tally recounted so every
// reader sees them at once.

import type { Sim } from '../src/engine/sim';
import { FORCE, FORM, FORM_KINDS, formCell, kitForm, type EquipKind, type ForceKind, type FormKind } from '../src/engine/world';
import { fillStore } from '../src/engine/laws/supply';
import { START_READINESS, forcesAt, formationsAt, garrisonOf, kitAt, peopleOf, tallyOf, type TallyKind } from '../src/engine/formations';

/** After writing formation cells directly, many at once: count them into the tally again. */
export const recount = (sim: Sim) => tallyOf(sim.world.geo, sim.world.state, sim.tally);

/** The owner's formations of one arm in a region, raising a garrison there if it has none. */
function unitsOf(sim: Sim, r: number, o: number, arm: number): number[] {
  const { geo: g, state: s } = sim.world, here = formationsAt(s.forms, r, o, [arm]);
  return here.length ? here : [garrisonOf(g, s, o, r, arm, START_READINESS)];
}

/**
 * Scale what the formations hold of one kind to `n` in all, keeping their shares; the first takes it
 * all if none holds any. Their stores are full for what they now hold.
 */
function setTotal(sim: Sim, forms: readonly number[], k: FormKind, n: number) {
  const { geo: g, state: s } = sim.world, a = s.amount;
  const sum = forms.reduce((x, i) => x + a[formCell(g, i, k)], 0);
  for (const [j, i] of forms.entries()) {
    a[formCell(g, i, k)] = sum > 0 ? (a[formCell(g, i, k)] * n) / sum : j === 0 ? n : 0;
    fillStore(g, s, sim.params, i);
  }
}

/** The owner's forces of one arm in a region, in all: people, or for an air wing aircraft (with their people). */
export function setForce(sim: Sim, r: number, o: number, f: ForceKind, n: number) {
  const here = formationsAt(sim.world.state.forms, r, o, [f]);
  const forms = n > 0 ? unitsOf(sim, r, o, f) : here;
  if (n > 0 || here.length) setTotal(sim, forms, FORM.people, f === FORCE.planes ? n * WING_PEOPLE : n);
  if (f === FORCE.planes && forms.length) setTotal(sim, forms, FORM.aircraft, n);
  recount(sim);
}

/** People a set-up wing has per aircraft: between Taiwan's 79 and China's 196 (orbat.json, measured). */
const WING_PEOPLE = 100;

/** The owner's kit of one kind in a region, in all, held by its army formations there (raised if none stands there). */
export function setKit(sim: Sim, r: number, o: number, e: EquipKind, n: number) {
  const forms = formationsAt(sim.world.state.forms, r, o, [FORCE.troops]);
  if (n > 0 || forms.length) setTotal(sim, n > 0 ? unitsOf(sim, r, o, FORCE.troops) : forms, kitForm(e), n);
  recount(sim);
}

/** The troop berths of the owner's fleets in a region, in all (a fleet raised if none stands there, which needs people set too). */
export function setLift(sim: Sim, r: number, o: number, n: number) {
  setTotal(sim, unitsOf(sim, r, o, FORCE.ships), FORM.lift, n);
  recount(sim);
}

/** Every formation of the owner in a region at the same readiness. */
export function setReadiness(sim: Sim, r: number, o: number, x: number) {
  const f = sim.world.state.forms;
  for (const i of formationsAt(f, r, o)) f.readiness[i] = x;
  recount(sim);
}

/** Every nation's forces and kit in a region, gone. */
export function clearForces(sim: Sim, r: number) {
  const { geo: g, state: s } = sim.world;
  for (let o = 0; o < g.owners.length; o++) {
    for (const i of formationsAt(s.forms, r, o)) {
      s.amount.fill(0, formCell(g, i, 0), formCell(g, i, 0) + FORM_KINDS);
      s.forms.alive[i] = 0;
    }
  }
  recount(sim);
}

export const forces = (sim: Sim, r: number, o: number, k: TallyKind) => forcesAt(sim.tally, sim.world.geo.owners.length, r, o, k);
export const kit = (sim: Sim, r: number, o: number, e: EquipKind) => kitAt(sim.tally, sim.world.geo.owners.length, r, o, e);
export const peopleIn = (sim: Sim, i: number) => peopleOf(sim.world.geo, sim.world.state, i);

/** Every formation's heavy kit, gone. */
export function clearKit(sim: Sim) {
  const { geo: g, state: s } = sim.world;
  for (let i = 0; i < s.forms.alive.length; i++) for (const k of [FORM.armour, FORM.artillery, FORM.airDefence]) s.amount[formCell(g, i, k)] = 0;
  recount(sim);
}

/** The cell of one kind held by the owner's largest formation in a region, whose why-chain stands for the place; -1 if none stands there. */
export function leadCell(sim: Sim, r: number, o: number, k: FormKind): number {
  const { geo: g, state: s } = sim.world;
  const lead = formationsAt(s.forms, r, o).reduce((a, i) => (a < 0 || peopleOf(g, s, i) > peopleOf(g, s, a) ? i : a), -1);
  return lead < 0 ? -1 : formCell(g, lead, k);
}

/** The readiness of the owner's forces in a region, weighted by their people. */
export const readiness = (sim: Sim, r: number, o: number) => sim.tally.readiness[r * sim.world.geo.owners.length + o];
