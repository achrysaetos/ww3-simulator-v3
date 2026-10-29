// Click a region on the map, read its panel, open a why-chain, open the treasury's why-chain in the nation card, and check fog on foreign regions:
// China knows inland Taiwan from open sources as rough counts, and Taiwan knows inland China the same way.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Shanghai', 60));
  await shot('zoomed');
  await mouse.click(await game(() => window.game.groundPoint('Shanghai')));
  const own = await game(() => window.game.panelText());
  log('panel:', own.replace(/\n/g, ' | '));
  assert(/Shanghai/.test(own) && /back the government/.test(own) && /(^|\n)Food\n?\s*\d+ days/.test(own), 'own region panel shows backing for the government and food in days');
  assert(/Equipment\s+\d[\d.,k]* armour/.test(own), 'own forces list their equipment');
  await page.locator('#panel .row', { hasText: /^Food/ }).click();
  const whyText = await page.locator('#panel .why').innerText();
  log('why:', whyText);
  assert(whyText.length > 10, 'why-chain opens under the clicked row');
  await shot('why-open');
  assert(!/Treasury|National debt|Tax\s|Build\b/.test(own), 'own region panel leaves the treasury and national levers to the nation card');
  await page.locator('#hand button.nation').click();
  await page.locator('#panel .row', { hasText: /Treasury|National debt/ }).click();
  const moneyWhy = await page.locator('#panel .why').innerText();
  log('treasury why:', moneyWhy);
  assert(moneyWhy.length > 10, 'the treasury row explains itself');
  // Taipei is a few pixels across at scale 60, where a press lands on Taiwan's garrison mark; zoom in to reach its ground.
  await game(() => window.game.zoomTo('Taipei', 120));
  await mouse.click(await game(() => window.game.groundPoint('Taipei')));
  const foreign = await game(() => window.game.panelText());
  log('foreign panel:', foreign.replace(/\n/g, ' | '));
  assert(/Taipei · Taiwan/.test(foreign) && /(^|\n)People/.test(foreign) && !/back the government/.test(foreign), 'foreign region shows its people and hides inner state');
  assert(/You are at peace with Taiwan\./.test(foreign), 'the diplomacy line follows');
  assert(!/Equipment\s*\|?\s*\d/.test(foreign), 'foreign equipment shows only as a rough count');
  await shot('foreign');
  const rough = foreign.match(/Taiwan forces\s+about ([\d.,]+)(k|m)? troops/);
  assert(rough && /^[1-9]0*$/.test(rough[1].replace(/,/g, '')), 'China knows Taiwan\'s troops from open sources, to one significant figure');
  await page.selectOption('#who', { label: 'Play Taiwan' });
  await game(() => window.game.select('Chengdu'));
  const shared = await game(() => window.game.panelText());
  log('Taiwan on Chengdu:', shared.replace(/\n/g, ' | '));
  assert(/China forces\s+about/.test(shared) && /Last look\s+open sources/.test(shared), 'Taiwan knows inland China only roughly, from open sources');
};
