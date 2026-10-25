// Click a region on the map, read its panel, open a why-chain, and check fog on foreign regions:
// China sees Taiwan from orbit as rough counts, and Taiwan, with no satellites, sees nothing inland.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Shanghai', 60));
  await shot('zoomed');
  // Formation chips sit on district centres, so click open ground in the district, as a player would.
  const centre = await game(() => window.game.screenPoint('Shanghai'));
  let own = '';
  for (const [dx, dy] of [[0, 0], [-30, 10], [-25, -20], [20, 30], [-40, 30]]) {
    await mouse.click([centre[0] + dx, centre[1] + dy]);
    own = await game(() => window.game.panelText());
    if (/Public mood/.test(own)) break;
  }
  log('panel:', own.replace(/\n/g, ' | '));
  assert(/Province · China|Municipality · China/.test(own) && /Public mood/.test(own) && /Food in store/.test(own), 'own region panel shows mood and food');
  assert(/Equipment\s+\d[\d.k]* armour/.test(own), 'own forces list their equipment');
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
  assert(/Taipei|Taiwan/.test(foreign) && !/Public mood/.test(foreign), 'foreign place hides inner state');
  assert(!/Equipment/.test(foreign), 'foreign forces show no equipment');
  await shot('foreign');
  // Clicking Taipei lands on Taiwan's army chip: its panel gives the count China can see.
  const rough = foreign.match(/(?:Taiwan forces\s+about |~)([\d.]+)(k|m)\s*\|?\s*troops/);
  assert(rough && /^[1-9]0*$/.test(rough[1]), 'China sees Taiwan\'s troops from orbit, to one significant figure');
  await page.selectOption('#who', { label: 'Play Taiwan' });
  await game(() => window.game.select('Chengdu'));
  const blind = await game(() => window.game.panelText());
  log('Taiwan on Chengdu:', blind.replace(/\n/g, ' | '));
  assert(/Chengdu/.test(blind) && !/China forces/.test(blind), 'Taiwan, with no imaging satellites, cannot see the forces inland in China');
};
