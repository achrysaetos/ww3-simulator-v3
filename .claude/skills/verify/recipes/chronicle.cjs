// play=CHN. Drags the Quanzhou army onto Jinhu and confirms the act of war. What the drop did stays on
// the drag tag where it was let go; the margin's headline inks in the war at once. Days on, the
// landing is beaten off: the margin shows three lines under the headline and the rest on a click,
// and clicking the evacuation's line opens its why-chain as it stood that day. No toast is left in the page.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  assert.strictEqual(await page.locator('#toasts, .toast').count(), 0, 'no toast DOM in the page');
  assert(await page.locator('#chronicle').isHidden(), 'a new game has nothing in its chronicle');
  await game(() => window.game.plant('Jinhu', 'TWN', 0, 30000));
  await game(() => window.game.zoomTo('Quanzhou', 90));
  await page.waitForTimeout(150);
  const army = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Quanzhou') && b.moving < 0);
  assert(army, 'the Quanzhou army badge is in view');
  const [x, y] = await game(() => window.game.screenPoint('Jinhu'));
  await page.mouse.move(army.x, army.y);
  await page.mouse.down();
  await page.mouse.move((army.x + x) / 2, (army.y + y) / 2, { steps: 6 });
  await page.mouse.move(x, y, { steps: 6 });
  log('tag:', await game(() => window.game.tag()));
  await page.mouse.up();
  await page.locator('#ring button.danger').click();
  // Cover the landing from the air, as tools/scenario.ts airCover does: every wing in reach of Jinhu on support.
  // Uncovered, Taiwan's air force holds the sky over Kinmen and bombs the landing out before its ground can beat it.
  const covered = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, f = sim.world.state.forms, j = g.regions.find((r) => r.name === 'Jinhu').id;
    const near = (r) => Math.hypot((g.regions[r].lon - g.regions[j].lon) * Math.cos((g.regions[j].lat * Math.PI) / 180), g.regions[r].lat - g.regions[j].lat) * 111 <= sim.params.airRangeKm;
    const forms = [];
    for (let i = 0; i < f.alive.length; i++) if (f.alive[i] && f.owner[i] === sim.player && f.arm[i] === 2 && near(f.region[i])) forms.push({ slot: i, gen: f.gen[i] });
    return sim.order({ owner: sim.player, origin: 'will', act: { verb: 'posture', forms, posture: 'support' } }).ok;
  });
  assert(covered, 'China\'s wings in reach of Jinhu go on support');
  await page.waitForTimeout(100);
  const said = await game(() => window.game.said());
  log('said at the drop:', said);
  assert(/^Taking Jinhu.*war with Taiwan/.test(said), 'what the drop did stays on the tag');
  await shot('said-on-tag');

  const head = page.locator('#chronicle .headline');
  assert.strictEqual(await head.count(), 1, 'one headline');
  const headText = await head.innerText();
  log('headline:', headText.replace(/\n/g, ' | '));
  assert(/War with Taiwan\.$/.test(headText), 'the war inks in as the headline at once');
  await page.waitForTimeout(1500);
  await shot('war-headline');

  for (let d = 0; d < 20 && !(await game(() => window.game.chronicle())).some((l) => /went aboard/.test(l.text)); d++) await game(() => window.game.advance(1));
  await game(() => window.game.advance(4));
  await page.waitForTimeout(150);
  const lines = await game(() => window.game.chronicle());
  log('chronicle:', lines.map((l) => `${l.day}${l.big ? '*' : ''} ${l.text}`).join(' || '));
  const order = [/^War with Taiwan\./, /^Battle at Jinhu: your troops come ashore/, /fell back from Jinhu|beaten off the beach at Jinhu/, /^Beaten at Jinhu, .+ went aboard/];
  let at = -1;
  for (const re of order) {
    const i = lines.findIndex((l, k) => k > at && re.test(l.text));
    assert(i > at, `the chronicle tells ${re} after what came before`);
    at = i;
  }
  const visible = await page.locator('#chronicle .line').count();
  assert.strictEqual(visible, 3, 'three lines show under the headline');
  assert(await page.locator('#chronicle button.more').isVisible(), 'the rest wait for a click');
  await shot('three-lines');

  await page.locator('#chronicle button.more').click();
  const all = await page.locator('#chronicle .line').count();
  log('lines after the click:', all);
  assert(all > 3, 'a click shows every line');
  await page.locator('#chronicle .line', { hasText: 'went aboard' }).first().click();
  const why = page.locator('#chronicle .line.open + .why');
  assert(await why.isVisible(), 'clicking the evacuation line opens its why-chain');
  const chain = await why.innerText();
  log('why:', chain.replace(/\n/g, ' | '));
  assert(/battle in Jinhu/.test(chain), 'the why-chain says the troops fell in battle at Jinhu, as it stood that day');
  await shot('evacuation-why');
  assert.strictEqual(await page.locator('#toasts, .toast').count(), 0, 'no toast DOM after a war');
};
