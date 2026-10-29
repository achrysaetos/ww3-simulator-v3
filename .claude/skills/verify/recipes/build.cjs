// Playing Taiwan: drag the treasury from the hand onto New Taipei with key 3 to build an LNG terminal
// there, then onto Taichung with key 1 for a power plant, passing over Chinese ground where the tag
// offers a gift instead; then watch the terminal rise on the map, read its panel and why-chain, and
// see it finish. Run with the query play=TWN.
const assert = require('assert');
const TERMINAL = 'New Taipei LNG terminal';
module.exports = async ({ page, game, shot, log, mouse }) => {
  const building = (region, kind) => game(([r, k]) => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state;
    const kinds = ['power', 'refinery', 'terminal', 'port', 'airbase', 'factory', 'arms'];
    const o = s.building[window.game.regionId(r) * kinds.length + kinds.indexOf(k)];
    return o >= 0 ? g.owners[o].iso : null;
  }, [region, kind]);
  const lastTold = async () => (await game(() => window.game.heard().join('\n'))).split('\n').filter(Boolean).pop();
  const treasury = async () => {
    const b = await page.locator('#hand [data-hand="treasury"]').boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  /** Carries the treasury over each place in turn, pressing `key` at the first, shooting each tag, and lets go over the last. */
  const carry = async (places, key) => {
    const [cx, cy] = await treasury(), tags = [];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (const [n, label] of places) {
      const [x, y] = await game((p) => window.game.groundPoint(p), n);
      assert.strictEqual(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.id, [x, y]), 'map', `${n} is on the map, not under the margin`);
      await page.mouse.move(x, y, { steps: 8 });
      if (key) { await page.keyboard.press(key); key = null; await page.mouse.move(x + 1, y); }
      await page.waitForTimeout(100);
      tags.push(await game(() => window.game.tag()));
      await shot(label);
    }
    await page.mouse.up();
    await page.waitForTimeout(100);
    return tags;
  };

  await game(() => window.game.zoomTo('New Taipei', 160));
  await page.waitForTimeout(200);
  const [terminalTag] = await carry([['New Taipei', 'drag-terminal']], '3');
  log('tag:', terminalTag);
  assert.strictEqual(terminalTag, 'Build an LNG terminal at New Taipei · $0.4bn, about 12 months · keys 1 to 7 pick what', 'key 3 picks an LNG terminal with its cost and time');
  const told1 = await lastTold();
  log('told:', told1);
  assert.strictEqual(told1, 'Building an LNG terminal at New Taipei: $0.4bn from the treasury over about 12 months.', 'letting go builds there');
  assert.strictEqual(await building('New Taipei', 'terminal'), 'TWN', 'the engine has the terminal under way');

  const [china, plant] = await carry([['Fuzhou', 'drag-over-china'], ['Taichung', 'drag-tag']], '1');
  log('tags:', china, '|', plant);
  assert(/^Give China \$[\d.]+bn from your treasury$/.test(china), 'over Chinese ground the treasury is a gift, not a building');
  assert.strictEqual(plant, 'Build a power plant at Taichung · $1.0bn, about 3 years · keys 1 to 7 pick what', 'over Taichung it builds the power plant picked');
  const told2 = await lastTold();
  log('told:', told2);
  assert.strictEqual(told2, 'Building a power plant at Taichung: $1.0bn from the treasury over about 3 years.', 'dropping the treasury on Taichung builds there');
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
  const told = await game(() => window.game.heard().join('\n'));
  log('told:', told.replace(/\n/g, ' | '));
  assert(told.includes('The LNG terminal at New Taipei is open: +4m t of LNG a year.'), 'its opening is told once, with what it adds');
  await shot('terminal-built');
};
