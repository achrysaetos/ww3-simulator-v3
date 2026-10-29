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
  // China's fleets lie at Shanghai, Ningbo, Zhanjiang and Sanya, so drag them from the whole East Asia view.
  await game(() => window.game.zoomTo('Quanzhou', 28));
  await page.waitForTimeout(150);
  log('places and ships at the strait view', view);
  for (const port of ['Eastern Theatre', 'Southern Theatre']) {
    const b = (await game(() => window.game.badges())).find((x) => x.owner === 'CHN' && x.arm === 'fleet' && x.command === port && x.moving < 0);
    assert(b, `${port} has a fleet to drag`);
    await mouse.drag([b.x, b.y], await game(() => window.game.screenPoint('Kaohsiung')));
    if (await page.locator('#ring').isVisible()) {
      const ring = await page.locator('#ring').innerText();
      log(port, 'ring:', ring.replace(/\n/g, ' | '));
      assert(/Blockade Taiwan's coast/.test(ring), 'a fleet dragged onto a foreign coast offers a blockade');
      if (port === 'Eastern Theatre') await shot('ring');
      await page.locator('#ring button.danger').click();
    }
    log(port, 'told:', (await game(() => window.game.heard().join('\n'))).split('\n').pop());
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
