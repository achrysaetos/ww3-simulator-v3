// play=CHN. Drag a Chinese army near Wenzhou onto a neighbouring Chinese district: before letting go the tag says
// when it arrives, and it arrives that day. Then drag China's badge nearest Taipei onto Taipei: the
// tag names the beach, the first and last waves' days and the lift; confirm war in the ring, and watch the landing play out.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const DATE = '\\d{1,2} [A-Z][a-z]{2}';
  /** Press a badge, move to a region, read the tag, and let go. */
  const dragTo = async (badge, to, label) => {
    const [x, y] = await game((n) => window.game.screenPoint(n), to);
    await page.mouse.move(badge.x, badge.y);
    await page.mouse.down();
    await page.mouse.move((badge.x + x) / 2, (badge.y + y) / 2, { steps: 6 });
    await page.mouse.move(x, y, { steps: 6 });
    await page.waitForTimeout(60);
    const tag = await game(() => window.game.tag());
    const box = await game(() => window.game.tagBox());
    log(`${label} tag:`, tag, 'box', JSON.stringify(box));
    assert(box && box.x >= 0 && box.x + box.w <= box.right && box.y >= 0 && box.y + box.h <= 900, 'the tag sits inside the map, clear of the margin panel');
    await shot(label);
    await page.mouse.up();
    return tag;
  };

  await game(() => window.game.zoomTo('Wenzhou', 90));
  await page.waitForTimeout(150);
  const army = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && !b.regions.includes('Quanzhou') && b.regions.length === 1 && b.moving < 0);
  log('march badge', army && army.regions);
  assert(army, 'a Chinese army badge of one district is in view');
  const next = await game((own) => {
    const { geo: g, state: s } = window.game.sim.world, at = g.regions.find((r) => r.name === own[0]).id;
    for (let k = g.adjStart[at]; k < g.adjStart[at + 1]; k++) {
      const l = g.links[g.adjLink[k]], n = l.a === at ? l.b : l.a;
      if (l.kind === 'land' && s.holder[n] === s.holder[at] && !own.includes(g.regions[n].name)) return g.regions[n].name;
    }
    return null;
  }, army.regions);
  assert(next, 'its district has a Chinese neighbour');
  const march = await dragTo(army, next, 'march-tag');
  const when = march.match(new RegExp(`· arrives (?:first )?(${DATE})`));
  assert(new RegExp(`^Move to ${next} · all [\\d.,]+k? troops · arrives (first ${DATE}, last )?${DATE}`).test(march), 'the tag says when the march arrives');
  let arrived = null;
  for (let d = 0; d < 30 && !arrived; d++) {
    await game(() => window.game.advance(1));
    const told = (await game(() => window.game.heard().join('\n'))).split('\n').find((t) => t.startsWith(`Forces arrived at ${next}`));
    if (told) arrived = await page.locator('#date').innerText();
  }
  log('promised', when && when[1], 'arrived', arrived);
  assert(arrived, 'the march arrived');
  const day = (t) => Date.parse(`${t} 2025 UTC`) / 864e5;
  assert(Math.abs(day(arrived.replace(/ \d{4}$/, '')) - day(when[1])) <= 1, 'the first troops arrived on the day the tag said');
  await shot('march-arrived');

  await game(() => window.game.zoomTo('Quanzhou', 45));
  await page.waitForTimeout(100);
  const badges = await game(() => window.game.badges());
  const own = badges
    .find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Quanzhou'));
  log('dragging badge', own);
  const take = await dragTo(own, 'Taipei', 'take-tag');
  assert(new RegExp(`^Take Taipei · all [\\d.,]+k? troops · lands at \\w[\\w ]*, in Taipei (first )?${DATE}`).test(take), 'the tag names the beach and the day');
  assert(/ · (sails from \w+, )?[\d.,]+k? berths land [\d.,]+k? a day( · \d+ of \d+ places cannot go)? · means war$/.test(take), 'the tag says what the ships land a day');
  const ring = await page.locator('#ring').innerText();
  log('ring:', ring.replace(/\n/g, ' | '));
  assert(/Take Taipei/.test(ring), 'taking a nation at peace asks through the ring');
  assert.equal(await page.locator('#ring button').count(), 3, 'the ring offers the take, a gift and Cancel');
  assert(/Give these forces to Taiwan/.test(ring), 'the ring offers a gift');
  assert(await page.locator('button[data-speed="0"].on').count() === 1, 'the ring pauses the clock');
  await shot('ring');
  await page.locator('#ring button.danger').click();
  const told = await game(() => window.game.heard().join('\n'));
  log('told:', told);
  assert(/Taking Taipei/.test(told), 'order confirmed on the tag');
  const before = await game(() => window.game.sim.intents.map((i) => i.status));
  assert(before.includes('moving'), 'an intent is moving');
  // Fast-forward through the verification hook; the clock buttons are covered by clock.cjs.
  // Orders that ended more than 30 days ago are dropped, so keep the last statuses seen.
  let mine = [];
  for (let d = 0; d < 40; d += 5) {
    await game(() => window.game.advance(5));
    const now = await game(() => window.game.sim.intents.filter((i) => i.origin === 'will').map((i) => `${i.status}${i.reason ? ' (' + i.reason + ')' : ''}`));
    if (now.length) mine = now;
    log('day', await game(() => window.game.day()), await game(() => window.game.sim.intents.map((i) => `${i.status}${i.reason ? ' (' + i.reason + ')' : ''}`)), 'battles', await game(() => window.game.sim.report().battles.length));
  }
  await shot('after-40-days');
  log('the player\'s orders, last seen', mine);
  assert(mine.length > 0, 'the player\'s take was seen');
  assert(!mine.includes('moving') || (await game(() => window.game.sim.report().battles.length)) > 0, 'the landing either ended or is still fighting');
};
