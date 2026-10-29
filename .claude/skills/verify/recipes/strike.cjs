// Drag an air wing onto Taipei: the tag counts it in aircraft. Confirm the strike in the ring, and watch damage land.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Quanzhou', 45));
  await page.waitForTimeout(100);
  const target = await game(() => window.game.screenPoint('Taipei'));
  const wing = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'air')
    .sort((a, b) => Math.hypot(a.x - target[0], a.y - target[1]) - Math.hypot(b.x - target[0], b.y - target[1]))[0];
  assert(wing, 'China has an air wing badge in view');
  log('wing', wing);
  assert(wing.total > 10 && wing.total < 2000, `a wing counts its aircraft, not its people (${wing.total})`);
  await page.mouse.move(wing.x, wing.y);
  await page.mouse.down();
  await page.mouse.move((wing.x + target[0]) / 2, (wing.y + target[1]) / 2, { steps: 6 });
  await page.mouse.move(target[0], target[1], { steps: 6 });
  await page.waitForTimeout(60);
  const tag = await game(() => window.game.tag());
  log('tag:', tag);
  assert(/all \d[\d.,]*k? aircraft/.test(tag), 'the drag tag counts the wing in aircraft');
  await shot('tag');
  await page.mouse.up();
  const ring = await page.locator('#ring').innerText();
  log('ring:', ring.replace(/\n/g, ' | '));
  assert(/Strike Taipei/.test(ring), 'an air wing dragged onto a nation at peace offers a strike');
  await page.locator('#ring button.danger').click();
  log('told:', (await game(() => window.game.heard().join('\n'))).split('\n').pop());
  const strikes = await game(() => window.game.sim.intents.filter((i) => i.status === 'striking').length);
  assert(strikes > 0, 'a strike is live');
  await game(() => window.game.advance(10));
  const rep = await game(() => window.game.sim.report().strikes.filter((x) => x.hit).map((x) => Math.round(x.damage)));
  log('strike damage today, strikes that hit', rep);
  assert(rep.length > 0 && rep[0] > 0, 'the strike hit and did damage');
  await shot('striking');
};
