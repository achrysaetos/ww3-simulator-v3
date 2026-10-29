// Drag your flag onto another nation's district to aim to take it: the aim block at the top of the
// margin names the aim and what stands in the way, as your nation has seen it, and keeps counting as
// days pass. Onto your own district the ring offers an aim to protect it (or an evacuation, levers.cjs). The block's close button drops the aim.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomToPoint(120.6, 24.6, 150));
  await page.waitForTimeout(200);
  assert.strictEqual((await page.locator('#aim-body').innerText()).trim(), 'No aim', 'no aim at the start');
  const flag = await page.locator('#flag').boundingBox();
  const taipei = await game(() => window.game.groundPoint('Taipei'));
  await mouse.drag([flag.x + flag.width / 2, flag.y + flag.height / 2], taipei);
  await page.waitForTimeout(200);
  const strip = await page.locator('#aim').innerText();
  log('strip:', strip.replace(/\n+/g, ' | '));
  assert(/Take Taipei/.test(strip), 'the strip names the aim');
  assert.equal(await page.locator('#aim .ob').count(), 5, 'five obstacles for a crossing: defenders, warships, air defence, the air off the beach, weather');
  assert(/land .* at a time/.test(strip), 'the defenders are set against the lift in reach');
  assert(/crossing window/.test(strip), 'the weather window is counted');
  assert(/air over the .*, as seen/.test(strip), 'who holds the air off the beach is read, as seen');
  const days = async () => Number(/(\d+)\s*days?\s*\n?\s*until/.exec(await page.locator('#aim').innerText())?.[1]);
  const d0 = await days();
  await shot('take-taipei');
  await game(() => window.game.advance(10));
  await page.waitForTimeout(200);
  const d1 = await days();
  log(`crossing window: ${d0} days, after 10 days (advanced through the hook) ${d1}`);
  assert(d1 === d0 - 10 || d0 <= 10, 'the window counts down as days pass');
  await page.locator('#aim .close').click();
  await page.waitForTimeout(100);
  assert.strictEqual((await page.locator('#aim-body').innerText()).trim(), 'No aim', 'the close button drops the aim');
  const fuzhou = await game(() => window.game.groundPoint('Fuzhou'));
  await mouse.drag([flag.x + flag.width / 2, flag.y + flag.height / 2], fuzhou);
  await page.waitForTimeout(200);
  const choices = (await page.locator('#ring').innerText()).split('\n').filter(Boolean);
  log('ring:', choices.join(' | '));
  assert.deepStrictEqual(choices.slice(0, 1), ['Aim to protect Fuzhou'], 'onto your own district the ring leads with the aim to protect it');
  await page.locator('#ring button', { hasText: 'Aim to protect' }).click();
  await page.waitForTimeout(200);
  const own = await page.locator('#aim').innerText();
  log('strip:', own.replace(/\n+/g, ' | '));
  assert(/Protect Fuzhou/.test(own), 'the flag on your own district aims to protect it');
  assert(/back the government/.test(own), 'protecting counts your people\'s backing');
  await shot('protect-fuzhou');
};
