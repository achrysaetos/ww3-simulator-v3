// play=CHN. Press the 25% tax step in the nation card and the ×2 budget step on the hand's treasury
// row: each step in force is marked and told. A month later the government's backing in Beijing has
// fallen, and its why-chain names the tax.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await page.locator('#hand button.nation').click();
  const on = (root) => page.locator(`${root} .steps button.on`).allInnerTexts();
  const told = async () => (await game(() => window.game.heard().join('\n'))).split('\n').filter(Boolean).pop();
  log('steps before:', await on('#panel'), await on('#hand'));
  assert.deepStrictEqual(await page.locator('#panel .steps').first().locator('button').allInnerTexts(), ['10%', '15%', '20%', '25%'], 'tax steps around the usual 15%');
  assert.deepStrictEqual(await on('#panel'), ['15%', 'none'], 'the usual tax and no relief are in force');
  await page.locator('#panel .steps button', { hasText: '25%' }).click();
  await page.waitForTimeout(100);
  assert.strictEqual(await told(), 'Tax rate 25% from now on.', 'the tax step is told');
  assert.deepStrictEqual(await on('#panel'), ['25%', 'none'], 'the 25% step is marked');
  await page.locator('#hand .steps button', { hasText: '×2' }).click();
  await page.waitForTimeout(100);
  assert.strictEqual(await told(), 'Military budget ×2.0 from now on.', 'the budget step is told');
  assert.deepStrictEqual(await on('#hand'), ['×2'], 'the ×2 step is marked');
  const rate = await game(() => window.game.sim.world.state.setting[window.game.sim.player * 4]);
  log('tax setting', rate);
  assert(Math.abs(rate - 0.25) < 0.005, 'the world taxes at the new rate');
  await shot('steps');

  await game(() => window.game.zoomTo('Beijing', 45));
  await page.waitForTimeout(150);
  await mouse.click(await game(() => window.game.groundPoint('Beijing')));
  const backing = () => game(() => window.game.panelText()).then((t) => Number((/(\d+)% back the government/.exec(t) ?? [])[1]));
  const was = await backing();
  await game(() => window.game.advance(30));
  const now = await backing();
  log('Beijing backing', was, '->', now);
  assert(now < was, 'backing falls under the heavier tax');
  await page.locator('#panel .row', { hasText: 'back the government' }).first().click();
  await page.waitForTimeout(150);
  const chain = await page.locator('#panel .why').first().innerText();
  log('why:', chain.replace(/\n/g, ' | '));
  assert(/China taxes 25% of output, above the \d+% its people are used to/.test(chain), 'the why-chain names the tax and its rate');
  await shot('why-tax');
};
