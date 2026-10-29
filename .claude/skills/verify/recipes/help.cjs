// Reload to see the help card, check it teaches the game as it is now and fits the screen, and close it with Escape and then with ×.
const assert = require('assert');
module.exports = async ({ page, shot, log }) => {
  const waitBoot = () => page.waitForFunction(() => window.game && window.game.sim);
  await page.reload();
  await waitBoot();
  assert(await page.locator('#help').isVisible(), 'the help card shows on boot');
  const text = await page.locator('#help').innerText();
  log('help:', text.replace(/\n/g, ' | '));
  for (const word of ['Aim', 'flag', 'evacuate', 'Drag', 'rest', 'look over', 'attack ships', 'cover', 'quarantin', 'nuclear threat', 'hand', 'Reservists', 'lens', 'chronicle', 'mark', 'Scroll', 'city', 'Click', 'Space', 'peace']) assert(text.includes(word), `the card explains ${word}`);
  for (const stale of ['habits', 'strip at the top', 'Build line', 'slider']) assert(!text.includes(stale), `the card no longer says ${stale}`);
  const box = await page.locator('#help').boundingBox();
  assert(box.height < 720 * 0.9, `the card fits the screen (${Math.round(box.height)} px)`);
  await shot('help');
  await page.keyboard.press('Escape');
  assert(!(await page.locator('#help').isVisible()), 'Escape closes the card');
  await page.reload();
  await waitBoot();
  await page.locator('#help .close').click();
  assert(!(await page.locator('#help').isVisible()), '× closes the card');
  await shot('closed');
};
