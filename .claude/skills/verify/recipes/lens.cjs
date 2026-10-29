// The lens (play=CHN). The Quanzhou army takes Jinhu (Kinmen), by the same order a drag gives. Once the landing
// fights ashore, a round inset at the map's bottom-left draws Jinhu close in: its front at the share
// fronts() gives, the hatch behind it, the beach and the tokens. Clicking it flies the view to Jinhu at
// the lens's scale, and the lens steps aside while the map shows the district that close. Back at the
// strait view it stands again, and it goes when the battle ends.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const strait = async () => {
    await game(() => window.game.zoomTo('Quanzhou', 136));
    await page.mouse.move(700, 120);
    await page.waitForTimeout(300);
  };
  const read = () => game(() => ({ day: window.game.day(), lens: window.game.lens(), jinhu: window.game.fronts().pushes.find((x) => x.region === 'Jinhu') ?? null, battle: window.game.sim.world.state.battles.find((b) => window.game.world().geo.regions[b.region].name === 'Jinhu') ?? null }));

  await strait();
  assert.strictEqual((await read()).lens, null, 'no lens in peace');

  await game(() => window.game.order('take', 'Quanzhou', 'Jinhu'));
  await strait();

  let now = await read();
  for (let d = 0; d < 30 && !(now.lens && now.jinhu && now.jinhu.share > 0.05); d++) {
    await game(() => window.game.advance(1));
    await page.waitForTimeout(1000);
    now = await read();
    log(`day ${now.day}`, JSON.stringify(now.lens));
  }
  assert(now.lens, 'the landing\'s battle opens the lens');
  assert.strictEqual(now.lens.region, 'Jinhu', 'the lens frames Jinhu');
  assert.strictEqual(now.lens.battle, now.battle.id, 'the lens shows the battle the margin\'s card shows');
  const inLens = now.lens.pushes.find((x) => x.region === 'Jinhu' && x.by === 'CHN');
  assert(inLens && now.jinhu && inLens.share === now.jinhu.share, `the lens draws Jinhu's front at the share fronts() gives (${inLens && inLens.share}, ${now.jinhu && now.jinhu.share})`);
  assert(now.lens.x + now.lens.r < 360 && now.lens.y + now.lens.r > 700, 'the lens stands in the map\'s bottom-left corner');
  const card = await page.$eval('#battles .battle .v', (e) => e.textContent);
  assert.strictEqual(card, 'Jinhu', 'the margin\'s card names the same battle');
  await shot('lens');

  const before = await game(() => window.game.view());
  await mouse.click([now.lens.x, now.lens.y]);
  await page.waitForTimeout(1300);
  const after = await game(() => window.game.view());
  const [lon, lat] = await game(() => { const r = window.game.world().geo.regions.find((x) => x.name === 'Jinhu'); return [r.lon, r.lat]; });
  log('view before', JSON.stringify(before), 'after', JSON.stringify(after));
  assert(Math.abs(after.k - now.lens.k) < 1 && after.k > before.k * 3, 'clicking the lens flies the view in to the lens\'s scale');
  assert(Math.hypot(after.at[0] - lon, after.at[1] - lat) < 0.1, 'the view is centred on Jinhu');
  assert.strictEqual((await read()).lens, null, 'the lens steps aside while the map shows Jinhu that close');
  await shot('flown');

  await strait();
  assert((await read()).lens, 'back at the strait view the lens stands again');
  for (let d = 0; d < 60 && (await read()).lens; d++) await game(() => window.game.advance(1));
  await page.waitForTimeout(300);
  const end = await read();
  log('ended', JSON.stringify(end.battle && { ended: end.battle.ended, outcome: end.battle.outcome }));
  assert(end.battle.ended >= 0, 'the battle at Jinhu has ended');
  assert.strictEqual(end.lens, null, 'the lens closes when the battle ends');
  await shot('closed');
};
