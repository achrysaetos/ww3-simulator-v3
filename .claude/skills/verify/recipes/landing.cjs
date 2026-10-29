// play=CHN. Drag the Fuzhou army onto Zhongli: the tag says how few the ships in its port lift, and
// when the landing fails its toast says why. Then drag the Quanzhou, Shanghai and Guangzhou fleets to
// blockade Kaohsiung, and on 11 April drag the Quanzhou army onto Taichung: the tag says no ships are
// there to carry it, and letting go orders nothing.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const badgeOf = async (arm, region) => (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === arm && b.regions.includes(region) && b.moving < 0);
  /** Press a badge, move to a region, read the tag, and let go. */
  const dragTo = async (badge, to, label) => {
    const [x, y] = await game((n) => window.game.screenPoint(n), to);
    await page.mouse.move(badge.x, badge.y);
    await page.mouse.down();
    await page.mouse.move((badge.x + x) / 2, (badge.y + y) / 2, { steps: 6 });
    await page.mouse.move(x, y, { steps: 6 });
    await page.waitForTimeout(60);
    const tag = await game(() => window.game.tag());
    log(`${label} tag:`, tag);
    await shot(label);
    await page.mouse.up();
    return tag;
  };
  const toasts = async () => (await page.locator('#toasts').innerText()).split('\n');

  await game(() => window.game.zoomTo('Fuzhou', 90));
  await page.waitForTimeout(150);
  const fuzhou = await badgeOf('army', 'Fuzhou');
  assert(fuzhou, 'the Fuzhou army badge is in view');
  log('ships at Fuzhou', await game(() => window.game.truth('Fuzhou', 'CHN', 1)), 'troops', await game(() => window.game.truth('Fuzhou', 'CHN', 0)));
  const partTag = await dragTo(fuzhou, 'Zhongli', 'partial-lift');
  assert(/^Take Zhongli · all [\d.,]+k? troops · ashore \d{1,2} [A-Z][a-z]{2} · ships lift [\d.,]+k? of [\d.,]+k?( · \d+ of \d+ places cannot go)? · means war$/.test(partTag), 'the tag says how many the ships at Fuzhou lift');
  const ring = await page.locator('#ring').innerText();
  log('ring:', ring.replace(/\n/g, ' | '));
  assert(ring.startsWith('Take Zhongli (war with Taiwan)'), 'the ring leads with the take the drag implied');
  await page.locator('#ring button.danger').click();
  const taking = (await toasts()).pop();
  log('toast:', taking);
  assert(/^Taking Zhongli/.test(taking), 'the landing is ordered');
  const id = await game(() => window.game.sim.intents.filter((i) => i.verb === 'take' && i.origin === 'will').pop().id);
  let ended = null;
  for (let d = 0; d < 40 && !ended; d++) {
    await game(() => window.game.advance(1));
    ended = await game((i) => { const it = window.game.sim.intents.find((x) => x.id === i); return it && it.status !== 'moving' ? { status: it.status, reason: it.reason } : null; }, id);
  }
  log('landing ended', JSON.stringify(ended));
  const told = (await toasts()).filter((t) => t.startsWith('The order to take Zhongli ended'));
  log('end toast:', told.join(' | '));
  if (ended && ended.status === 'impossible') {
    assert.strictEqual(told.length, 1, 'the failure is told once');
    assert(/its ships lifted only \d+% of the troops/.test(told[0]), 'the end toast says the ships lifted only part of the army');
  }
  await shot('landing-ended');

  for (const port of ['Quanzhou', 'Shanghai', 'Guangzhou']) {
    await game(() => window.game.zoomToPoint(118.5, 26.8, 60));
    await page.waitForTimeout(150);
    const fleet = await badgeOf('fleet', port);
    // The landing took Quanzhou's ships as its lift; they stay in the strait.
    if (!fleet) { log(`no idle fleet at ${port}`); continue; }
    const tag = await dragTo(fleet, 'Kaohsiung', `blockade-from-${port}`);
    assert(/^Blockade Taiwan's coast/.test(tag), 'the tag says the fleet will blockade');
    if (await page.locator('#ring').isVisible()) await page.locator('#ring button.danger').click();
    log('toast:', (await toasts()).pop());
  }
  const blockading = await game(() => window.game.sim.intents.filter((i) => i.origin === 'will' && i.status === 'moving' && i.carry[1] > 0).length);
  log('blockade orders under way', blockading);
  assert(blockading > 0, 'the fleets sail to blockade');

  await game(() => window.game.advance(100 - window.game.day()));
  log('date', await page.locator('#date').innerText());
  assert.strictEqual(await page.locator('#date').innerText(), '11 Apr 2025', 'the drag happens on 11 April 2025');
  await game(() => window.game.zoomTo('Quanzhou', 45));
  await page.waitForTimeout(150);
  const army = await badgeOf('army', 'Quanzhou');
  assert(army, 'the Quanzhou army badge is in view');
  const ships = await game(() => window.game.truth('Quanzhou', 'CHN', 1));
  log('ships at Quanzhou', ships, 'troops', await game(() => window.game.truth('Quanzhou', 'CHN', 0)));
  const intentsBefore = await game(() => window.game.sim.intents.length);
  const tag = await dragTo(army, 'Taichung', 'no-ships');
  assert(/^No ships at \w+ to carry them; your fleets are at sea$/.test(tag), 'before letting go, the tag says nobody can carry the army');
  assert(!(await page.locator('#ring').isVisible()), 'letting go opens no ring');
  const refused = (await toasts()).pop();
  log('toast:', refused);
  assert.strictEqual(refused, `Cannot take Taichung: ${tag.replace(/^N/, 'n')}.`, 'the toast gives the reason the tag gave');
  const made = await game((n) => window.game.sim.intents.slice(n).length, intentsBefore);
  assert.strictEqual(made, 0, 'no order was made: nothing happened');

};
