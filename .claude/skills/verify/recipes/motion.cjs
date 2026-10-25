// The war moves on the map: a landing sails across the strait as boats and stands still when paused,
// a strike flashes on the plant it hits, and a land war draws a front that hatches the ground fought over.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Quanzhou', 90));
  await page.waitForTimeout(100);
  const own = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Quanzhou'));
  await mouse.drag([own.x, own.y], await game(() => window.game.screenPoint('Taipei')));
  await page.locator('#ring button.danger').click();
  log('toast:', (await page.locator('#toasts').innerText()).split('\n').pop());
  const convoy = async () => (await game(() => window.game.convoys())).find((c) => c.owner === 'CHN' && c.arm === 'army');
  const start = await convoy();
  assert(start, 'the landing is drawn as a group on the move');
  log('day', await game(() => window.game.day()), 'convoy', JSON.stringify(start));

  await page.locator('#bar button[data-speed="1"]').click();
  let a, b;
  for (let i = 0; i < 40 && !(a && b); i++) {
    await page.waitForTimeout(100);
    const c = await convoy();
    if (!c) continue;
    if (!a) { a = c; continue; }
    if (c.x !== a.x || c.y !== a.y) b = c;
  }
  assert(a && b, 'the convoy is drawn at two different points a moment apart');
  log('moving: frame 1', JSON.stringify(a), 'frame 2', JSON.stringify(b));
  assert(Math.hypot(b.x - a.x, b.y - a.y) < 200, 'it moves smoothly, not in a jump across the map');
  await shot('landing-under-way');
  const afloat = await convoy();
  if (afloat?.afloat) log('the troops are at sea, drawn as boats', JSON.stringify(afloat));
  const chip = (await game(() => window.game.badges())).find((x) => x.moving >= 0 && x.owner === 'CHN');
  log('its chip', JSON.stringify(chip));

  await page.locator('#bar button[data-speed="0"]').click();
  await page.waitForTimeout(100);
  const p1 = await game(() => [window.game.day(), window.game.convoys().map((c) => [c.id, c.x, c.y])]);
  await page.waitForTimeout(600);
  const p2 = await game(() => [window.game.day(), window.game.convoys().map((c) => [c.id, c.x, c.y])]);
  log('paused', JSON.stringify(p1), JSON.stringify(p2));
  assert.deepStrictEqual(p2, p1, 'paused, the day and every moving group stand still');

  // A strike on Taiwan's largest power plant flashes on it.
  await game(() => window.game.zoomToPoint(119.7, 24.4, 200));
  await page.waitForTimeout(200);
  const plant = (await game(() => window.game.places())).find((p) => p.name === 'Taizhong Taichung');
  const wing = (await game(() => window.game.badges())).filter((x) => x.owner === 'CHN' && x.arm === 'air' && x.moving < 0)
    .sort((x, y) => Math.hypot(x.x - plant.x, x.y - plant.y) - Math.hypot(y.x - plant.x, y.y - plant.y))[0];
  await mouse.drag([wing.x, wing.y], [plant.x, plant.y]);
  log('toast:', (await page.locator('#toasts').innerText()).split('\n').pop());
  await page.locator('#bar button[data-speed="1"]').click();
  let flashes = 0;
  for (let i = 0; i < 40 && !flashes; i++) {
    await page.waitForTimeout(100);
    flashes = await game(() => window.game.flashes());
  }
  log('strike flashes drawn', flashes);
  assert(flashes > 0, 'the strike flashes where it lands');
  await shot('strike-flash');
  await page.locator('#bar button[data-speed="0"]').click();

  // A land war: play North Korea and send its army over the border.
  await page.locator('select#who').selectOption({ label: 'Play North Korea' });
  await game(() => window.game.zoomTo('Kaesong', 160));
  await page.waitForTimeout(200);
  const peace = await game(() => window.game.fronts());
  log('fronts North Korea sees before its war', JSON.stringify(peace));
  const target = await game(() => window.game.screenPoint('Suwon'));
  const army = (await game(() => window.game.badges())).filter((x) => x.owner === 'PRK' && x.arm === 'army')
    .sort((x, y) => Math.hypot(x.x - target[0], x.y - target[1]) - Math.hypot(y.x - target[0], y.y - target[1]))[0];
  await mouse.drag([army.x, army.y], target);
  await page.locator('#ring button.danger').click();
  log('toast:', (await page.locator('#toasts').innerText()).split('\n').pop());
  await page.locator('#bar button[data-speed="7"]').click();
  await page.waitForTimeout(1500);
  const early = await game(() => [window.game.day(), window.game.fronts()]);
  log('day and fronts', JSON.stringify(early));
  assert(early[1].fronts > peace.fronts, 'the border between the two Koreas is drawn as a front');
  await shot('front');
  // The user path is proven; widen the attack through the order shortcut and step the days until ground is fought over.
  await page.locator('#bar button[data-speed="0"]').click();
  await game(() => { window.game.order('take', 'Haeju', 'Suwon', 'army'); window.game.order('take', 'Changdo', 'Wonju', 'army'); });
  let late = early;
  const korean = () => game(() => window.game.fronts().contested.filter((n) => {
    const s = window.game.sim.world, h = s.state.holder[window.game.regionId(n)];
    return h >= 0 && ['KOR', 'PRK'].includes(s.geo.owners[h].iso);
  }));
  let fought = [];
  for (let d = 0; d < 60 && !fought.length; d += 2) {
    await game(() => window.game.advance(2));
    await page.waitForTimeout(100);
    fought = await korean();
    late = await game(() => [window.game.day(), window.game.fronts()]);
  }
  log('day and fronts', JSON.stringify(late));
  assert(fought.length > 0, 'ground fought over in Korea reads as contested');
  await shot('contested');
};
