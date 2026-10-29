// Switch to Taiwan and read Taipei in full, with the national levers in Taiwan's nation card; then watch the world: full detail everywhere, no hand, nothing draggable.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await page.selectOption('#who', { label: 'Play Taiwan' });
  await game(() => window.game.zoomTo('Taipei', 300));
  await page.waitForTimeout(100);
  await mouse.click(await game(() => window.game.groundPoint('Taipei')));
  const asTaiwan = await game(() => window.game.panelText());
  log('as Taiwan:', asTaiwan.replace(/\n/g, ' | '));
  assert(/back the government/.test(asTaiwan), 'Taiwan sees Taipei in full');
  await page.locator('#hand button.nation').click();
  assert(/Taiwan\s+Your nation/.test(await game(() => window.game.panelText())) && /Tax rate/.test(await game(() => window.game.panelText())), 'its nation card holds the national levers');
  await shot('taiwan');

  await page.selectOption('#who', { label: 'Watch the world' });
  await mouse.click(await game(() => window.game.groundPoint('Taipei')));
  const watching = await game(() => window.game.panelText());
  log('watching:', watching.replace(/\n/g, ' | '));
  assert(/back the government/.test(watching) && !/Tax rate/.test(watching) && !/at peace with/.test(watching), 'watching shows full detail with no controls or diplomacy');
  assert(await page.locator('#hand').isHidden() && await page.locator('#aim').isHidden(), 'watching has no hand and no aim');
  await game(() => window.game.zoomTo('Taipei', 45));
  const before = await game(() => window.game.sim.intents.length);
  const target = await game(() => window.game.screenPoint('Taipei'));
  const chn = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN')
    .sort((a, b) => Math.hypot(a.x - target[0], a.y - target[1]) - Math.hypot(b.x - target[0], b.y - target[1]))[0];
  await mouse.drag([chn.x, chn.y], target);
  const after = await game(() => window.game.sim.intents.length);
  log('intents before and after a drag while watching', before, after);
  assert.equal(after, before, 'nothing is draggable while watching');
  await shot('watching');
};
