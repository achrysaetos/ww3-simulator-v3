// Play China and land on Taiwan: the United States enters in full, then Japan lets US bases be used, and the toasts say so.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Quanzhou', 45));
  await page.waitForTimeout(100);
  const taipei = await game(() => window.game.screenPoint('Taipei'));
  const army = (await game(() => window.game.badges()))
    .find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Quanzhou'));
  await mouse.drag([army.x, army.y], taipei);
  await page.locator('#ring button.danger').click();
  const told = [];
  for (let d = 0; d < 10; d++) {
    await game(() => window.game.advance(1));
    told.push(...(await page.locator('#toasts .toast').allInnerTexts()));
  }
  const entries = [...new Set(told.filter((x) => /enters the war|now fights you in full/.test(x)))];
  log('entry toasts:', entries);
  const commit = await game(() => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length;
    const o = (iso) => g.owners.findIndex((x) => x.iso === iso);
    return { usa: s.commit[o('USA') * O + o('CHN')], japan: s.commit[o('JPN') * O + o('CHN')], korea: s.stance[o('KOR') * O + o('CHN')] };
  });
  log('commitment against China', commit);
  assert(entries.includes('United States enters the war against you.'), 'the United States enters in full, and the player is told');
  assert(entries.includes('Japan enters the war against you, with air strikes from its bases.'), 'Japan enters limited, and the toast says so');
  assert(commit.usa === 2 && commit.japan === 1, 'the toasts match the commitments');
  assert(!entries.some((x) => /South Korea/.test(x)), 'South Korea stays out');
  await shot('entered');
};
