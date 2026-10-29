// Taipei's panel says in plain words what Taiwan's people believe, with the poll behind each share.
// Then, playing China, Taiwan is blockaded (a shortcut through the engine; blockade.cjs drives the
// drag) and the months are fast-forwarded. A besieged public blames the attacker and its government
// stands (engine blameAttacked), so to reach the protest and fall views Taiwan's people are set to
// blame their own government as if no enemy had caused the hardship: protests spread, the panel
// turns red with a why-chain naming the hardship, and the government falls.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const openTaipei = async () => {
    // Pause first: columns sailing past would otherwise cross the open ground before the click lands.
    await page.click('#bar button[data-speed="0"]');
    await game(() => window.game.zoomTo('Taipei', 120));
    await page.waitForTimeout(100);
    await mouse.click(await game(() => window.game.groundPoint('Taipei')));
    return game(() => window.game.panelText());
  };
  const nationCard = async () => {
    await page.click('#bar button[data-speed="0"]');
    await page.locator('#hand button.nation').click();
    return game(() => window.game.panelText());
  };
  /** Fast-forwards five days at a time until a line matches, and returns every line told. */
  const until = async (re, days) => {
    let seen = '';
    for (let d = 0; d < days && !re.test(seen); d += 5) {
      await game(() => window.game.advance(5));
      seen += (await game(() => window.game.heard().join('\n'))) + '\n';
    }
    return seen;
  };

  await page.selectOption('#who', { label: 'Play Taiwan' });
  const before = await openTaipei();
  log('panel:', before.replace(/\n/g, ' | '));
  // Each seed starts within the poll's 3-point margin of error (engine beliefs.ts POLL_MOE), plus a point of rounding.
  const near = (re, poll, what) => {
    const m = re.exec(before);
    assert(m && Math.abs(Number(m[1]) - poll) <= 4, `${what}: within the margin of ${poll}%, got ${m ? m[1] : 'nothing'}`);
    return Number(m[1]);
  };
  const backing = near(/(\d+)% back the government/, 48, 'Taipei\'s panel gives backing for the government from the TPOF poll');
  const war = near(/(\d+)% would back a war to defend Taiwan/, 68, 'at peace it gives the share who would back a war to defend Taiwan');
  near(/(\d+)% see themselves as Taiwanese, not Chinese/, 62, 'Taiwan\'s identity share shows, where polls find a rival identity');
  log('start:', backing, war);
  await page.locator('#panel .row', { hasText: 'back the government' }).click();
  const whyPoll = await page.locator('#panel .why').innerText();
  log('why:', whyPoll);
  assert(/Taiwanese Public Opinion Foundation/.test(whyPoll), 'the why-chain names the poll the share starts from');
  await shot('peace');
  assert(/\d+% of your people back the government; \d+% would back a war to defend the nation\./.test(await nationCard()), 'the nation card sums up the people in one sentence');

  await page.selectOption('#who', { label: 'Play China' });
  // A full blockade, air cover included as tools/scenario.ts 'blockade-taiwan' gives it: war, then every fleet of China's
  // eastern and southern ports sails to the sea zones Taiwan's import lanes cross. Three fleets alone are driven off by
  // Taiwan and its friends, and fleets spread over Taiwan's coastal waters leave half its gas lanes open.
  const sailed = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, chn = sim.player;
    const twn = g.owners.findIndex((o) => o.iso === 'TWN');
    sim.params.blameAttacked = 1;
    const id = (n) => g.regions.find((r) => r.name === n).id;
    sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, id('Quanzhou'), 'fleet'), coast: id('Kaohsiung') } });
    // Air cover as the scenario's blockade gives it (tools/scenario.ts airCover): wings in reach of Taipei on support.
    const tpe = id('Taipei'), f = s.forms, near = (r) => Math.hypot((g.regions[r].lon - g.regions[tpe].lon) * Math.cos((g.regions[tpe].lat * Math.PI) / 180), g.regions[r].lat - g.regions[tpe].lat) * 111 <= sim.params.airRangeKm;
    const wings = [];
    for (let i = 0; i < f.alive.length; i++) if (f.alive[i] && f.owner[i] === chn && f.arm[i] === 2 && near(f.region[i])) wings.push({ slot: i, gen: f.gen[i] });
    sim.order({ owner: chn, origin: 'will', act: { verb: 'posture', forms: wings, posture: 'support' } });
    const zones = [...new Set(g.lanes.filter((l) => l.purpose === 'import' && s.holder[l.to] === twn).flatMap((l) => l.via))];
    const ports = g.regions.filter((r) => r.lon > 115 && r.lat < 32 && window.game.truth(r.name, 'CHN', 1) > 0).map((r) => r.id);
    return ports.flatMap((from) => zones.map((to) => sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: sim.pick(chn, from, 'fleet', 1 / zones.length), to } }).ok))
      .filter(Boolean).length;
  });
  log('fleets sent to the zones Taiwan\'s import lanes cross:', sailed);
  assert(sailed > 3, 'China\'s fleets sail for Taiwan\'s sea lanes');
  const protests = await until(/Protests and strikes spread in Taiwan/, 250);
  log('day', await game(() => window.game.day()), 'told:', [...new Set(protests.split('\n'))].join(' | '));
  assert(/Protests and strikes spread in Taiwan: only \d+% back the government\./.test(protests), 'protests raise a line once backing falls below a quarter');

  await page.selectOption('#who', { label: 'Play Taiwan' });
  // What is told reads the nation's share; Taipei's own row can sit a point above it for a few days.
  let angry = await openTaipei();
  for (let i = 0; i < 6 && !/(^|\n)(1\d|2[0-4]|\d)% back the government/.test(angry); i++) {
    await game(() => window.game.advance(5));
    angry = await openTaipei();
  }
  log('panel:', angry.replace(/\n/g, ' | '));
  assert(/Protests and strikes are costing output\./.test(await nationCard()), 'the nation card says what the protests cost');
  angry = await openTaipei();
  assert(/back the government\s+falling/.test(angry), 'the row says which way backing is going');
  const cls = await page.locator('#panel .row', { hasText: 'back the government' }).locator('span').last().getAttribute('class');
  assert(cls === 'bad', 'backing below the protest line is marked red');
  await page.locator('#panel .row', { hasText: 'back the government' }).click();
  const whyNow = await page.locator('#panel .why').innerText();
  log('why now:', whyNow);
  assert(/short of food|fallen off|energy|back the war|costs \d+% more|ran short/.test(whyNow), 'the why-chain names what turned people against the government');
  await shot('protests');

  await page.selectOption('#who', { label: 'Play China' });
  const fell = await until(/Taiwan's government fell/, 250);
  log('day', await game(() => window.game.day()), 'told:', [...new Set(fell.split('\n'))].join(' | '));
  assert(/Taiwan's government fell: its people turned against it\. The new government offers peace to its enemies\./.test(fell), 'the government falls and its successor offers peace');
  const offer = await game(() => { const s = window.game.sim, g = s.world.geo, O = g.owners.length, t = g.owners.findIndex((o) => o.iso === 'TWN'); return s.world.state.offers[t * O + s.player]; });
  log('Taiwan offers China peace:', offer);
  assert(offer === 1, 'Taiwan\'s new government has offered China peace');
  await shot('fallen');
};
