// Drag China's fleet diamonds onto Taiwan's coast, choose Blockade in the ring, and watch Taiwan's sea lanes close.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  // Merchant ships drawn on lanes into Taiwan's ports, in a wide view around the island.
  const shipsToTaiwan = async () => {
    await game(() => window.game.zoomToPoint(121, 23.6, 100));
    await page.waitForTimeout(150);
    return (await game(() => window.game.ships())).byNation.TWN ?? 0;
  };
  const access = () => game(() => { const s = window.game.sim, t = s.world.geo.owners.findIndex((o) => o.iso === 'TWN'); return s.report().exportAccess[t]; });
  const view = await game(() => [window.game.places().length, window.game.ships().total]);
  const shipsBefore = await shipsToTaiwan();
  log('ships on Taiwan\'s lanes before', shipsBefore);
  await game(() => window.game.zoomToPoint(119.5, 25.1, 136));
  await page.waitForTimeout(150);
  log('places and ships at the strait view', view);
  for (const port of ['Quanzhou', 'Shanghai', 'Guangzhou']) {
    const p = await game((n) => window.game.screenPoint(n), port);
    const b = (await game(() => window.game.badges())).filter((x) => x.owner === 'CHN' && x.arm === 'fleet')
      .sort((a, c) => Math.hypot(a.x - p[0], a.y - p[1]) - Math.hypot(c.x - p[0], c.y - p[1]))[0];
    await mouse.drag([b.x, b.y], await game(() => window.game.screenPoint('Kaohsiung')));
    if (await page.locator('#ring').isVisible()) {
      const ring = await page.locator('#ring').innerText();
      log(port, 'ring:', ring.replace(/\n/g, ' | '));
      assert(/Blockade Taiwan's coast/.test(ring), 'a fleet dragged onto a foreign coast offers a blockade');
      if (port === 'Quanzhou') await shot('ring');
      await page.locator('#ring button.danger').click();
    }
    log(port, 'toast:', (await page.locator('#toasts').innerText()).split('\n').pop());
  }
  const fleets = await game(() => window.game.sim.intents.filter((i) => i.status === 'moving').map((i) => i.carry[1]));
  log('fleet groups sailing', fleets.length, 'ships', Math.round(fleets.reduce((a, b) => a + b, 0)));
  assert(fleets.length > 0, 'fleet groups are sailing');
  log('Taiwan export access day 0', await access());
  await page.locator('#bar button[data-speed="7"]').click();
  await page.waitForTimeout(3000);
  await page.locator('#bar button[data-speed="0"]').click();
  const day = await game(() => window.game.day()), a = await access();
  log('Taiwan export access day', day, a);
  assert(a < 0.6, `Taiwan's lanes are mostly closed (access ${a})`);
  await shot('blockaded');
  const shipsAfter = await shipsToTaiwan();
  log('ships on Taiwan\'s lanes after', shipsAfter);
  assert(shipsAfter < shipsBefore * 0.7, `the blockade thins Taiwan's shipping (${shipsBefore} -> ${shipsAfter})`);
  await shot('ships-thinned');
};
