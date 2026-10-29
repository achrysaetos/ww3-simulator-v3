// Russia's forces at home wait at the map's north-west edge. Play China and land on Taiwan: the United States' fleets and wings at home, drawn at the east edge, set out along their routes and the wings land at a base near Taiwan.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomToPoint(80, 50, 40));
  await page.waitForTimeout(200);
  const russia = (await game(() => window.game.badges())).filter((b) => b.owner === 'RUS' && b.regions.includes('Russia west of Lake Baikal'));
  log('Russia at home', russia.map((b) => [b.arm, b.total, Math.round(b.x), Math.round(b.y)]));
  assert(russia.length > 0 && russia.every((b) => b.x > 0 && b.y > 0), "Russia's forces at home are drawn on screen at the edge");
  await shot('russia-home');
  const usHome = async () => (await game(() => window.game.badges())).filter((b) => b.owner === 'USA' && b.regions.includes('United States'));
  await game(() => window.game.zoomToPoint(138, 30, 40));
  await page.waitForTimeout(200);
  const home = await usHome();
  log('at home', home.map((b) => [b.arm, b.total, Math.round(b.x), Math.round(b.y)]));
  const width = await page.evaluate(() => innerWidth);
  assert(home.some((b) => b.arm === 'fleet') && home.some((b) => b.arm === 'air'), 'the US fleets and wings at home are drawn');
  assert(home.every((b) => b.x > 0 && b.x < width), 'at the map edge, on screen');
  await shot('home');
  await game(() => window.game.zoomTo('Quanzhou', 45));
  await page.waitForTimeout(100);
  const taipei = await game(() => window.game.screenPoint('Taipei'));
  const army = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Quanzhou'));
  await mouse.drag([army.x, army.y], taipei);
  await page.locator('#ring button.danger').click();
  const naha0 = await game(() => window.game.truth('Naha', 'USA', 2));
  await game(() => window.game.zoomToPoint(138, 30, 40));
  let out = [];
  for (let d = 0; d < 20 && !out.length; d++) {
    await game(() => window.game.advance(1));
    out = (await game(() => window.game.convoys())).filter((c) => c.owner === 'USA' && c.here === 'United States');
  }
  log('day', await game(() => window.game.day()), 'setting out', out.map((c) => [c.arm, c.next]));
  assert(out.some((c) => c.arm === 'fleet') && out.some((c) => c.arm === 'air'), 'China sees the fleets and the wings set out from home');
  await game(() => window.game.setSpeed(1));
  await page.waitForTimeout(1500);
  await game(() => window.game.setSpeed(0));
  await shot('setting-out');
  let naha = naha0, days = 0;
  for (; days < 15 && naha <= naha0; days++) { await game(() => window.game.advance(1)); naha = await game(() => window.game.truth('Naha', 'USA', 2)); }
  log('US planes at Naha', naha0, '->', naha, 'after', days, 'days');
  assert(naha > naha0, 'the wings land near Taiwan');
  await game(() => window.game.zoomTo('Naha', 120));
  await page.waitForTimeout(200);
  await shot('arrived');
};
