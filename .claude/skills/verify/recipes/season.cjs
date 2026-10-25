// The date bar names the season in the strait: heavy seas in January, a crossing window in April.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const season = async () => ({ date: await page.locator('#date').innerText(), text: await page.locator('#season').innerText(), title: await page.locator('#season').getAttribute('title') });
  const jan = await season();
  log('january', JSON.stringify(jan));
  assert.strictEqual(jan.text, 'heavy seas', 'the winter monsoon closes the strait on 1 January');
  assert.match(jan.title, /Taiwan Strait: beach landings and sea lift at \d+% of a calm day/, 'the hint names the sea and the share');
  await shot('january');
  await game(() => window.game.advance(104));
  await page.locator('#bar button[data-speed="1"]').click();
  await page.waitForTimeout(600);
  await page.locator('#bar button[data-speed="0"]').click();
  const apr = await season();
  log('april', JSON.stringify(apr));
  assert.match(apr.date, /Apr 2025/, 'advanced into April');
  assert.strictEqual(apr.text, 'crossing window', 'April is a crossing window');
  await shot('april');
};
