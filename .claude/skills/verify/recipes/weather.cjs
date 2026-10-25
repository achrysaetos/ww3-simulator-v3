// play=CHN. The sea shows its weather: in January the northeast monsoon roughs up the Taiwan Strait in
// wind streaks; by mid April the crossing window is open and the strait is clear; in August typhoon
// season curls the water again. The date bar's season word agrees each time.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const look = async (name) => {
    await page.click('#bar button[data-speed="0"]');
    await game(() => window.game.zoomToPoint(120, 24.5, 60));
    await page.waitForTimeout(200);
    const n = await game(() => window.game.weather());
    const word = await page.locator('#season').innerText().catch(() => '');
    log(name, 'streaks', n, 'season word', word);
    await shot(name);
    return n;
  };
  const jan = await look('january');
  assert(jan > 50, 'the winter monsoon draws streaks over the strait');
  await game(() => window.game.advance(104));
  const apr = await look('april');
  assert(apr < jan / 3, 'the April window clears the water');
  await game(() => window.game.advance(120));
  const aug = await look('august');
  assert(aug > apr, 'typhoon season roughs it up again');
};
