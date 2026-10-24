// Reload to see the help card, check what it teaches, and close it with Escape and then with ×.
const assert = require('assert');
module.exports = async ({ page, shot, log }) => {
  const waitBoot = () => page.waitForFunction(() => window.game && window.game.sim);
  await page.reload();
  await waitBoot();
  assert(await page.locator('#help').isVisible(), 'the help card shows on boot');
  const text = await page.locator('#help').innerText();
  log('help:', text.replace(/\n/g, ' | '));
  for (const word of ['Drag', 'Click', 'Space', 'peace']) assert(text.includes(word), `the card explains ${word}`);
  await shot('help');
  await page.keyboard.press('Escape');
  assert(!(await page.locator('#help').isVisible()), 'Escape closes the card');
  await page.reload();
  await waitBoot();
  await page.locator('#help .close').click();
  assert(!(await page.locator('#help').isVisible()), '× closes the card');
  await shot('closed');
};
