// play=CHN. The margin says from the first second what the player aims at and what it holds, and
// nothing in the DOM sits over the map but the drag tag (drawn on the canvas) and the ring. The clock
// strip names the next calm crossing window; the aim block reads "No aim" beside the flag and fills
// after a flag drag; the hand counts the treasury, reservists, missiles and interceptors, and a step
// of the military budget on the treasury row changes the treasury's daily change. With three battles,
// the margin shows one card and two lines, and a line picks its battle for the card.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const overMap = () => page.evaluate(() => {
    const right = innerWidth - document.getElementById('margin').getBoundingClientRect().width;
    return [...document.querySelectorAll('body *')].filter((el) => {
      if (el.id === 'map' || el.closest('#ring')) return false;
      const r = el.getBoundingClientRect(), css = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && css.visibility !== 'hidden' && css.display !== 'none' && r.left < right - 0.5 && r.bottom > 0 && r.top < innerHeight;
    }).map((el) => el.id || el.className || el.tagName);
  });
  await game(() => window.game.zoomToPoint(119.6, 24.4, 120));
  await page.waitForTimeout(250);
  const clear = await overMap();
  log('DOM over the map at the start:', JSON.stringify(clear));
  assert.deepStrictEqual(clear, [], 'nothing in the DOM sits over the map at the start');
  const clock = await page.locator('#bar').innerText();
  log('clock strip:', clock.replace(/\n+/g, ' | '));
  assert(/calm from \d+ Apr/.test(await page.locator('#window').innerText()), 'the clock strip names the next calm window');
  assert.strictEqual((await page.locator('#aim-body').innerText()).trim(), 'No aim', 'the aim block reads No aim');
  assert(await page.locator('#aim #flag svg').isVisible(), 'the flag sits beside it');
  const hand = await page.locator('#hand').innerText();
  log('hand:', hand.replace(/\n+/g, ' | '));
  for (const row of ['Treasury', 'Reservists', 'Missiles', 'Interceptors']) assert(new RegExp(`${row}\\n?\\s*[\\d.,$]+(k|m|bn)?`).test(hand), `the hand counts ${row.toLowerCase()}`);
  await shot('start');

  const flag = await page.locator('#flag').boundingBox();
  await mouse.drag([flag.x + flag.width / 2, flag.y + flag.height / 2], await game(() => window.game.groundPoint('Jinhu')));
  await page.waitForTimeout(200);
  const aim = await page.locator('#aim').innerText();
  log('aim:', aim.replace(/\n+/g, ' | '));
  assert(/Take Jinhu/.test(aim) && (await page.locator('#aim .ob').count()) >= 3, 'the aim block fills with the aim and what stands in its way');
  assert.deepStrictEqual(await overMap(), [], 'the filled aim block is in the margin, not over the map');

  const change = async () => {
    const t = await page.locator('#hand .hrow', { hasText: /Treasury|National debt/ }).locator('.d').innerText();
    const m = /([+−])\$([\d.]+)(k|m|bn)? a day/.exec(t);
    const n = m ? Number(m[2]) * { k: 1e3, m: 1e6, bn: 1e9 }[m[3]] * (m[1] === '−' ? -1 : 1) : 0;
    return { text: t, n };
  };
  await game(() => window.game.advance(1));
  await page.waitForTimeout(100);
  const before = await change();
  await page.locator('#hand button.nation').click();
  await page.waitForTimeout(100);
  const card = await page.locator('#panel').innerText();
  assert(/Your nation/.test(card) && /Tax/.test(card) && /Relief/.test(card), 'the nation name opens the nation card with the national levers');
  await page.locator('#hand .steps button', { hasText: '×3' }).click();
  await game(() => window.game.advance(1));
  await page.waitForTimeout(100);
  const after = await change();
  log('treasury change a day:', before.text, '->', after.text, 'after the military budget went to x3');
  assert(after.n < before.n - 1e6, 'a budget step lowers the treasury\'s daily change');
  await shot('nation-card');

  const district = await game(() => { window.game.select('Fuzhou'); return window.game.panelText(); });
  assert(!/Tax|Budget|Treasury|Build/.test(district), 'a district card carries no national controls, counts or build chips');
  await page.keyboard.press('Escape');

  await game(() => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length;
    const iso = (c) => g.owners.findIndex((o) => o.iso === c), chn = iso('CHN'), twn = iso('TWN');
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = 1;
    window.game.plant('Jinhu', 'CHN', 0, 60000);
    window.game.plant('Nangan', 'CHN', 0, 20000);
    window.game.plant('Magong', 'CHN', 0, 30000);
    window.game.advance(1);
  });
  await page.waitForTimeout(300);
  const cards = await page.locator('#battles .battle').count(), lines = await page.locator('#battles .bline').allInnerTexts();
  log('battle cards', cards, 'lines', JSON.stringify(lines));
  assert.strictEqual(cards, 1, 'three battles show one card');
  assert.strictEqual(lines.length, 2, 'and two lines');
  assert(/Jinhu/.test(await page.locator('#battles .battle').innerText()), 'the card is the largest battle');
  assert.deepStrictEqual(await overMap(), [], 'the battles are in the margin, not over the map');
  await shot('three-battles');
  const pick = lines.find((l) => /Magong|Nangan/.test(l)), place = /Magong|Nangan/.exec(pick)[0];
  await page.locator('#battles .bline', { hasText: place }).click();
  await page.waitForTimeout(150);
  assert(new RegExp(place).test(await page.locator('#battles .battle').innerText()), `a line picks its battle for the card (${place})`);
  assert(await page.locator('#battles .bline', { hasText: 'Jinhu' }).isVisible(), 'the largest battle drops to a line');
  await shot('picked-battle');
};
