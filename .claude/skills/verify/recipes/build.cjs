// Playing Taiwan: press the LNG terminal chip in New Taipei's panel to build there, drag the power
// plant chip onto Taichung, see a refusal on Chinese ground, then watch the terminal rise on the map,
// read its panel and why-chain, and see it finish.
// Run with the query play=TWN.
const assert = require('assert');
const TERMINAL = 'New Taipei LNG terminal';
module.exports = async ({ page, game, shot, log, mouse }) => {
  const building = (region, kind) => game(([r, k]) => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state;
    const kinds = ['power', 'refinery', 'terminal', 'port', 'airbase', 'factory', 'arms'];
    const o = s.building[window.game.regionId(r) * kinds.length + kinds.indexOf(k)];
    return o >= 0 ? g.owners[o].iso : null;
  }, [region, kind]);
  const lastToast = async () => (await page.locator('#toasts').innerText()).split('\n').filter(Boolean).pop();
  const chipBox = async (kind) => {
    const chip = page.locator(`#panel button[data-build="${kind}"]`);
    await chip.scrollIntoViewIfNeeded();
    const b = await chip.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };

  await game(() => window.game.zoomTo('New Taipei', 160));
  await page.waitForTimeout(200);
  await mouse.click(await game(() => window.game.groundPoint('New Taipei')));
  await page.waitForTimeout(200);
  const titles = await page.locator('#panel .build button').evaluateAll((els) => els.map((e) => e.title));
  log('build chips at New Taipei:', titles.join(' | '));
  assert(titles.some((t) => t.startsWith('LNG terminal · $0.4bn, about 12 months')), 'New Taipei offers an LNG terminal with its cost and time');
  await shot('build-line');

  await mouse.click(await chipBox('terminal'));
  const toast1 = await lastToast();
  log('toast:', toast1);
  assert.strictEqual(toast1, 'Building an LNG terminal at New Taipei: $0.4bn from the treasury over about 12 months.', 'pressing the chip builds here');
  assert.strictEqual(await building('New Taipei', 'terminal'), 'TWN', 'the engine has the terminal under way');

  const [cx, cy] = await chipBox('power');
  const taichung = await game(() => window.game.groundPoint('Taichung'));
  const china = await game(() => window.game.groundPoint('Fuzhou'));
  for (const [x, y] of [taichung, china]) assert.strictEqual(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.id, [x, y]), 'map', 'the drop point is on the map, not under the panel');
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move((cx + china[0]) / 2, (cy + china[1]) / 2, { steps: 6 });
  await page.mouse.move(china[0], china[1], { steps: 6 });
  await page.waitForTimeout(100);
  await shot('drag-refused');
  await page.mouse.move(taichung[0], taichung[1], { steps: 8 });
  await page.waitForTimeout(100);
  await shot('drag-tag');
  await page.mouse.up();
  const toast2 = await lastToast();
  log('toast:', toast2);
  assert.strictEqual(toast2, 'Building a power plant at Taichung: $1.0bn from the treasury over about 3 years.', 'dropping the chip on Taichung builds there');
  assert.strictEqual(await building('Taichung', 'power'), 'TWN', 'the engine has the plant under way at Taichung');
  assert.strictEqual(await building('Fuzhou', 'power'), null, 'nothing was built on Chinese ground');

  // The user path is proven; fast-forward the work.
  await game(() => window.game.advance(120));
  await game(() => window.game.zoomTo('New Taipei', 300));
  await page.waitForTimeout(200);
  const find = async () => (await game(() => window.game.places())).find((p) => p.name === TERMINAL);
  const rising = await find();
  log('terminal on day 120:', JSON.stringify(rising));
  assert(rising && rising.progress > 0.25 && rising.progress < 0.45, 'the terminal is drawn a third of the way built');
  await shot('terminal-rising');

  await mouse.click([rising.x, rising.y]);
  await page.waitForTimeout(200);
  const text = await game(() => window.game.panelText());
  log('panel:', text.replace(/\n/g, ' | '));
  assert(/Being built\s*\n?\s*3\d% · opens about/.test(text), 'the site panel says how far the work is and when it opens');
  assert(/Building an LNG terminal\s*\n?\s*3\d% · opens about/.test(text), 'the district rows show the work under way');
  await page.locator('#panel .row', { hasText: 'Being built' }).click();
  await page.waitForTimeout(150);
  const chain = await page.locator('#panel .why').first().innerText();
  log('why:', chain.replace(/\n/g, ' | '));
  assert.strictEqual(await page.locator('#panel .why').count(), 1, 'the why-chain opens once');
  assert(chain.includes('Taiwan is building an LNG terminal at New Taipei'), 'the why-chain names who is building what');
  await shot('terminal-panel');

  await game(() => window.game.advance(250));
  await page.waitForTimeout(200);
  const done = await find();
  log('terminal on day 370:', JSON.stringify(done));
  assert(done && done.progress > 0.999 && done.condition === 1, 'the terminal is finished and whole');
  const toasts = await page.locator('#toasts').innerText();
  log('toasts:', toasts.replace(/\n/g, ' | '));
  assert(toasts.includes('The LNG terminal at New Taipei is open: +4m t of LNG a year.'), 'its opening is told once, with what it adds');
  await shot('terminal-built');
};
