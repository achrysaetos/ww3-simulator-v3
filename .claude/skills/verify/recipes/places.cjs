// Real places at four views (strait overview, Taiwan's west coast, all of East Asia, Kaohsiung), then
// press a port and an air base and read their panels.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const count = async (label) => {
    const places = await game(() => window.game.places());
    const by = {};
    for (const p of places) by[p.kind] = (by[p.kind] ?? 0) + 1;
    log(label, 'places shown', places.length, JSON.stringify(by), 'ships', JSON.stringify(await game(() => window.game.ships())));
    return places;
  };
  const overview = await count('strait overview');
  assert(overview.length >= 25 && overview.length <= 60, `the strait overview stays calm (${overview.length} places)`);
  await shot('strait-overview');
  await game(() => window.game.zoomToPoint(120.45, 24.0, 330));
  await page.waitForTimeout(200);
  const coast = await count('taiwan west coast k=330');
  assert(coast.length > overview.length, `zooming in shows more places (${overview.length} -> ${coast.length})`);
  await shot('taiwan-west-coast');
  await game(() => window.game.zoomToPoint(123, 33, 28));
  await page.waitForTimeout(200);
  const asia = await count('east asia k=28');
  assert(asia.every((p) => p.kind === 'city'), 'the whole-region view shows only cities');
  await shot('east-asia');
  await game(() => window.game.zoomToPoint(120.3, 22.6, 300));
  await page.waitForTimeout(200);
  const near = await count('kaohsiung k=300');
  const port = near.find((p) => p.kind === 'port');
  assert(port, 'a port is drawn at Kaohsiung');
  await mouse.click([port.x, port.y]);
  await page.waitForTimeout(200);
  const portText = await game(() => window.game.panelText());
  log('port panel:', portText.replace(/\n/g, ' | '));
  const lanes = Number((/(\d+)\s*\n\s*sea lanes in/.exec(portText) ?? [])[1]);
  assert(/Port ·/.test(portText) && lanes > 0, `the port panel counts the lanes that serve it (${lanes})`);
  await shot('port-panel');
  // Air wings sit on their bases and a press picks the formation first, so press a base with no badge on it.
  await page.keyboard.press('Escape');
  await game(() => window.game.zoomToPoint(120.5, 23.2, 600));
  await page.waitForTimeout(200);
  const badges = await game(() => window.game.badges());
  const base = (await count('southern Taiwan k=600')).find((p) => p.kind === 'airbase' && badges.every((b) => Math.hypot(b.x - p.x, b.y - p.y) > 24));
  assert(base, 'an air base with no badge on it is drawn in southern Taiwan');
  await mouse.click([base.x, base.y]);
  await page.waitForTimeout(200);
  const baseText = await game(() => window.game.panelText());
  const range = await game(() => window.game.sim.params.airRangeKm);
  log('air base panel:', baseText.replace(/\n/g, ' | '), 'airRangeKm', range);
  assert(/Air base ·/.test(baseText) && baseText.includes(`${Math.round(range)} km`), 'the air base panel gives the engine\'s reach');
  await shot('airbase-ring');
};
