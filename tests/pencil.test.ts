import { describe, expect, it } from 'vitest';
import { createSim } from '../src/engine/sim';
import { FORCE, MAX_FORMATIONS, STANCE } from '../src/engine/world';
import { formationName, formationsAt, peopleOf } from '../src/engine/formations';
import { stallText } from '../src/engine/orders';
import { tellDay } from '../src/engine/chronicle';
import { raw, sites } from '../tools/data';
import { recount, setForce } from '../tools/setup';
import { pencilOf } from '../src/ui/pencil';
import { Memory, gatherMarks, shortDate } from '../src/ui/marks';

/** China played, with about 40k troops and the Eastern landing flotilla at Quanzhou: more troops than the flotilla's berths. */
function quanzhou() {
  const sim = createSim(raw, sites, { habits: false });
  const g = sim.world.geo, s = sim.world.state, f = s.forms;
  const iso = (code: string) => g.owners.findIndex((o) => o.iso === code);
  const id = (name: string) => g.regions.find((r) => r.name === name)!.id;
  const chn = iso('CHN'), twn = iso('TWN'), q = id('Quanzhou'), jinhu = id('Jinhu');
  let troops = 0;
  for (const r of ['Quanzhou', 'Dehuaxian', 'Putian', 'Zhangzhou', 'Longyan'].map(id)) {
    for (const i of formationsAt(f, r, chn, [FORCE.troops])) {
      if (troops >= 40_000) break;
      f.region[i] = q;
      troops += peopleOf(g, s, i);
    }
  }
  f.region[Array.from({ length: MAX_FORMATIONS }, (_, i) => i).find((i) => f.alive[i] && formationName(g, f, i) === 'Eastern TC Navy Corvette and Landing Flotilla')!] = q;
  recount(sim);
  sim.player = chn;
  const memory = new Memory(sim), seen = new Uint8Array(g.regions.length);
  const centre = g.regions.map((r) => [r.id, 0] as const);
  const pencil = () => pencilOf(sim, centre, new Map());
  const advance = (days: number) => { for (let d = 0; d < days; d++) for (const rep of sim.advance(1)) memory.record(sim, rep, seen); };
  const take = (share: number) => {
    const res = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, q, 'army', share), to: jinhu } });
    if (!res.ok || !res.intent) throw new Error(res.ok ? 'no intent' : res.reason);
    return res.intent;
  };
  return { sim, g, s, chn, twn, q, jinhu, memory, seen, pencil, advance, take };
}

describe('the pencil', () => {
  // Catches an arrival stamp that drifts from the plan, a lost knot, AI orders drawn, and an order's end left unstamped or stamped twice.
  it('draws a landing to its beach with the plan\'s arrival, a knot where the lift holds it, and stamps its end once', () => {
    const w = quanzhou();
    const order = w.take(1);
    const drawn = w.pencil();
    expect(drawn.routes.map((r) => [w.g.regions[r.to].name, r.posture, !!r.beach])).toEqual([['Jinhu', false, true]]);
    const last = order.eta.last > order.eta.first ? `\nlast wave ${shortDate(order.eta.last)}` : '';
    expect(drawn.written).toEqual([{ kind: 'arrival', region: w.jinhu, text: `Ashore ${shortDate(order.eta.first)}${last}` }]);

    w.advance(1);
    expect(order.stall?.bound, 'more troops wait than the flotilla carries').toBe('lift');
    const knot = w.pencil().written.find((x) => x.kind === 'knot');
    expect(knot).toEqual({ kind: 'knot', region: order.stall!.region, text: `W${stallText(w.g, order.stall!).slice(1)}` });

    w.sim.player = w.twn;
    expect(w.pencil().routes, 'another nation\'s orders are never drawn').toEqual([]);
    w.sim.player = w.chn;

    for (let d = 0; d < 60 && order.status === 'moving'; d++) w.advance(1);
    expect(order.status).not.toBe('moving');
    expect(w.pencil().routes, 'an ended order draws no road').toEqual([]);
    const end = w.memory.ended.get(order.id)!;
    const head = order.status === 'arrived' ? 'Taken' : /^beaten off/.test(order.reason) ? 'Beaten off' : 'Ended';
    expect(end.text.split('\n')[0]).toBe(`${head} ${shortDate(end.day)}`);
    w.advance(2);
    const there = gatherMarks(w.sim, w.seen, w.memory).filter((m) => m.region === end.region && (m.kind === 'stamp' || m.kind === 'order'));
    expect(there, 'one stamp tells how it ended: the battle\'s, with its losses, where there was one').toHaveLength(1);
    expect(there[0].text.split('\n')[0].toLowerCase()).toContain(head.toLowerCase().split(' ')[0]);
  }, 120_000);

  it('stamps a landing on an empty beach as taken, with no battle to tell it', () => {
    const w = quanzhou();
    setForce(w.sim, w.jinhu, w.twn, FORCE.troops, 0);
    const order = w.take(0.2);
    for (let d = 0; d < 30 && order.status === 'moving'; d++) w.advance(1);
    expect(order.status).toBe('arrived');
    const marks = gatherMarks(w.sim, w.seen, w.memory).filter((m) => m.region === w.jinhu && (m.kind === 'stamp' || m.kind === 'order'));
    expect(marks.map((m) => [m.kind, m.text.split('\n')[0]])).toEqual([['order', `Taken ${shortDate(w.memory.ended.get(order.id)!.day)}`]]);
  }, 120_000);
});

describe('the chronicle', () => {
  // Catches the same surrender told again each day as its stragglers give up, and a later surrender there left untold.
  it('tells a surrender at a place once, not again for those who give up there the day after', () => {
    const sim = createSim(raw, sites, { habits: false });
    const g = sim.world.geo, s = sim.world.state;
    const iso = (c: string) => g.owners.findIndex((o) => o.iso === c);
    const chn = iso('CHN'), twn = iso('TWN'), O = g.owners.length;
    sim.player = twn;
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = STANCE.war;
    const kinmen = raw.orbat.rows.find((x) => x.name === 'Kinmen Defense Command')!.region;
    setForce(sim, kinmen, chn, FORCE.troops, 40_000);
    const told = () => s.chronicle.lines.filter((l) => / surrendered at /.test(l.text)).length;
    let gave = null as null | { region: number; owner: number; by: number; prisoners: number; names: string[] };
    for (let d = 0; d < 30 && !gave; d++) gave = sim.advance(1)[0].surrenders.find((e) => e.owner === twn) ?? null;
    expect(gave, 'Kinmen\'s garrison gives up').not.toBeNull();
    expect(told()).toBe(1);
    sim.advance(1);
    tellDay(sim.world, sim.tally, sim.params, sim.causes, sim.intents, { ...sim.report(), surrenders: [{ ...gave!, prisoners: 676 }] }, twn, null, new Set());
    expect(told(), 'the stragglers a day later make no second line').toBe(1);
    sim.advance(9);
    tellDay(sim.world, sim.tally, sim.params, sim.causes, sim.intents, { ...sim.report(), surrenders: [{ ...gave!, prisoners: 3000 }] }, twn, null, new Set());
    expect(told(), 'a surrender there ten days on is told').toBe(2);
  }, 60_000);
});
