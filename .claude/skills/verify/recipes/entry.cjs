// Play China and land on Taiwan: the United States enters in full, and its toast says why. Japan lets US
// bases be used only while China fights near its shores; a landing beaten off the beach leaves it out.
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
  let shotTaken = false;
  for (let d = 0; d < 10; d++) {
    await game(() => window.game.advance(1));
    const now = await page.locator('#toasts .toast').allInnerTexts();
    told.push(...now);
    if (!shotTaken && now.some((x) => /^United States enters the war against you: /.test(x))) { await shot('us-enters'); shotTaken = true; }
  }
  const entries = [...new Set(told.filter((x) => /enters the war|now fights you in full|is at war with you/.test(x)))];
  log('entry toasts:', entries);
  const commit = await game(() => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length;
    const o = (iso) => g.owners.findIndex((x) => x.iso === iso);
    return { usa: s.commit[o('USA') * O + o('CHN')], japan: s.commit[o('JPN') * O + o('CHN')], korea: s.stance[o('KOR') * O + o('CHN')] };
  });
  log('commitment against China', commit);
  assert(entries.some((x) => /^United States enters the war against you: .*Taiwan.*\.$/.test(x)), 'the United States enters in full, and the toast names its reason');
  assert(entries.filter((x) => /enters the war/.test(x)).every((x) => /: .+\.$/.test(x)), 'every entry toast names a reason');
  assert.strictEqual(commit.usa, 2, 'the toast matches the US commitment');
  assert.strictEqual(entries.some((x) => /^Japan enters the war against you, with air strikes from its bases: /.test(x)), commit.japan === 1, 'a Japanese entry is told exactly when Japan has entered');
  assert(!entries.some((x) => /South Korea/.test(x)), 'South Korea stays out');
  assert(shotTaken, 'the US entry toast was on screen');
};
