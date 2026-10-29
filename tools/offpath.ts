import { createSim, type Sim } from '../src/engine/sim';
import { KIND, cell, seatHolder, STANCE, peopleIn } from '../src/engine/world';
import { raw, sites } from './data';
import { forces } from './setup';
import { TALLY, type TallyKind } from '../src/engine/formations';

const O = (sim: Sim, iso: string) => sim.world.geo.owners.findIndex((o) => o.iso === iso);
const R = (sim: Sim, name: string) => { const r = sim.world.geo.regions.find((x) => x.name === name); if (!r) throw new Error('no region ' + name); return r.id; };
const iso = (sim: Sim, o: number) => sim.world.geo.owners[o]?.iso ?? String(o);

function health(sim: Sim) {
  const a = sim.world.state.amount, g = sim.world.geo; let nan = 0, neg = 0;
  // A treasury below zero is debt; every other amount must stay finite and non-negative.
  const debt = new Set(g.owners.map((_, o) => cell(seatHolder(g, o), KIND.money)));
  for (let i = 0; i < a.length; i++) { if (!Number.isFinite(a[i])) nan++; else if (a[i] < -1e-6 && !debt.has(i)) neg++; }
  return nan || neg ? `BAD nan=${nan} neg=${neg}` : 'ok';
}
function totals(sim: Sim, o: number) {
  const g = sim.world.geo; const t = [0, 0, 0];
  for (const r of g.regions) for (const f of [0, 1, 2]) t[f] += forces(sim, r.id, o, f as TallyKind);
  return t.map((x) => Math.round(x)).join('/');
}
function people(sim: Sim, o: number) {
  const g = sim.world.geo, s = sim.world.state; let p = 0, h = 0, n = 0;
  for (const r of g.regions) if (g.homeOwner[r.id] === o && r.kind === 'land') { p += peopleIn(s, r.id); n++; if (s.holder[r.id] === o) h++; }
  return `${(p / 1e6).toFixed(1)}M held ${h}/${n}`;
}
function wars(sim: Sim) {
  const s = sim.world.state, n = sim.world.geo.owners.length, out: string[] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (s.stance[a * n + b] === STANCE.war) out.push(`${iso(sim, a)}-${iso(sim, b)}`);
  return out.join(' ') || 'none';
}
function run(sim: Sim, days: number, log = true) {
  const g = sim.world.geo; let caps = 0, battles = 0; const pol: string[] = [];
  for (let d = 0; d < days; d++) {
    const [rep] = sim.advance(1);
    battles += rep.battles.length;
    for (const c of rep.captures) { caps++; if (log && caps <= 12) console.log(`   day ${sim.world.state.day}: ${g.regions[c.region].name} taken by ${iso(sim, c.to)}`); }
    for (const e of rep.politics) pol.push(`${sim.world.state.day}:${iso(sim, e.owner)} ${e.kind}`);
  }
  if (pol.length) console.log('   politics', pol.slice(0, 8).join(', '));
  console.log(`   after ${days}d: captures=${caps} battles=${battles} wars=[${wars(sim)}] health=${health(sim)}`);
}
function habitOrders(sim: Sim, since: number) {
  const g = sim.world.geo;
  const tally = new Map<string, number>();
  for (const it of sim.intents) if (it.origin === 'habit' && it.issuedDay >= since) { const k = `${iso(sim, it.owner)} ${it.verb}->${iso(sim, sim.world.state.holder[it.path[it.path.length - 1]])}`; tally.set(k, (tally.get(k) ?? 0) + 1); }
  return [...tally].map(([k, v]) => `${k} x${v}`).join(', ') || 'none';
  void g;
}
const say = (_: Sim, label: string, res: { ok: boolean; reason?: string; note?: string }) => console.log(`   ${label}: ${res.ok ? 'ok ' + (res.note ?? '') : 'REFUSED ' + res.reason}`);

type Probe = [string, () => void];
const probes: Probe[] = [
  ['A Japan strikes Shanghai (does USA join? does China hit back?)', () => {
    const sim = createSim(raw, sites); const jpn = O(sim, 'JPN'); sim.player = jpn;
    const g = sim.world.geo, s = sim.world.state;
    const bases = g.regions.filter((r) => s.holder[r.id] === jpn && forces(sim, r.id, jpn, TALLY.aircraft) > 0);
    for (const b of bases) say(sim, 'strike from ' + b.name, sim.order({ owner: jpn, origin: 'will', act: { verb: 'strike', forms: sim.pick(jpn, b.id, 'air'), to: R(sim, 'Shanghai') } }));
    console.log('   wars now', wars(sim)); run(sim, 120);
    console.log('   habit orders:', habitOrders(sim, 0)); console.log('   JPN', people(sim, jpn), 'forces', totals(sim, jpn), '| CHN forces', totals(sim, O(sim, 'CHN')));
  }],
  ['B Taiwan invades Fujian', () => {
    const sim = createSim(raw, sites); const twn = O(sim, 'TWN'); sim.player = twn;
    const g = sim.world.geo, s = sim.world.state;
    const fz = g.regions.filter((r) => s.holder[r.id] === O(sim, 'CHN') && r.lon > 118 && r.lon < 120 && r.lat > 24 && r.lat < 26.5 && r.kind === 'land');
    console.log('   targets', fz.map((r) => r.name).join(', '));
    for (const r of g.regions.filter((r) => s.holder[r.id] === twn && r.ports > 0)) say(sim, 'take from ' + r.name, sim.order({ owner: twn, origin: 'will', act: { verb: 'take', forms: sim.pick(twn, r.id, 'landing'), to: fz[0].id } }));
    run(sim, 150); console.log('   habit orders:', habitOrders(sim, 0)); console.log('   TWN', people(sim, twn), totals(sim, twn));
  }],
  ['C South Korea invades the North (China and Russia are its allies)', () => {
    const sim = createSim(raw, sites); const kor = O(sim, 'KOR'); sim.player = kor;
    const g = sim.world.geo, s = sim.world.state; const py = R(sim, 'Pyongyang');
    for (const r of g.regions.filter((r) => s.holder[r.id] === kor && r.lat > 37.4)) say(sim, 'take from ' + r.name, sim.order({ owner: kor, origin: 'will', act: { verb: 'take', forms: sim.pick(kor, r.id, 'landing'), to: py } }));
    console.log('   wars now', wars(sim)); run(sim, 180); console.log('   habit orders:', habitOrders(sim, 0)); console.log('   KOR', people(sim, kor), '| PRK', people(sim, O(sim, 'PRK')));
  }],
  ['D China attacks its ally North Korea', () => {
    const sim = createSim(raw, sites); const chn = O(sim, 'CHN'); sim.player = chn;
    const g = sim.world.geo, s = sim.world.state; const py = R(sim, 'Pyongyang');
    const near = g.regions.filter((r) => s.holder[r.id] === chn && r.lat > 39 && r.lon > 121 && r.lon < 131 && forces(sim, r.id, chn, TALLY.troops) > 0);
    for (const r of near.slice(0, 4)) say(sim, 'take from ' + r.name, sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, r.id, 'landing'), to: py } }));
    console.log('   wars now', wars(sim)); run(sim, 150); console.log('   PRK', people(sim, O(sim, 'PRK')));
  }],
  ['E Order for a thin nation (Russia takes Hokkaido; India takes Lhasa)', () => {
    const sim = createSim(raw, sites); const rus = O(sim, 'RUS'); const g = sim.world.geo, s = sim.world.state;
    const from = g.regions.find((r) => s.holder[r.id] === rus && forces(sim, r.id, rus, TALLY.troops) > 0);
    console.log('   Russia has forces at', from?.name, totals(sim, rus));
    const hk = g.regions.find((r) => s.holder[r.id] === O(sim, 'JPN') && r.lat > 42.5);
    if (from && hk) say(sim, 'RUS take ' + hk.name, sim.order({ owner: rus, origin: 'will', act: { verb: 'take', forms: sim.pick(rus, from.id, 'landing'), to: hk.id } }));
    console.log('   India forces', totals(sim, O(sim, 'IND')), 'regions held', g.regions.filter((r) => s.holder[r.id] === O(sim, 'IND')).length);
    run(sim, 60);
  }],
  ['F Taiwan gives all its forces to China', () => {
    const sim = createSim(raw, sites); const twn = O(sim, 'TWN'), chn = O(sim, 'CHN'); sim.player = twn;
    const g = sim.world.geo, s = sim.world.state; const target = g.regions.find((r) => s.holder[r.id] === chn && r.name.includes('Fuzhou')) ?? g.regions.find((r) => s.holder[r.id] === chn && r.lon > 119 && r.lat > 25 && r.lat < 26.5)!;
    let n = 0; for (const r of g.regions.filter((r) => s.holder[r.id] === twn)) { const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'give', forms: sim.pick(twn, r.id), to: target.id } }); if (res.ok) n++; }
    console.log('   gave from', n, 'regions to', target.name); run(sim, 60); console.log('   TWN forces', totals(sim, twn), people(sim, twn), '| does China invade the defenceless island?', habitOrders(sim, 0));
  }],
  ['G Absurd settings: tax 100% of output, military budget 1e15/day, then negative', () => {
    for (const [tax, mil] of [[1, 0], [0, 1e15], [-1, -1e12], [Infinity, NaN]]) {
      const sim = createSim(raw, sites); const twn = O(sim, 'TWN'); sim.player = twn;
      say(sim, `tax=${tax}`, sim.order({ owner: twn, origin: 'will', act: { verb: 'change', setting: 0, value: tax } }));
      say(sim, `mil=${mil}`, sim.order({ owner: twn, origin: 'will', act: { verb: 'change', setting: 1, value: mil } }));
      run(sim, 365, false); console.log('   TWN', people(sim, twn), 'forces', totals(sim, twn), 'money', sim.world.state.amount[cell(R(sim, 'Taipei'), KIND.money)].toExponential(2));
    }
  }],
  ['H Peace spam: war and an offer every day for 60 days', () => {
    const sim = createSim(raw, sites); const chn = O(sim, 'CHN'), twn = O(sim, 'TWN'); sim.player = chn;
    const g = sim.world.geo, s = sim.world.state; const from = g.regions.find((r) => s.holder[r.id] === chn && r.lon > 119 && r.lat > 24 && r.lat < 26.5 && forces(sim, r.id, chn, TALLY.aircraft) > 0);
    let peaces = 0;
    for (let d = 0; d < 60; d++) {
      if (from) sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', forms: sim.pick(chn, from.id, 'air'), to: R(sim, 'Taipei') } });
      const r = sim.order({ owner: chn, origin: 'will', act: { verb: 'peace', with: twn } }); if (r.ok && r.note?.startsWith('peace')) peaces++;
      sim.advance(1);
    }
    console.log(`   peace made ${peaces} times in 60 days; wars=[${wars(sim)}] health=${health(sim)}`);
  }],
  ['I Nonsense orders', () => {
    const sim = createSim(raw, sites); const chn = O(sim, 'CHN'); sim.player = chn; const g = sim.world.geo, s = sim.world.state;
    const home = R(sim, 'Shanghai'), sea = g.regions.find((r) => r.kind === 'sea')!.id, tp = R(sim, 'Taipei');
    const tries: [string, any][] = [
      ['take own region', { verb: 'take', from: home, to: R(sim, 'Beijing'), share: 1 }],
      ['share 0', { verb: 'take', from: home, to: tp, share: 0 }],
      ['share NaN', { verb: 'move', from: home, to: R(sim, 'Beijing'), share: NaN }],
      ['share -5', { verb: 'move', from: home, to: R(sim, 'Beijing'), share: -5 }],
      ['region 99999', { verb: 'move', from: home, to: 99999, share: 1 }],
      ['region -1', { verb: 'move', from: -1, to: home, share: 1 }],
      ['strike own city', { verb: 'strike', from: home, to: R(sim, 'Beijing') }],
      ['strike open sea', { verb: 'strike', from: home, to: sea }],
      ['give to the sea', { verb: 'give', from: home, to: sea, share: 1 }],
      ['peace with self', { verb: 'peace', with: chn }],
      ['peace with nobody', { verb: 'peace', with: 999 }],
      ['trade with nobody', { verb: 'trade', with: 999, open: false }],
      ['setting 7', { verb: 'change', setting: 7, value: 1 }],
      ['hold where nothing is', { verb: 'hold', at: sea }],
      ['blockade own coast', { verb: 'blockade', from: home, coast: home }],
    ];
    for (const [label, act] of tries) { try { say(sim, label, sim.order({ owner: chn, origin: 'will', act })); } catch (e) { console.log(`   ${label}: THREW ${(e as Error).message}`); } }
    try { run(sim, 30); } catch (e) { console.log('   advance THREW', (e as Error).message); }
    console.log('   CHN settings', Array.from(s.setting.slice(chn * 2, chn * 2 + 4)));
  }],
  ['J China embargoes everyone', () => {
    const sim = createSim(raw, sites); const chn = O(sim, 'CHN'); sim.player = chn; const n = sim.world.geo.owners.length;
    for (let o = 0; o < n; o++) if (o !== chn) sim.order({ owner: chn, origin: 'will', act: { verb: 'trade', with: o, open: false } });
    const before = people(sim, chn); run(sim, 365, false); console.log('   CHN', before, '->', people(sim, chn), '| TWN', people(sim, O(sim, 'TWN')), '| JPN', people(sim, O(sim, 'JPN')));
  }],
  ['K Strike a target with a wing, then give the planes away', () => {
    const sim = createSim(raw, sites); const usa = O(sim, 'USA'), jpn = O(sim, 'JPN'); sim.player = jpn; const g = sim.world.geo, s = sim.world.state;
    const base = g.regions.filter((r) => s.holder[r.id] === jpn && forces(sim, r.id, jpn, TALLY.aircraft) > 0)[0];
    say(sim, 'strike Shanghai from ' + base.name, sim.order({ owner: jpn, origin: 'will', act: { verb: 'strike', forms: sim.pick(jpn, base.id, 'air'), to: R(sim, 'Shanghai') } }));
    say(sim, 'give everything to Taiwan', sim.order({ owner: jpn, origin: 'will', act: { verb: 'give', forms: sim.pick(jpn, base.id), to: R(sim, 'Taipei') } }));
    run(sim, 20); const st = sim.intents.filter((i) => i.owner === jpn && i.verb === 'strike'); console.log('   strike intents', st.map((i) => i.status + ' carry ' + i.carry.map(Math.round)).join('; '));
    void usa;
  }],
  ['L China takes Mongolia', () => {
    const sim = createSim(raw, sites); const chn = O(sim, 'CHN'), mng = O(sim, 'MNG'); sim.player = chn; const g = sim.world.geo, s = sim.world.state;
    const ub = g.regions.find((r) => s.holder[r.id] === mng && /Ulaan|Ulan/.test(r.name)) ?? g.regions.find((r) => s.holder[r.id] === mng)!;
    const from = g.regions.filter((r) => s.holder[r.id] === chn && forces(sim, r.id, chn, TALLY.troops) > 0).sort((a, b) => Math.hypot(a.lon - ub.lon, a.lat - ub.lat) - Math.hypot(b.lon - ub.lon, b.lat - ub.lat))[0];
    console.log('   MNG regions', g.regions.filter((r) => s.holder[r.id] === mng).length, 'forces', totals(sim, mng));
    say(sim, `take ${ub.name} from ${from.name}`, sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, from.id, 'landing'), to: ub.id } }));
    run(sim, 120); console.log('   MNG', people(sim, mng));
  }],
  ['M Watch mode, 3 years, nobody playing', () => {
    const sim = createSim(raw, sites); const t = Date.now(); run(sim, 365 * 3, true); console.log('   took', Date.now() - t, 'ms; habit orders', habitOrders(sim, 0));
    for (const c of ['CHN', 'TWN', 'JPN', 'KOR', 'PRK']) console.log('   ', c, people(sim, O(sim, c)), totals(sim, O(sim, c)));
  }],
];
const pick = process.argv[2];
for (const [name, fn] of probes) {
  if (pick && !name.startsWith(pick)) continue;
  console.log('\n## ' + name);
  try { fn(); } catch (e) { console.log('   THREW', (e as Error).stack?.split('\n').slice(0, 3).join(' | ')); }
}
