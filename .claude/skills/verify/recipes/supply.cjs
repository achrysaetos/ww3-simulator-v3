// play=CHN. A formation's card says how many days of food and of fuel in battle it carries, the rounds
// in its magazines, and where its stores refill from. A force landed where no friendly ground lies
// behind it is cut off: its card says so, it eats its stores down, and once they are gone its battle
// tells that it is out of supply. Taiwan's defenders are set so the landing neither wins nor breaks within the fortnight.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomToPoint(118.6, 24.75, 300));
  await page.waitForTimeout(300);
  const army = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'army' && b.moving < 0).sort((a, b) => b.total - a.total)[0];
  await page.mouse.click(army.x, army.y);
  await page.waitForTimeout(200);
  const home = await game(() => window.game.panelText());
  log('card:', home.replace(/\n+/g, ' | '));
  assert(/Carries \d+ days of food and \d+ days of fuel in battle.*Refills from the district it stands in\./.test(home), 'at home it carries days of food and fuel and refills from its own district');
  await shot('home-supplies');

  await game(() => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length;
    const iso = (c) => g.owners.findIndex((o) => o.iso === c), chn = iso('CHN'), twn = iso('TWN');
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = 1;
    window.game.plant('Taichung', 'CHN', 0, 60000);
    // 24k defenders, so with Taiwan's air force holding the sky and its reserves marching in, the force stays in the field,
    // cut off, for the whole fortnight rather than taking the district and refilling there (measured headless at 60k, with
    // strikes on troops at the sourced rate: 20k it takes the district on day 6, 24k it holds on past day 13, 26k it
    // surrenders on day 13, 28k on day 12).
    window.game.plant('Taichung', 'TWN', 0, 24000 - window.game.truth('Taichung', 'TWN'));
  });
  await game(() => window.game.advance(2));
  await game(() => window.game.zoomTo('Taichung', 300));
  await page.waitForTimeout(300);
  const landedToken = async () => (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Taichung')).sort((a, b) => b.total - a.total)[0];
  const landed = await landedToken();
  assert(landed, 'the landed force has a token');
  await page.mouse.click(landed.x, landed.y);
  await page.waitForTimeout(200);
  const away = await game(() => window.game.panelText());
  log('card:', away.replace(/\n+/g, ' | '));
  assert(/Cut off: no friendly ground behind it/.test(away), 'the card says it is cut off');
  const days = (t) => Number(/Carries (\d+) days of food/.exec(t)?.[1] ?? -1);
  assert(days(away) > 0, 'landed, it still carries its stores');
  await game(() => window.game.advance(9));
  await page.waitForTimeout(300);
  const still = await landedToken();
  assert(still, 'the landed force still has a token nine days on');
  log('token moved from', [landed.x, landed.y], 'to', [still.x, still.y]);
  await page.mouse.click(still.x, still.y);
  await page.waitForTimeout(200);
  const later = await game(() => window.game.panelText());
  log('card after 9 more days:', later.replace(/\n+/g, ' | '));
  assert(/under a day of food|Carries [0-2] days of food/.test(later), 'nine days on, its food is gone');
  const strip = await page.locator('#battles').innerText();
  log('battle:', strip.replace(/\n+/g, ' | '));
  assert(/out of supply/.test(strip) || /out of supply/.test(await game(() => window.game.heard().join('\n'))), 'its battle tells that it is out of supply');
  await shot('cut-off');
};
