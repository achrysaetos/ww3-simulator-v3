// play=CHN. China lands the Fuzhou army on Keelung by drag, which starts the war. Once Keelung is
// China's its panel has an unrest line: how many of its people resist, and whether China's garrison
// is big enough to hold them down (20 troops per 1,000 who resist). The China forces row's why-chain
// is logged a day on, before the garrison has all surrendered: a garrison short of what it needs loses people to the resistance.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const settle = () => page.waitForTimeout(400);
  await game(() => window.game.zoomToPoint(120.5, 25.6, 70));
  await settle();
  const army = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Fuzhou') && b.moving < 0);
  assert(army, 'the Fuzhou army badge is in view');
  const [x, y] = await game(() => window.game.screenPoint('Keelung'));
  await page.mouse.move(army.x, army.y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  await page.waitForTimeout(60);
  log('tag:', await game(() => window.game.tag()));
  await page.mouse.up();
  await page.locator('#ring button.danger').click();
  const held = () => game(() => { const w = window.game.sim.world; return w.geo.owners[w.state.holder[window.game.regionId('Keelung')]].iso; });
  for (let d = 0; d < 20 && (await held()) !== 'CHN'; d++) await game(() => window.game.advance(1));
  assert.equal(await held(), 'CHN', 'Keelung falls to the landing');
  await game(() => window.game.advance(1));
  await game(() => window.game.zoomTo('Keelung', 400));
  await settle();
  await mouse.click(await game(() => window.game.groundPoint('Keelung')));
  await settle();
  const panel = await game(() => window.game.panelText());
  log('Keelung panel:', panel.replace(/\n/g, ' | '));
  assert(/Unrest\s+[\d.,]+k? resisters; your garrison of [\d.,]+k? (holds them down|is short of the [\d.,]+k? it needs)/.test(panel), 'the panel has the unrest line: resisters and the garrison against what it needs');
  await shot('unrest-line');
  await game(() => window.game.advance(1));
  await settle();
  await page.locator('#panel .row', { hasText: /^China forces/ }).click();
  const why = await page.locator('#panel .why').innerText();
  log('China forces why:', why);
  await shot('forces-why');
};
