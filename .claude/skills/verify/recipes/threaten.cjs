// play=CHN. The player's own nuclear threat: drag the nation card's warheads chip onto Taipei. The tag
// states what the threat does, the ring asks, and the threat is told; a stamp stands on Beijing, Taiwan's
// war support falls behind the counterfactual the card names, and the same chip dragged again withdraws it.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  await page.click('#bar button[data-speed="0"]');
  const told = async () => (await game(() => window.game.heard().join('\n'))).split('\n').filter(Boolean);
  const openNation = async () => {
    if (!/Your nation/.test(await game(() => window.game.panelText()))) await page.locator('#hand button.nation').click();
    await page.waitForTimeout(100);
  };
  const drag = async (toName, label) => {
    await openNation();
    const el = page.locator('#panel button[data-craft="threat"]');
    await el.scrollIntoViewIfNeeded();
    const b = await el.boundingBox();
    const from = [b.x + b.width / 2, b.y + b.height / 2];
    await game(() => window.game.zoomTo('Taipei', 20));
    await page.waitForTimeout(200);
    const to = await game((n) => window.game.groundPoint(n), toName);
    await page.mouse.move(from[0], from[1]);
    await page.mouse.down();
    await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 6 });
    await page.mouse.move(to[0], to[1], { steps: 6 });
    await page.waitForTimeout(80);
    const tag = await game(() => window.game.tag());
    await shot(label);
    await page.mouse.up();
    await page.waitForTimeout(100);
    return tag;
  };

  await openNation();
  const chip = await page.locator('#panel button[data-craft="threat"]').innerText();
  log('chip:', chip);
  assert.strictEqual(chip, '600 warheads', 'China\'s card holds its warheads (SIPRI 2025)');
  const tag = await drag('Taipei', 'threat-tag');
  log('tag:', tag);
  assert.strictEqual(tag, 'Threaten Taiwan with nuclear use · its people and its backers back the war less · every people thinks less of you · no bomb falls');
  const ring = (await page.locator('#ring').innerText()).split('\n').filter(Boolean);
  log('ring:', ring.join(' | '));
  assert(ring.includes('Threaten Taiwan with nuclear use'), 'the ring asks first');
  await page.locator('#ring button.danger').click();
  log('told:', (await told()).pop());
  const on = await game(() => { const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length, c = g.owners.findIndex((o) => o.iso === 'CHN'), t = g.owners.findIndex((o) => o.iso === 'TWN'); return [s.footing[c * O + t], s.stance[c * O + t]]; });
  assert.deepStrictEqual(on, [5, 0], 'China threatens Taiwan (FOOTING.threat) and is still at peace');

  await game(() => window.game.advance(30));
  const line = (await game(() => window.game.chronicle())).find((l) => /^You threaten Taiwan with nuclear weapons/.test(l.text));
  log('line:', line && `${line.day} ${line.big} ${line.text}`);
  assert(line && line.big, 'the chronicle tells the threat as a headline');
  await game(() => window.game.zoomTo('Beijing', 20));
  await page.waitForTimeout(300);
  const stamp = (await game(() => window.game.marks())).find((m) => m.kind === 'stamp' && /^Nuclear threat/.test(m.text));
  log('stamp:', stamp && `${stamp.region} ${stamp.text.replace('\n', ' / ')}`);
  assert(stamp && stamp.region === 'Beijing' && /against Taiwan$/.test(stamp.text), 'a stamp stands on Beijing naming Taiwan');
  await shot('beijing-stamp');

  const back = await drag('Taipei', 'withdraw-tag');
  log('tag:', back);
  assert.strictEqual(back, 'Withdraw your nuclear threat against Taiwan');
  log('told:', (await told()).pop());
  const after = await game(() => { const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length, c = g.owners.findIndex((o) => o.iso === 'CHN'), t = g.owners.findIndex((o) => o.iso === 'TWN'); return s.footing[c * O + t]; });
  assert.strictEqual(after, 3, 'withdrawn, China is back at its floor, pressure');
};
