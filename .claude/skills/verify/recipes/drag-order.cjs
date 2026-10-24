// Drag China's badge nearest Taipei onto Taipei, confirm war in the ring, and watch the landing play out.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Quanzhou', 45));
  await page.waitForTimeout(100);
  const target = await game(() => window.game.screenPoint('Taipei'));
  const badges = await game(() => window.game.badges());
  const own = badges
    .find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Quanzhou'));
  log('dragging badge', own);
  await mouse.drag([own.x, own.y], target);
  const ring = await page.locator('#ring').innerText();
  log('ring:', ring.replace(/\n/g, ' | '));
  assert(/Take Taipei/.test(ring), 'taking a nation at peace asks through the ring');
  assert.equal(await page.locator('#ring button').count(), 3, 'the ring offers the take, a gift and Cancel');
  assert(/Give these forces to Taiwan/.test(ring), 'the ring offers a gift');
  assert(await page.locator('button[data-speed="0"].on').count() === 1, 'the ring pauses the clock');
  await shot('ring');
  await page.locator('#ring button.danger').click();
  const toast = await page.locator('#toasts').innerText();
  log('toast:', toast);
  assert(/Taking Taipei/.test(toast), 'order confirmed in a toast');
  const before = await game(() => window.game.sim.intents.map((i) => i.status));
  assert(before.includes('moving'), 'an intent is moving');
  // Fast-forward through the verification hook; the clock buttons are covered by clock.cjs.
  // Orders that ended more than 30 days ago are dropped, so keep the last statuses seen.
  let mine = [];
  for (let d = 0; d < 40; d += 5) {
    await game(() => window.game.advance(5));
    const now = await game(() => window.game.sim.intents.filter((i) => i.origin === 'will').map((i) => `${i.status}${i.reason ? ' (' + i.reason + ')' : ''}`));
    if (now.length) mine = now;
    log('day', await game(() => window.game.day()), await game(() => window.game.sim.intents.map((i) => `${i.status}${i.reason ? ' (' + i.reason + ')' : ''}`)), 'battles', await game(() => window.game.sim.report().battles.length));
  }
  await shot('after-40-days');
  log('the player\'s orders, last seen', mine);
  assert(mine.length > 0, 'the player\'s take was seen');
  assert(!mine.includes('moving') || (await game(() => window.game.sim.report().battles.length)) > 0, 'the landing either ended or is still fighting');
};
