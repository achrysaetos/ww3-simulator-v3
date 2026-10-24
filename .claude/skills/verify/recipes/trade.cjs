// Play Japan, stop trading with China from a Chinese region's panel, see Japan's lost markets, then resume.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await page.selectOption('#who', { label: 'Play Japan' });
  await game(() => window.game.zoomTo('Shanghai', 30));
  await page.waitForTimeout(100);
  await mouse.click(await game(() => window.game.screenPoint('Shanghai')));
  const panel = await game(() => window.game.panelText());
  log('panel:', panel.replace(/\n/g, ' | '));
  assert(/Stop trading with China/.test(panel), 'a foreign nation at peace offers stopping trade');
  await page.locator('#panel button[data-trade]').click();
  const toast = (await page.locator('#toasts').innerText()).split('\n').pop();
  log('toast:', toast);
  assert(/Stopped trading with China: China bought \d+% of your exports/.test(toast), 'the toast says what the trade was worth');
  await game(() => window.game.advance(1));
  const lost = await game(() => { const g = window.game.sim.world.geo; return window.game.sim.report().marketsLost[g.owners.findIndex((o) => o.iso === 'JPN')]; });
  log('Japan markets lost', lost);
  assert(lost > 0.1, 'Japan loses the share of its exports China bought');
  await mouse.click(await game(() => window.game.screenPoint('Shanghai')));
  assert(/Resume trade with China/.test(await game(() => window.game.panelText())), 'the button turns into resume');
  await shot('stopped');
  await page.locator('#panel button[data-trade]').click();
  await game(() => window.game.advance(1));
  const after = await game(() => { const g = window.game.sim.world.geo; return window.game.sim.report().marketsLost[g.owners.findIndex((o) => o.iso === 'JPN')]; });
  log('after resuming', after);
  assert(after === 0, 'resuming trade restores the markets');

  // Play China and attack Taiwan: Taiwan's partner and its allies stop trading with China, and the toasts say so.
  await page.selectOption('#who', { label: 'Play China' });
  await game(() => window.game.zoomTo('Quanzhou', 45));
  await page.waitForTimeout(100);
  const taipei = await game(() => window.game.screenPoint('Taipei'));
  const army = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'army')
    .sort((a, b) => Math.hypot(a.x - taipei[0], a.y - taipei[1]) - Math.hypot(b.x - taipei[0], b.y - taipei[1]))[0];
  await mouse.drag([army.x, army.y], taipei);
  await page.locator('#ring button.danger').click();
  const told = [];
  for (let d = 0; d < 14; d++) {
    await game(() => window.game.advance(1));
    told.push(...(await page.locator('#toasts .toast').allInnerTexts()));
  }
  const cuts = [...new Set(told.filter((x) => /stopped trading with you/.test(x)))];
  log('sanction toasts:', cuts);
  assert(cuts.some((x) => /United States/.test(x)), 'the United States stops trading with China, and the player is told');
  await shot('sanctions');
};
