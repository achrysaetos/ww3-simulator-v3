// Press the speed buttons and watch the date move; pause stops it.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const d0 = await page.locator('#date').innerText();
  await page.locator('#bar button[data-speed="30"]').click();
  await page.waitForTimeout(2000);
  const d1 = await page.locator('#date').innerText();
  const day1 = await game(() => window.game.day());
  log('date', d0, '->', d1, 'day', day1);
  assert(day1 >= 40, `a month a second runs about 60 days in 2 s (got ${day1})`);
  await page.locator('#bar button[data-speed="0"]').click();
  const paused = await game(() => window.game.day());
  await page.waitForTimeout(700);
  assert.strictEqual(await game(() => window.game.day()), paused, 'pause stops the clock');
  await shot('paused');
};
