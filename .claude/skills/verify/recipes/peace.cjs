// Start a war with Taiwan by dragging, then make peace from the panel: offer, or accept Taiwan's offer.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Quanzhou', 45));
  await page.waitForTimeout(100);
  const target = await game(() => window.game.screenPoint('Taipei'));
  const own = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'army')
    .sort((a, b) => Math.hypot(a.x - target[0], a.y - target[1]) - Math.hypot(b.x - target[0], b.y - target[1]))[0];
  await mouse.drag([own.x, own.y], target);
  await page.locator('#ring button.danger').click();
  const stance = () => game(() => { const s = window.game.sim.world.state, g = window.game.sim.world.geo, O = g.owners.length;
    const c = g.owners.findIndex((o) => o.iso === 'CHN'), t = g.owners.findIndex((o) => o.iso === 'TWN');
    return { war: s.stance[c * O + t] === 1, chinaOffers: !!s.offers[c * O + t], taiwanOffers: !!s.offers[t * O + c] }; });
  assert((await stance()).war, 'the take started a war');
  await game(() => window.game.advance(60));
  log('after 60 days', await stance(), 'toasts:', (await page.locator('#toasts').innerText()).replace(/\n/g, ' | '));
  await mouse.click(await game(() => window.game.screenPoint('Kaohsiung')));
  const panel = await game(() => window.game.panelText());
  log('panel:', panel.replace(/\n/g, ' | '));
  assert(/war with Taiwan|offers peace/.test(panel), 'panel shows the war with Taiwan');
  await shot('panel-at-war');
  const before = await stance();
  await page.locator('#panel button[data-peace]').click();
  const after = await stance();
  log('after clicking', after, 'toast:', (await page.locator('#toasts').innerText()).split('\n').pop());
  if (before.taiwanOffers) assert(!after.war, 'accepting Taiwan\'s offer ends the war');
  else assert(after.chinaOffers, 'offering records China\'s offer');
  await shot('after-peace-click');
};
