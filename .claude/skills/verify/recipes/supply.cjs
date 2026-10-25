// play=CHN. A formation's card says where its food and fuel come from and how many days of each that
// place holds. A force landed where no friendly ground lies behind it is cut off: its card says so,
// and its battle tells that it is out of supply.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomToPoint(118.6, 24.75, 300));
  await page.waitForTimeout(300);
  const army = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'army' && b.moving < 0).sort((a, b) => b.total - a.total)[0];
  await page.mouse.click(army.x, army.y);
  await page.waitForTimeout(200);
  const home = await game(() => window.game.panelText());
  log('card:', home.replace(/\n+/g, ' | '));
  assert(/Draws on the stores here: \d+ days of fuel, \d+ days of food\./.test(home), 'at home it draws on its own district, in days of fuel and food');
  await shot('home-supplies');

  await game(() => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length;
    const iso = (c) => g.owners.findIndex((o) => o.iso === c), chn = iso('CHN'), twn = iso('TWN');
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = 1;
    window.game.plant('Taichung', 'CHN', 0, 40000);
  });
  await game(() => window.game.advance(2));
  await game(() => window.game.zoomTo('Taichung', 300));
  await page.waitForTimeout(300);
  const landed = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Taichung')).sort((a, b) => b.total - a.total)[0];
  assert(landed, 'the landed force has a token');
  await page.mouse.click(landed.x, landed.y);
  await page.waitForTimeout(200);
  const away = await game(() => window.game.panelText());
  log('card:', away.replace(/\n+/g, ' | '));
  assert(/Cut off: no friendly ground behind it/.test(away), 'the card says it is cut off');
  const strip = await page.locator('#battles').innerText();
  log('battle:', strip.replace(/\n+/g, ' | '));
  assert(/out of supply/.test(strip) || /out of supply/.test(await page.locator('#toasts').innerText()), 'its battle tells that it is out of supply');
  await shot('cut-off');
};
