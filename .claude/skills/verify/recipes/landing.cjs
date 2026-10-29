// play=CHN. Drag the Quanzhou army onto Jinhu (Kinmen): the tag gives the first and last wave's days
// and what the ships there land a day; once ordered, the waiting army's card says it waits on lift,
// and the waves come ashore on different days. Then drag the Quanzhou, Shanghai and Guangzhou fleets
// to blockade Kaohsiung, and on 11 April drag the Fuzhou army onto Taichung: it sails on the 30k berths
// of the ferries China requisitioned there at war. The Zhangzhou army, which has no ships, dragged after
// it: the tag says it sails from Quanzhou, where ships wait, and letting go sets it marching there. The
// Putian army dragged last is told the ships in reach carry another order, and letting go orders nothing.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const badgeOf = async (arm, region) => (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === arm && b.regions.includes(region) && b.moving < 0);
  /** Press a badge, move to a region, read the tag, and let go. */
  const dragTo = async (badge, to, label) => {
    const [x, y] = await game((n) => window.game.screenPoint(n), to);
    await page.mouse.move(badge.x, badge.y);
    await page.mouse.down();
    await page.mouse.move((badge.x + x) / 2, (badge.y + y) / 2, { steps: 6 });
    await page.mouse.move(x, y, { steps: 6 });
    await page.waitForTimeout(60);
    const tag = await game(() => window.game.tag());
    log(`${label} tag:`, tag);
    await shot(label);
    await page.mouse.up();
    return tag;
  };
  const told = async () => (await game(() => window.game.heard().join('\n'))).split('\n');

  await game(() => window.game.zoomTo('Quanzhou', 90));
  await page.waitForTimeout(150);
  const quanzhou = await badgeOf('army', 'Quanzhou');
  assert(quanzhou, 'the Quanzhou army badge is in view');
  const DATE = '\\d{1,2} [A-Z][a-z]{2}';
  const waveTag = await dragTo(quanzhou, 'Jinhu', 'waves-tag');
  const waves = waveTag.match(new RegExp(`^Take Jinhu · all [\\d.,]+k? troops · ashore first (${DATE}), last (${DATE})(, the \\w+ sets? the pace)? · (sails from \\w+, )?[\\d.,]+k? berths land [\\d.,]+k? a day( · \\d+ of \\d+ places cannot go)? · means war$`));
  assert(waves && waves[1] !== waves[2], 'the tag gives a first and a later last wave, and what the ships land a day');
  await page.locator('#ring button.danger').click();
  const taking = (await told()).pop();
  log('told:', taking);
  assert(/^Taking Jinhu/.test(taking), 'the landing is ordered');
  const id = await game(() => window.game.sim.intents.filter((i) => i.verb === 'take' && i.origin === 'will').pop().id);
  await game(() => window.game.advance(1));
  const waiting = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Quanzhou'));
  assert(waiting, 'part of the army still waits at Quanzhou after the first day');
  await page.mouse.click(waiting.x, waiting.y);
  await page.waitForTimeout(100);
  const card = await game(() => window.game.panelText());
  log('waiting card:', card.replace(/\n/g, ' | '));
  assert(/Waiting on lift at Quanzhou: it carries [\d.,]+k? a day; [\d.,]+k? wait\./.test(card), 'the card says the troops wait on lift, with berths and troops counted');
  await shot('waiting-on-lift');
  const ashore = [];
  for (let d = 0; d < 6; d++) {
    ashore.push(await game(() => window.game.truth('Jinhu', 'CHN', 0)));
    await game(() => window.game.advance(1));
  }
  log('Chinese troops on Jinhu by day', ashore.map(Math.round).join(', '));
  assert(ashore[0] > 0 && ashore.some((x) => x > ashore[0] * 1.2), 'the first wave is ashore after a day and later waves follow');
  const status = await game((i) => window.game.sim.intents.find((x) => x.id === i).status, id);
  log('order', status);
  await game(() => window.game.zoomTo('Jinhu', 120));
  await page.waitForTimeout(150);
  await shot('kinmen-ashore');

  for (const port of ['Quanzhou', 'Shanghai', 'Guangzhou']) {
    await game(() => window.game.zoomToPoint(118.5, 26.8, 60));
    await page.waitForTimeout(150);
    const fleet = await badgeOf('fleet', port);
    // The landing took Quanzhou's ships as its lift; they stand off Kinmen.
    if (!fleet) { log(`no idle fleet at ${port}`); continue; }
    const tag = await dragTo(fleet, 'Kaohsiung', `blockade-from-${port}`);
    assert(/^Blockade Taiwan's coast/.test(tag), 'the tag says the fleet will blockade');
    if (await page.locator('#ring').isVisible()) await page.locator('#ring button.danger').click();
    log('told:', (await told()).pop());
  }
  const blockading = await game(() => window.game.sim.intents.filter((i) => i.origin === 'will' && i.status === 'moving' && i.carry[1] > 0).length);
  log('blockade orders under way', blockading);
  assert(blockading > 0, 'the fleets sail to blockade');

  await game(() => window.game.advance(97 - window.game.day()));
  // A blockade squadron beaten off Taiwan sails home to a port; if it came home to Putian it rejoins the
  // blockade, so the Putian army below has no ships of its own.
  await game(() => window.game.zoomTo('Putian', 120));
  await page.waitForTimeout(150);
  const home = await badgeOf('fleet', 'Putian');
  if (home) {
    assert(/^Blockade Taiwan's coast/.test(await dragTo(home, 'Kaohsiung', 'putian-fleet-rejoins')), 'the squadron at Putian is sent back to the blockade');
    if (await page.locator('#ring').isVisible()) await page.locator('#ring button.danger').click();
  }
  await game(() => window.game.advance(100 - window.game.day()));
  log('date', await page.locator('#date').innerText());
  assert.strictEqual(await page.locator('#date').innerText(), '11 Apr 2025', 'the drag happens on 11 April 2025');
  await game(() => window.game.zoomTo('Fuzhou', 300));
  await page.waitForTimeout(150);
  const armyAt = async (place) => (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.length === 1 && b.regions[0] === place && b.moving < 0);
  const army = await armyAt('Fuzhou');
  assert(army, 'the Fuzhou army badge is in view');
  log('ships at Fuzhou', await game(() => window.game.truth('Fuzhou', 'CHN', 1)), 'troops', await game(() => window.game.truth('Fuzhou', 'CHN', 0)));
  const ferryTag = await dragTo(army, 'Taichung', 'ferries');
  assert(/ · 3\d(\.\d)?k berths land [\d.,]+k? a day$/.test(ferryTag) && !/sails from/.test(ferryTag), 'the Fuzhou army sails on the 30k berths of the ferries requisitioned there at war');
  log('told:', (await told()).pop());
  await game(() => window.game.zoomTo('Zhangzhou', 300));
  await page.waitForTimeout(150);
  const shipless = await armyAt('Zhangzhou');
  assert(shipless, 'the Zhangzhou army badge is in view');
  const marchTag = await dragTo(shipless, 'Taichung', 'march-to-ships');
  assert(/ · sails from Quanzhou, [\d.,]+k? berths land [\d.,]+k? a day$/.test(marchTag), 'with no ships at Zhangzhou, the tag says the army sails from Quanzhou, where ships wait');
  log('told:', (await told()).pop());
  const marching = await game(() => window.game.sim.intents.filter((i) => i.status === 'moving' && i.verb === 'take' && i.beach >= 0).map((i) => window.game.sim.world.geo.regions[i.path[0]].name));
  log('landings under way from', marching.join(', '));
  assert(marching.includes('Fuzhou') && marching.includes('Zhangzhou'), 'the takes from Fuzhou and Zhangzhou are under way');

  await game(() => window.game.zoomTo('Putian', 300));
  await page.waitForTimeout(150);
  const second = await armyAt('Putian');
  assert(second, 'the Putian army badge is in view');
  const intentsBefore = await game(() => window.game.sim.intents.length);
  const tag = await dragTo(second, 'Taichung', 'no-ships');
  assert(/^No ships at Putian to carry them; those at (Quanzhou|Fuzhou) carry another order$/.test(tag), 'before letting go, the tag says the only ships in reach carry another order');
  assert(!(await page.locator('#ring').isVisible()), 'letting go opens no ring');
  const refused = (await told()).pop();
  log('told:', refused);
  assert.strictEqual(refused, `Cannot take Taichung: ${tag.replace(/^N/, 'n')}.`, 'what is told gives the reason the tag gave');
  const made = await game((n) => window.game.sim.intents.slice(n).length, intentsBefore);
  assert.strictEqual(made, 0, 'no order was made: nothing happened');

};
