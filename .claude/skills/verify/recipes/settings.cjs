// play=CHN. Drag the tax slider in Beijing's panel to 23%, the military budget slider up and the reserve to half: each
// label follows the thumb while it moves and after it is let go. A month later the government's
// backing in Beijing has fallen, and its why-chain names the tax.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Beijing', 45));
  await page.waitForTimeout(150);
  await mouse.click(await game(() => window.game.groundPoint('Beijing')));
  const label = (k) => page.locator(`label:has(input[data-setting="${k}"]) span`).innerText();
  /** Drags a slider's thumb with the mouse to `to`, returning the label read mid-drag, before letting go. */
  const slide = async (k, to) => {
    const input = page.locator(`input[data-setting="${k}"]`);
    const [min, max, value] = (await Promise.all(['min', 'max', 'value'].map((a) => input.evaluate((el, a) => el[a], a)))).map(Number);
    const box = await input.boundingBox();
    const at = (v) => box.x + 8 + ((v - min) / (max - min)) * (box.width - 16);
    await page.mouse.move(at(value), box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(at(to), box.y + box.height / 2, { steps: 8 });
    const during = await label(k);
    await page.mouse.up();
    return during;
  };
  log('before:', await label(0), '|', await label(1));
  const taxDuring = await slide(0, 0.23);
  log('tax label while dragging:', taxDuring, 'after:', await label(0));
  assert.strictEqual(taxDuring, 'Tax rate 23%', 'the tax label follows the thumb');
  assert.strictEqual(await label(0), 'Tax rate 23%', 'the tax label stays at the new rate');
  const milDuring = await slide(1, 2);
  log('budget label while dragging:', milDuring, 'after:', await label(1));
  assert.strictEqual(milDuring, 'Military budget ×2.0', 'the budget label follows the thumb');
  assert.strictEqual(await label(1), 'Military budget ×2.0', 'the budget label stays');
  const rate = await game(() => window.game.sim.world.state.setting[window.game.sim.player * 3]);
  log('tax setting', rate, 'toasts:', (await page.locator('#toasts').innerText()).replace(/\n/g, ' | '));
  assert(Math.abs(rate - 0.23) < 0.005, 'the world taxes at the new rate');
  const keepDuring = await slide(2, 0.5);
  log('reserve label while dragging:', keepDuring, 'after:', await label(2));
  assert.strictEqual(keepDuring, 'Keep in reserve 50%', 'the reserve label follows the thumb');
  const keep = await game(() => window.game.sim.world.state.setting[window.game.sim.player * 3 + 2]);
  assert(Math.abs(keep - 0.5) < 0.03, 'the world keeps the new share of missiles in reserve');
  await shot('sliders');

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
  assert(/China taxes 23% of output, above the \d+% its people are used to/.test(chain), 'the why-chain names the tax and its rate');
  await shot('why-tax');
};
