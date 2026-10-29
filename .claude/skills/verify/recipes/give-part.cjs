// play=KOR. Drag South Korea's fleet onto Kaohsiung and press 3 while dragging: the tag says 30% of
// the fleet goes, the ring leads with the gift, and only that share sails. Its arrival is told once.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  await game(() => window.game.zoomToPoint(125, 29, 12));
  await page.waitForFunction(() => window.game.badges().some((b) => b.owner === 'KOR' && b.arm === 'fleet'), null, { timeout: 5000 }).catch(() => {});
  const fleet = (await game(() => window.game.badges())).filter((b) => b.owner === 'KOR' && b.arm === 'fleet' && b.moving < 0 && b.x < page.viewportSize().width - 380).sort((a, b) => b.total - a.total)[0];
  assert(fleet, 'South Korea has a fleet badge in view');
  const navy = await game((regions) => regions.reduce((t, r) => t + window.game.truth(r, 'KOR', 1), 0), fleet.regions);
  log('fleet', JSON.stringify(fleet), 'ships in its regions', navy);
  const [x, y] = await game(() => window.game.screenPoint('Kaohsiung'));
  await page.mouse.move(fleet.x, fleet.y);
  await page.mouse.down();
  await page.mouse.move((fleet.x + x) / 2, (fleet.y + y) / 2, { steps: 6 });
  await page.mouse.move(x, y, { steps: 6 });
  await page.waitForTimeout(60);
  const all = await game(() => window.game.tag());
  log('tag:', all);
  assert(/^Give to Taiwan · all [\d.,]+k? sailors$/.test(all), 'the tag offers the whole fleet as a gift');
  await page.keyboard.press('3');
  await page.waitForTimeout(60);
  const part = await game(() => window.game.tag());
  log('tag after 3:', part);
  assert(/^Give to Taiwan · 30%, [\d.,]+k? sailors$/.test(part), 'pressing 3 while dragging sends 30%');
  await shot('tag-30');
  await page.mouse.up();
  const buttons = await page.locator('#ring button').allInnerTexts();
  log('ring:', buttons.join(' | '));
  assert.strictEqual(buttons[0], 'Give 30% of these forces to Taiwan', 'the ring leads with the gift the drag implied');
  assert(!(await page.locator('#ring button').first().getAttribute('class')), 'the gift is not the war button');
  assert(/war with Taiwan/.test(buttons[1]), 'the act of war comes second');
  await shot('ring');
  await page.locator('#ring button').first().click();
  const confirm = (await game(() => window.game.heard().join('\n'))).split('\n').pop();
  log('said:', confirm);
  assert(/^Sending a gift to Kaohsiung: Taiwan takes them on arrival\./.test(confirm), 'the gift is confirmed');
  const sent = await game(() => window.game.sim.intents.filter((i) => i.verb === 'give' && i.status === 'moving').reduce((t, i) => t + i.carry[1], 0));
  log('ships sent', sent, 'of', navy);
  assert(Math.abs(sent - 0.3 * navy) < 1, '30% of the fleet sails');
  const orders = await game(() => window.game.sim.intents.filter((i) => i.verb === 'give').length);
  for (let d = 0; d < 30; d++) {
    await game(() => window.game.advance(1));
    const live = await game(() => window.game.sim.intents.filter((i) => i.verb === 'give' && i.status === 'moving').length);
    if (!live) break;
  }
  const told = (await game(() => window.game.heard().join('\n'))).split('\n').filter((t) => t === 'The gift reached Kaohsiung.').length;
  log('gift orders', orders, 'arrivals told', told);
  assert(orders > 1, 'the badge sent one order from each of its regions');
  assert.strictEqual(told, 1, 'the arrival is told once');
  await shot('arrived');
};
