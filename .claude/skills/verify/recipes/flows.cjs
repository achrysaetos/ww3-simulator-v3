// Merchant ships sail the sea lanes, with no lane web under them. Blockade Taiwan by dragging China's
// fleets onto its coast and watch the ships into Taiwan thin and stop at the fleets, waiting before them.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const look = async () => {
    await game(() => window.game.zoomToPoint(121, 23.6, 100));
    await page.waitForTimeout(250);
    return game(() => ({ flows: window.game.flows(), ships: window.game.ships(), lines: window.game.lines(), day: window.game.day() }));
  };
  const before = await look();
  log('before: ships by nation', JSON.stringify(before.ships.byNation), 'stops', before.flows.stops.length, 'ships waiting', before.ships.waiting, 'lines', JSON.stringify(before.lines));
  assert(before.ships.byNation.TWN > 0, 'ships sail the lanes into Taiwan');
  assert.strictEqual(before.lines.routes, 0, 'no lane route is drawn with no port selected');
  assert.strictEqual(before.flows.stops.length, 0, 'nothing stops traffic in peace');
  await shot('ships-in-peace');

  // China's fleets lie at Shanghai, Ningbo, Zhanjiang and Sanya, so drag them from the whole East Asia view.
  await game(() => window.game.zoomTo('Quanzhou', 28));
  await page.waitForTimeout(150);
  for (const port of ['Eastern Theatre', 'Southern Theatre']) {
    const b = (await game(() => window.game.badges())).find((x) => x.owner === 'CHN' && x.arm === 'fleet' && x.command === port && x.moving < 0);
    assert(b, `${port} has a fleet to drag`);
    await mouse.drag([b.x, b.y], await game(() => window.game.screenPoint('Kaohsiung')));
    if (await page.locator('#ring').isVisible()) await page.locator('#ring button.danger').click();
    log(port, 'told:', (await game(() => window.game.heard().join('\n'))).split('\n').pop());
  }
  await page.locator('#bar button[data-speed="7"]').click();
  await page.waitForTimeout(3000);
  await page.locator('#bar button[data-speed="0"]').click();

  const after = await look();
  log('after, day', after.day, 'ships by nation', JSON.stringify(after.ships.byNation), 'stops', after.flows.stops.length);
  const open = await game(() => { const s = window.game.sim, t = s.world.geo.owners.findIndex((o) => o.iso === 'TWN'); return s.report().exportAccess[t]; });
  log('Taiwan export access', open);
  assert(after.ships.byNation.TWN < before.ships.byNation.TWN * 0.5, `ships into Taiwan thin (${before.ships.byNation.TWN} -> ${after.ships.byNation.TWN})`);
  assert(after.flows.stops.length > 0, 'the blockading fleets stop traffic on Taiwan\'s lanes');
  await shot('ships-blockaded');

  const stop = after.flows.stops.find((s) => s.x > 100 && s.y > 100 && s.x < 1300 && s.y < 800) ?? after.flows.stops[0];
  await page.mouse.move(stop.x, stop.y);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -300);
  await page.waitForTimeout(300);
  const close = await game(() => window.game.ships());
  log('ships near a stop: sailing', close.total, 'waiting', close.waiting);
  assert(close.waiting > 0, 'merchant ships wait before the blockade');
  await shot('ships-waiting');
};
