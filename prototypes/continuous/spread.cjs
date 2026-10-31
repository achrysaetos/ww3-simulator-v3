#!/usr/bin/env node
// The plan spread gate: script about twenty distinct China plans through the same orders the player gives, run each
// to an end or 60 days headless in Chromium, and print the outcomes and every battle's why line.
//   node prototypes/continuous/spread.cjs [url] [out.json]
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs');

const [url = 'http://127.0.0.1:4232/dist/play.html', out = '/tmp/c2/spread.json'] = process.argv.slice(2);
const only = process.env.ONLY;
const tune = process.env.TUNE ? `?tune=${process.env.TUNE}` : '';

/** Places named in plans: beaches and ports as lon, lat. */
const PLACES = `
  const TAICHUNG = [120.52, 24.22], TAICHUNG_PORT = 'Tai-Chung Kang', TAOYUAN = [121.08, 25.05], TAMSUI = [121.42, 25.17],
    TAINAN = [120.12, 23.0], KAOHSIUNG = [120.3, 22.62], HSINCHU = [120.92, 24.86], PENGHU = [119.58, 23.57], KINMEN = [118.36, 24.45], YILAN = [121.8, 24.75];
  const LANE_T = [119.95, 24.35], LANE_K = [119.85, 22.35];
`;

/** Each plan is the body of a function run once at hour 0 with helpers in scope; at(h, fn) schedules later moves. */
const PLANS = {
  'naive all-in, Taichung': `demand('talks'); land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG);`,
  'naive all-in, Taoyuan': `demand('talks'); land(ARMIES, TAOYUAN); cover(FIGHTERS, TAOYUAN);`,
  'naive all-in, Tainan': `demand('talks'); land(ARMIES, TAINAN); cover(FIGHTERS, TAINAN);`,
  'air first, then Taichung': `demand('talks'); suppress(0); at(30, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
  'air first, Taichung port': `demand('talks'); suppress(0); at(30, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); }); at(80, () => march(ARMIES, port(TAICHUNG_PORT)));`,
  'missiles on ports, then Taichung': `demand('talks'); salvoes(['Tai-Chung Kang', 'Kaohsiung', 'Keelung', 'Tan-Shui'], 0); at(24, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
  'blockade first, then air first and land': `demand('talks'); blockade(); at(240, () => suppress(240)); at(270, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
  'quarantine only, let escorts pass': `demand('talks'); blockade(); policy.escort = 'pass';`,
  'quarantine, fire on US escorts': `demand('talks'); blockade(); policy.escort = 'fire';`,
  'blockade and strike power plants': `demand('talks'); blockade(); salvoes(['Taichung', 'Hsinta', 'Mailao', 'Dah-Tarn', 'Ming-Tan', 'Tunghsiao', 'Maanshan'], 24);`,
  'feint north, land Taichung': `demand('talks'); suppress(0); at(20, () => feint(TAOYUAN)); at(34, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
  'feint south, land Taoyuan': `demand('talks'); suppress(0); at(20, () => feint(TAINAN)); at(34, () => { land(ARMIES, TAOYUAN); cover(FIGHTERS, TAOYUAN); });`,
  'strike Kadena, air first, Taichung': `demand('talks'); salvoes(['Kadena'], 0); suppress(4); at(34, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
  'surprise: nearest groups at once': `demand('talks'); land(NEAREST(2), TAICHUNG); cover(FIGHTERS, TAICHUNG);`,
  'air first, two waves via the port': `demand('talks'); suppress(0); at(30, () => { land(ARMIES.slice(0, 2), TAICHUNG); cover(FIGHTERS, TAICHUNG); }); at(60, () => march(ARMIES.slice(0, 2), port(TAICHUNG_PORT))); at(110, () => land(ARMIES.slice(2), port(TAICHUNG_PORT)));`,
  'Penghu first, then Taichung': `demand('talks'); suppress(0); at(10, () => land(NEAREST(1), PENGHU)); at(60, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
  'Kinmen only, limited aim': `demand('talks'); land(NEAREST(2), KINMEN);`,
  'air first with both battle calls': `demand('talks'); suppress(0); policy.calls = true; at(30, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
  'air first, land at Tamsui for Taipei': `demand('talks'); suppress(0); at(30, () => { land(ARMIES, TAMSUI); cover(FIGHTERS, TAMSUI); });`,
  'combined: blockade, air, feint, port, calls': `demand('talks'); blockade(); policy.calls = true; at(120, () => suppress(120)); at(140, () => feint(TAOYUAN)); at(152, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); }); at(200, () => march(ARMIES, port(TAICHUNG_PORT)));`,
  'wings forward, air first, Taichung': `demand('talks'); forward(); suppress(12); at(40, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
  'sea control first, then Taichung': `demand('talks'); hunt(); at(36, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
  'wings forward, air and sea first, port': `demand('talks'); forward(); hunt(); suppress(12); at(40, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); }); at(90, () => march(ARMIES, port(TAICHUNG_PORT)));`,
  'mass on the coast, wings forward, air first': `demand('talks'); forward(); ARMIES.forEach((id, i) => march([id], [[118.1, 24.55], [119.3, 25.95], [118.7, 24.85]][i % 3])); at(60, () => suppress(60)); at(90, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); }); at(140, () => march(ARMIES, port(TAICHUNG_PORT)));`,
  'demand surrender, air first, Taichung': `demand('surrender'); suppress(0); at(30, () => { land(ARMIES, TAICHUNG); cover(FIGHTERS, TAICHUNG); });`,
};

/** Runs in the page: helpers that give orders through window.proto exactly as the player's drags do, then the clock. */
function runPlan([name, body, places]) {
  const P = proto, s = P.s;
  const CHN = (arm) => s.units.filter((u) => u.side === 'CHN' && u.arm === arm && !u.dead).map((u) => u.id);
  const ARMIES = CHN('army').filter((id) => !/Airborne/.test(s.units[id].name)).sort((a, b) => s.units[a].x - s.units[b].x).reverse();
  const FIGHTERS = CHN('air').filter((id) => !/Army Aviation|Special Mission/.test(s.units[id].name));
  const ROCKETS = CHN('missile');
  const FLEETS = CHN('fleet').filter((id) => !/Submarine/.test(s.units[id].name));
  const at = (h, fn) => events.push([h, fn]);
  const events = [];
  const policy = { escort: 'pass', calls: false };
  const toLL = (p) => (Array.isArray(p) ? p : P.lonlatOfPt(p));
  const demand = (d) => P.demand(d);
  const order = (ids, ll) => { const [lon, lat] = toLL(ll); P.order(ids, lon, lat); };
  /** A landing: the armies go, and the fleets not blockading patrol the sea off the beach to guard the crossing. */
  const land = (ids, ll) => { order(ids, ll); const [lon, lat] = toLL(ll); const free = FLEETS.filter((id) => !['blockade'].includes(s.units[id].posture) && !(s.units[id].orders[0] && s.units[id].orders[0].verb === 'blockade')); P.order(free, lon - 0.45, lat); };
  const march = order, cover = order;
  const port = (name) => s.sites[P.site(name)];
  const NEAREST = (n) => ARMIES.slice().sort((a, b) => s.units[b].x - s.units[a].x).slice(0, n);
  let rk = 0;
  const salvo = (site) => { const k = s.sites[P.site(site)]; const ok = ROCKETS.filter((id) => Math.hypot(s.units[id].x - k.x, s.units[id].y - k.y) <= s.units[id].range); const id = ok[rk++ % ok.length]; P.orderSite([id], k.id); };
  const salvoes = (names, h0) => names.forEach((n, i) => at(h0 + Math.floor(i / ROCKETS.length) * 5, () => salvo(n)));
  /** Air first: salvoes on the three SAM batteries and the fighter fields, then wings strike what is left. */
  const suppress = (h0) => {
    salvoes(['Air defence centre', 'Air defence north', 'Air defence south', 'Ching Chuang Kang', 'Chiayi', 'Hsinchu Air', 'Tainan Air', 'Hualien', 'Air defence centre', 'Ching Chuang Kang'], h0);
    at(h0 + 12, () => FIGHTERS.slice(0, 3).forEach((w, i) => P.orderSite([w], P.site(['Air defence centre', 'Ching Chuang Kang', 'Chiayi'][i]))));
  };
  /** Move the fighter wings up to the four Fujian fields, three or so to a field. */
  const forward = () => { const f = ['Longtian', 'Huian', 'Fuzhou Air', 'Quanzhou']; FIGHTERS.forEach((w, i) => P.orderSite([w], P.site(f[i % f.length]))); };
  /** Sea control: every fleet goes after the nearest Taiwanese fleet it knows of. */
  const hunt = () => { const foes = s.units.filter((u) => u.side === 'TWN' && u.arm === 'fleet' && !u.dead && u.seen).map((u) => u.id); FLEETS.forEach((f, i) => foes.length && P.orderUnit([f], foes[i % foes.length])); };
  const lanes = {};
  const blockade = () => { P.order(FLEETS.slice(0, 2), ...lanes.T); P.order(FLEETS.slice(2, 4), ...lanes.K); };
  /** A feint: one empty RO-RO group sails at a beach as if loaded, then turns for home. */
  const feint = (ll) => {
    const lifts = CHN('lift').filter((id) => s.units[id].carrying < 0 && /RO-RO/.test(s.units[id].name)).slice(0, 1);
    const [lon, lat] = toLL(ll);
    P.order(lifts, lon - 0.3, lat);
    at(Math.round(s.t) + 16, () => lifts.forEach((id) => P.order([id], ...P.lonlatOfPt(s.units[id].home))));
  };
  const names = ['ARMIES', 'FIGHTERS', 'ROCKETS', 'FLEETS', 'at', 'policy', 'demand', 'land', 'march', 'cover', 'port', 'NEAREST', 'salvo', 'salvoes', 'suppress', 'blockade', 'feint', 'lanes', 'forward', 'hunt'];
  new Function(...names, `${places}; lanes.T = LANE_T; lanes.K = LANE_K; ${body}`)(ARMIES, FIGHTERS, ROCKETS, FLEETS, at, policy, demand, land, march, cover, port, NEAREST, salvo, salvoes, suppress, blockade, feint, lanes, forward, hunt);
  const t0 = performance.now();
  const called = new Set();
  for (let h = 0; h < 24 * 60 && !s.over; h++) {
    for (const [eh, fn] of events) if (eh === h) fn();
    if (s.pending) policy.escort === 'fire' ? P.fireOnEscort() : P.letPass();
    if (s.offer) P.decline();
    if (policy.calls) {
      const bt = P.battle();
      if (bt && !called.has(bt.id)) { called.add(bt.id); P.commit(); }
      if (bt && s.t - bt.t0 > 6) {
        const own = [...bt.start.keys()].filter((id) => s.units[id].side === 'CHN' && !s.units[id].dead && s.units[id].battle === bt.id);
        const o = own.length && P.oddsAt(own, P.lonlatOfPt(bt));
        if (o && o.ratio < 0.55 && !called.has(`p${bt.id}`)) { called.add(`p${bt.id}`); P.pullBack(); }
      }
    }
    P.run(1);
  }
  const held = s.sites.filter((k) => k.owner === 'TWN' && k.holder === 'CHN' && k.weight > 0);
  return {
    name, day: +(s.t / 24).toFixed(1), result: s.over ? s.over.text : 'no end in 60 days', winner: s.over ? s.over.winner : 'none',
    chnLost: Math.round(s.casualties.CHN), twnLost: Math.round(s.casualties.TWN), usLost: Math.round(s.casualties.USA),
    wills: Object.fromEntries(Object.entries(s.wills).map(([k, v]) => [k, +v.toFixed(1)])), held: held.map((k) => k.name), lng: +s.lng.toFixed(1),
    missiles: s.missiles, interceptors: Math.round(s.interceptors), liftLost: Math.round(s.liftLost), usWar: s.war.USA, jpnWar: s.war.JPN,
    battles: s.battles.filter((b) => b.result).map((b) => ({ text: b.result.text, factor: b.result.why[0] ? b.result.why[0].name : 'none', explained: b.result.explained })),
    ms: Math.round(performance.now() - t0), simHours: +s.t.toFixed(1), chronicle: s.chronicle.map((l) => `${(l.t / 24).toFixed(2)} ${l.text}`),
  };
}

(async () => {
  const browser = await chromium.launch();
  const results = [];
  for (const [name, body] of Object.entries(PLANS)) {
    if (only && !name.includes(only)) continue;
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.stack || e.message));
    await page.goto(url + tune);
    await page.waitForFunction(() => window.proto);
    const r = await page.evaluate(runPlan, [name, body, PLACES]);
    r.errors = errors;
    results.push(r);
    console.log(`${r.name.padEnd(46)} day ${String(r.day).padStart(5)}  ${r.result.padEnd(52)} CHN lost ${String(r.chnLost).padStart(7)}  TWN lost ${String(r.twnLost).padStart(7)}  held ${r.held.length}  ${r.ms} ms${errors.length ? '  ERRORS ' + errors[0] : ''}`);
    await page.close();
  }
  fs.writeFileSync(out, JSON.stringify(results, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
