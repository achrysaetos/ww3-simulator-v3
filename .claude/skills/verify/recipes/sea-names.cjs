// play=CHN. At war with Taiwan, both fleets meet in the sea zone off Hualien (planted through the hook).
// The battle card names the sea in words, "Philippine Sea off Hualien City", and the zone's panel lists
// Taiwan's fleet there by the same name. Then the strait view: no sea name on screen or in the panel
// carries a coordinate.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const zone = 'Philippine Sea off Hualien City';
  await game((z) => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length;
    const iso = (c) => g.owners.findIndex((o) => o.iso === c), chn = iso('CHN'), twn = iso('TWN');
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = 1;
    window.game.plant(z, 'CHN', 1, 20000);
    window.game.plant(z, 'TWN', 1, 8000);
  }, zone);
  await page.click('#bar button[data-speed="7"]');
  await game(() => window.game.advance(1));
  await page.waitForTimeout(300);
  assert(await page.locator('#battles').isVisible(), 'a battle card opens');
  const card = await page.locator('#battles .battle').first().innerText();
  log('card:', card.replace(/\n+/g, ' | '));
  assert(card.includes(zone), 'the card names the sea zone in words');
  assert(!/\d+\.\d+\s*[NS]\b/.test(card), 'the card carries no coordinate');
  await page.click('#bar button[data-speed="0"]');
  await page.locator('#battles button.v').first().click();
  await page.waitForTimeout(300);
  await shot('sea-battle');

  await game((z) => window.game.select(z), zone);
  await page.waitForTimeout(200);
  const panel = await game(() => window.game.panelText());
  log('panel:', panel.replace(/\n+/g, ' | '));
  assert(panel.includes(zone), 'the zone panel is headed by its name');
  const fleets = await game(() => {
    const s = window.game.sim.world.state, f = s.forms, out = [];
    for (let i = 0; i < f.alive.length; i++) if (f.alive[i] && window.game.sim.world.geo.regions[f.region[i]].kind === 'sea') out.push(window.game.formationName(i));
    return out;
  });
  log('fleets at sea:', fleets.join('; '));
  assert(fleets.some((n) => n === 'Philippine Sea fleet off Hualien City'), 'a fleet gathered there is named for its sea and coast');
  assert(fleets.every((n) => !/\d+\.\d+\s*[NS]\b/.test(n)), 'no fleet name carries a coordinate');
  await shot('sea-panel');
};
