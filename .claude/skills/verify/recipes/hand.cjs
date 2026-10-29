// play=CHN. The hand's scarce things are spent by dragging them onto the map, and their counts fall.
// The treasury dropped on Japan is a gift; dropped on Quanzhou with key 6 it builds a factory there.
// The reservists dropped on Quanzhou raise a battalion: a token reads "Forming N of 600" while they
// report (its italics not repeating the count), then the Quanzhou Reserve Battalion stands there, as its
// own token at the strait view too. The military budget is a row of steps
// under the treasury. No slider is left anywhere, and a district card has no build chips.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const state = (fn) => game(fn);
  const money = () => state(() => window.game.hand()[0]);
  const pool = () => state(() => window.game.hand()[1]);
  const rowBox = async (what) => {
    const b = await page.locator(`#hand [data-hand="${what}"]`).boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  /** Presses on a hand row, carries it to a district, presses `keys` on the way, reads and shoots the tag, and lets go unless `hold`. */
  const drag = async (what, to, label, keys = []) => {
    const from = await rowBox(what), at = await game((n) => window.game.groundPoint(n), to);
    await page.mouse.move(from[0], from[1]);
    await page.mouse.down();
    await page.mouse.move((from[0] + at[0]) / 2, (from[1] + at[1]) / 2, { steps: 6 });
    await page.mouse.move(at[0], at[1], { steps: 6 });
    for (const k of keys) await page.keyboard.press(k);
    await page.mouse.move(at[0] + 1, at[1], { steps: 1 });
    await page.waitForTimeout(80);
    const tag = await game(() => window.game.tag());
    await shot(label);
    await page.mouse.up();
    await page.waitForTimeout(120);
    return tag;
  };
  const lastTold = async () => (await game(() => window.game.heard().join('\n'))).split('\n').filter(Boolean).pop();

  const hand = await page.locator('#hand').innerText();
  log('hand:', hand.replace(/\n+/g, ' | '));
  assert.strictEqual(await page.locator('#hand [data-hand]').count(), 2, 'the treasury and the reservists are picked up from the hand');
  assert.deepStrictEqual(await page.locator('#hand .steps button').allInnerTexts(), ['×0.5', '×1', '×2', '×3'], 'the military budget is four steps on the treasury row');
  assert(await page.locator('#hand .steps button.on', { hasText: '×1' }).count(), 'the peacetime budget is the step in force');
  await page.locator('#hand button.nation').click();
  await page.waitForTimeout(100);
  assert.strictEqual(await page.locator('input[type=range]').count(), 0, 'no slider is left in the nation card');
  assert.strictEqual(await page.locator('#panel button[data-craft="aid"]').count(), 0, 'the gift chip is gone: the treasury is the gift');
  assert(/Tax/.test(await page.locator('#panel .steps').first().innerText()), 'tax is a row of steps in the nation card');
  await shot('nation-card');
  await game(() => window.game.zoomTo('Quanzhou', 140));
  await page.waitForTimeout(150);
  await mouse.click(await game(() => window.game.groundPoint('Quanzhou')));
  await page.waitForTimeout(150);
  assert.strictEqual(await page.locator('#panel button[data-build]').count(), 0, 'a district card has no build chips');
  await page.keyboard.press('Escape');

  await game(() => window.game.zoomToPoint(125, 30, 40));
  await page.waitForTimeout(200);
  const gave0 = await money();
  const giftTag = await drag('treasury', 'Fukuoka', 'gift-tag');
  log('gift tag:', giftTag, '| told:', await lastTold());
  assert(/^Give Japan \$[\d.]+bn from your treasury$/.test(giftTag), 'the treasury over Japan offers a gift');
  const gift = gave0 - (await money());
  log('treasury fell by', gift);
  assert(gift > 1e9, 'the gift leaves the treasury at once');

  await game(() => window.game.zoomTo('Quanzhou', 140));
  await page.waitForTimeout(200);
  const buildTag = await drag('treasury', 'Quanzhou', 'build-tag', ['6']);
  log('build tag:', buildTag, '| told:', await lastTold());
  assert(/^Build a factory at Quanzhou · \$[\d.]+bn, about \d+ (months|years?) · keys 1 to 7 pick what$/.test(buildTag), 'key 6 picks a factory on the tag');
  assert(/^Building a factory at Quanzhou: /.test(await lastTold()), 'letting go starts the factory');
  const building = () => state(() => { const g = window.game.sim.world.geo, s = window.game.sim.world.state; return s.building[window.game.regionId('Quanzhou') * 7 + 5] === window.game.sim.player; });
  assert(await building(), 'the engine has the factory under way');

  const away = await drag('reservists', 'Taichung', 'raise-refused');
  log('refused tag:', away);
  assert.strictEqual(away, 'Cannot raise a battalion here: battalions are raised in your own towns', 'reservists cannot be raised on foreign ground');
  const pool0 = await pool(), money0 = await money();
  const raiseTag = await drag('reservists', 'Quanzhou', 'raise-tag');
  log('raise tag:', raiseTag, '| told:', await lastTold());
  assert.strictEqual(raiseTag, 'Raise a battalion of 600 reservists at Quanzhou · 30 days · $12.0m from the treasury', 'the tag says the battalion, its days and its cost');
  assert(/^Raising the Quanzhou Reserve Battalion: its reservists report over 30 days\.$/.test(await lastTold()), 'what is told says it is raising');
  const forming = async () => (await game(() => window.game.labels())).names.find((n) => /^Forming /.test(n.name));
  const first = await forming();
  log('forming label:', JSON.stringify(first));
  assert(first && first.name === 'Forming 0 of 600' && first.regions.includes('Quanzhou'), 'a token at Quanzhou reads Forming 0 of 600');

  await game(() => window.game.advance(10));
  await page.waitForTimeout(250);
  const mid = await forming();
  const reported = pool0 - (await pool());
  log('day 10:', JSON.stringify(mid), 'reservists down', reported, 'hand:', (await page.locator('#hand').innerText()).replace(/\n+/g, ' | '));
  assert.strictEqual(mid?.name, 'Forming 200 of 600', 'ten days in, 200 of 600 have reported');
  assert(!/\d/.test(mid.note), `the italics under it do not repeat the count (${mid.note})`);
  assert(Math.abs(reported - 200) < 1, 'the reservists in the hand fell by 200');
  assert(money0 - (await money()) > 200 * 20000, 'the treasury paid for them, and for the factory');
  await shot('forming');
  await page.mouse.click(mid.x, mid.y);
  await page.waitForTimeout(150);
  const card = await game(() => window.game.panelText());
  log('card:', card.replace(/\n+/g, ' | '));
  assert(/Quanzhou Reserve Battalion/.test(card) && /200 of 600/.test(card), 'its card names the battalion and the count reported');
  await shot('forming-card');
  await page.keyboard.press('Escape');

  const before = await money();
  await game(() => window.game.advance(1));
  const steady = before - (await money());
  await page.locator('#hand .steps button', { hasText: '×3' }).click();
  await page.waitForTimeout(80);
  assert(/Military budget ×3\.0 from now on\./.test(await lastTold()), 'the step is told');
  const before3 = await money();
  await game(() => window.game.advance(1));
  const raised = before3 - (await money());
  log('treasury spent a day at x1', steady, 'at x3', raised);
  assert(raised > steady + 1e8, 'a step up the budget spends the treasury faster');
  assert(await page.locator('#hand .steps button.on', { hasText: '×3' }).count(), 'the step in force is marked');

  await game(() => window.game.advance(22));
  await game(() => window.game.zoomTo('Quanzhou', 300));
  await page.waitForTimeout(300);
  const names = (await game(() => window.game.labels())).names;
  assert(!names.some((n) => /^Forming /.test(n.name)), 'nothing is forming once the 30 days are up');
  const done = (await game(() => window.game.badges())).find((b) => b.name === 'Quanzhou Reserve Battalion');
  log('day 33, the battalion:', JSON.stringify(done && { total: done.total, regions: done.regions }));
  assert(done && done.total > 595 && done.total < 650 && done.regions.includes('Quanzhou'), 'the Quanzhou Reserve Battalion stands at Quanzhou with its 600, and the call-up under the ×3 budget now tops it up like any other');
  assert(await building(), 'the factory is still being built');
  await game(() => window.game.zoomTo('Quanzhou', 136));
  await page.waitForTimeout(300);
  const strait = (await game(() => window.game.badges())).find((b) => b.name === 'Quanzhou Reserve Battalion');
  assert(strait && strait.regions.includes('Quanzhou'), 'at the strait view the raised battalion still stands as its own token at Quanzhou');
  await shot('raised-strait');
  await shot('raised');
};
