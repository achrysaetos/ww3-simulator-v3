// Drag a Chinese air wing onto Taiwan's largest power plant, read the drag tag, confirm the war in
// the ring, then see the plant damaged on the map and read its panel and why-chain. Then drag a wing
// onto Ching Chuang Kang Air Base: craters stand on the base and stay until it is repaired.
const assert = require('assert');
const PLANT = 'Taizhong Taichung';
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomToPoint(119.7, 24.4, 200));
  await page.waitForTimeout(200);
  const find = async () => (await game(() => window.game.places())).find((p) => p.name === 'Taizhong Taichung');
  const plant = await find();
  assert(plant && plant.siteId >= 0, `${PLANT} is drawn and is an engine site`);
  assert.strictEqual(plant.condition, 1, 'the plant starts whole');
  const wing = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'air')
    .sort((a, b) => Math.hypot(a.x - plant.x, a.y - plant.y) - Math.hypot(b.x - plant.x, b.y - plant.y))[0];
  assert(wing, 'a Chinese air wing is in view');
  log('wing', JSON.stringify(wing), 'plant', JSON.stringify(plant));

  await page.mouse.move(wing.x, wing.y);
  await page.mouse.down();
  await page.mouse.move((wing.x + plant.x) / 2, (wing.y + plant.y) / 2, { steps: 6 });
  await page.mouse.move(plant.x, plant.y, { steps: 6 });
  await shot('drag-tag');
  await page.mouse.up();
  const ring = await page.locator('#ring').innerText();
  log('ring:', ring.replace(/\n/g, ' | '));
  assert(ring.includes(`Strike ${PLANT} (war with Taiwan)`), 'dropping the wing on the plant offers to strike the plant');
  await page.locator('#ring button.danger').click();
  const told = (await game(() => window.game.heard().join('\n'))).split('\n').pop();
  log('told:', told);
  assert(told.startsWith(`Air wings striking ${PLANT} every day`), 'what is told names the plant');
  const intents = await game((id) => window.game.sim.intents.filter((i) => i.status === 'flying' && i.site === id).length, plant.siteId);
  assert(intents > 0, 'a strike on the plant is live');

  // The user path is proven; fast-forward the war.
  await game(() => window.game.advance(20));
  await game(() => window.game.zoomToPoint(120.485, 24.2131, 600));
  await page.waitForTimeout(200);
  const after = await find();
  log('condition after 20 days', after.condition);
  assert(after.condition < 0.9, 'the strike wrecked part of the plant');
  await shot('plant-damaged');

  await mouse.click([after.x, after.y]);
  await page.waitForTimeout(200);
  const text = await game(() => window.game.panelText());
  log('panel:', text.replace(/\n/g, ' | '));
  assert(/Condition\s*\n?\s*about \d+%/.test(text), 'the panel shows the plant\'s condition as China can see it');
  assert(/generating capacity/.test(text), 'the panel says what the plant supplies');
  await page.locator('#panel .row', { hasText: 'Condition' }).click();
  await page.waitForTimeout(150);
  const chain = await page.locator('#panel .why').first().innerText();
  log('why:', chain.replace(/\n/g, ' | '));
  assert(chain.includes(`China ordered an air strike on ${PLANT}`), 'the why-chain names the strike order');
  await shot('plant-panel');

  const BASE = 'Taichung International Airport / Ching Chuang Kang Air Base';
  await game(() => window.game.zoomToPoint(119.7, 24.4, 200));
  await page.waitForTimeout(200);
  const field = (await game(() => window.game.places())).find((p) => p.name === BASE);
  const other = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'air' && !b.mission).sort((a, b) => b.total - a.total)[0];
  assert(field && other, 'the air base and an idle Chinese wing are in view');
  await mouse.drag([other.x, other.y], [field.x, field.y]);
  await page.waitForTimeout(150);
  assert((await game(() => window.game.heard().join('\n'))).split('\n').pop().startsWith(`Air wings striking ${BASE} every day`), 'the wing strikes the air base');
  const craters = async () => (await game(() => window.game.marks())).filter((m) => m.kind === 'crater' && m.site === BASE);
  assert.strictEqual((await craters()).length, 0, 'no craters before the first raid');
  await game(() => window.game.advance(3));
  await game(() => window.game.zoomToPoint(120.62, 24.26, 600));
  for (let i = 0; i < 40 && (await game(() => window.game.said())); i++) await page.waitForTimeout(200);
  log('after 3 days: condition', await game((b) => window.game.places().find((p) => p.name === b).condition, BASE), 'craters', JSON.stringify(await craters()), 'strikes', JSON.stringify(await game(() => window.game.sim.report().strikes.map((x) => [x.site, Math.round(x.planes), Math.round(x.damage), x.hit]))));
  assert.strictEqual((await craters()).length, 1, 'craters stand on the struck air base');
  await shot('base-craters');
  await game(() => {
    const sim = window.game.sim, f = sim.world.state.forms;
    const forms = sim.intents.filter((i) => i.status === 'flying' && i.owner === sim.player).flatMap((i) => i.forms).map((slot) => ({ slot, gen: f.gen[slot] }));
    sim.order({ owner: sim.player, origin: 'will', act: { verb: 'hold', forms } });
  });
  await game(() => window.game.advance(10));
  await page.waitForTimeout(150);
  const kept = await craters(), left = await game((b) => window.game.places().find((p) => p.name === b).condition, BASE);
  log('ten days after the raids stood down: condition', left, 'craters', JSON.stringify(kept));
  assert(left < 0.98 && kept.length === 1, 'the craters stay while the base is still being repaired');
};
