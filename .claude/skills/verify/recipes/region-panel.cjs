// Click a region on the map, read its panel, open a why-chain, and check fog on a foreign region.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Shanghai', 60));
  await shot('zoomed');
  await mouse.click(await game(() => window.game.screenPoint('Shanghai')));
  const own = await game(() => window.game.panelText());
  log('panel:', own.replace(/\n/g, ' | '));
  assert(/Shanghai/.test(own) && /Public mood/.test(own) && /Food in store/.test(own), 'own region panel shows mood and food');
  await page.locator('#panel .row', { hasText: 'Food in store' }).click();
  const whyText = await page.locator('#panel .why').innerText();
  log('why:', whyText);
  assert(whyText.length > 10, 'why-chain opens under the clicked row');
  await shot('why-open');
  assert(/Treasury|National debt/.test(own), 'own region panel shows the treasury');
  await page.locator('#panel .row', { hasText: /Treasury|National debt/ }).click();
  const moneyWhy = await page.locator('#panel .why').innerText();
  log('treasury why:', moneyWhy);
  assert(moneyWhy.length > 10, 'the treasury row explains itself');
  await mouse.click(await game(() => window.game.screenPoint('Taipei')));
  const foreign = await game(() => window.game.panelText());
  log('foreign panel:', foreign.replace(/\n/g, ' | '));
  assert(/Taipei/.test(foreign) && !/Public mood/.test(foreign), 'foreign region hides inner state');
  await shot('foreign');
};
