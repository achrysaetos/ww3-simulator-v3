// Play Taiwan: read Taipei's goods as days left and prices, press an LNG terminal, then let a Chinese
// blockade run a month and watch the gas row run dry and its why-chain name the closed lane.
// Run with the query play=TWN.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const row = (text, label) => (text.split('\n').find((l) => l.startsWith(label)) ?? '');
  await game(() => window.game.zoomTo('Taipei', 120));
  await mouse.click(await game(() => window.game.groundPoint('Taipei')));
  const before = await game(() => window.game.panelText());
  log('Taipei day 0:', before.replace(/\n/g, ' | '));
  for (const good of ['Food', 'Fuel', 'Gas']) assert(new RegExp(`(^|\\n)${good}\\n?\\s*\\d+ days`).test(before), `${good} shows as days left`);
  const hand = await page.locator('#hand').innerText();
  assert(/Missiles\n?\s*[\d.,]+(k|m)?/.test(hand) && /Interceptors\n?\s*[\d.,]+(k|m)?/.test(hand) && !/Munitions|Shells/.test(hand), 'the hand counts the rounds in its formations\' magazines, missiles and interceptors');
  await page.locator('#panel .row', { hasText: /^Gas/ }).click();
  const why0 = await page.locator('#panel .why').innerText();
  log('gas why day 0:', why0);
  assert(/lasts (\d+ days|under a day) at today's use/.test(why0), 'the gas row explains its days left');
  await shot('goods-day0');

  const at = await game(() => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, twn = g.owners.findIndex((o) => o.iso === 'TWN');
    return g.regions[g.sites.find((x) => x.kind === 'terminal' && s.holder[x.region] === twn).region].name;
  });
  await game((name) => window.game.zoomTo(name, 240), at);
  await page.waitForTimeout(150);
  const terminal = (await game(() => window.game.places())).find((p) => p.kind === 'terminal');
  assert(terminal, `an LNG terminal shows on the map in ${at}`);
  await mouse.click([terminal.x, terminal.y]);
  const place = await game(() => window.game.panelText());
  log('terminal panel:', place.replace(/\n/g, ' | '));
  assert(/LNG terminal/.test(place) && /Lands \d+% of Taiwan's LNG/.test(place), 'the terminal panel says what share of LNG it lands');
  await shot('terminal');

  // Setup through the engine, not the user path: China blockades from three ports, and a month passes.
  await game(() => {
    const s = window.game.sim, chn = s.world.geo.owners.findIndex((o) => o.iso === 'CHN');
    for (const p of ['Quanzhou', 'Shanghai', 'Guangzhou']) s.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: s.pick(chn, window.game.regionId(p), 'fleet'), coast: window.game.regionId('Kaohsiung') } });
  });
  await game(() => window.game.advance(30));
  await game(() => window.game.zoomTo('Taipei', 160));
  await mouse.click(await game(() => window.game.groundPoint('Taipei')));
  const after = await game(() => window.game.panelText());
  log('Taipei day 30:', after.replace(/\n/g, ' | '));
  const gas = row(after.replace(/\n(?=\d|under)/g, ' '), 'Gas');
  log('gas row:', gas);
  assert(/under a day|\b[0-2] days/.test(gas) && /price \+\d+%/.test(gas), 'a month into the blockade Taiwan\'s gas is nearly gone and dear');
  await page.locator('#panel .row', { hasText: /^Gas/ }).click();
  const why = await page.locator('#panel .why').innerText();
  log('gas why day 30:', why);
  assert(/landing \d+% of the gas it normally imports/.test(why) && /denied/.test(why), 'the gas why-chain names the cut imports and the denied lane');
  await shot('gas-why-blockade');
};
