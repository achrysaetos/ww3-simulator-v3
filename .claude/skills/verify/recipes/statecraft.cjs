// Playing South Korea in peace: drag the treasury from the hand onto Fukuoka to give Japan money, drag
// the chips chip onto Qingdao to stop selling China chips, build a factory at Busan by dragging the
// treasury there with key 6,
// then fast-forward and read what each did: Japan's warmer view, China's boycott and colder view,
// the factory's opening told and row, and the month in the nation card.
// Run with the query play=KOR.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const told = async () => (await game(() => window.game.heard().join('\n'))).split('\n').filter(Boolean);
  const box = async (sel) => {
    const el = page.locator(sel);
    await el.scrollIntoViewIfNeeded();
    const b = await el.boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const drag = async (from, toName, label, key) => {
    await game(() => window.game.zoomToPoint(127, 35.5, 40));
    await page.waitForTimeout(200);
    const to = await game((n) => window.game.groundPoint(n), toName);
    await page.mouse.move(from[0], from[1]);
    await page.mouse.down();
    await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 6 });
    await page.mouse.move(to[0], to[1], { steps: 6 });
    if (key) { await page.keyboard.press(key); await page.mouse.move(to[0] + 1, to[1]); }
    await page.waitForTimeout(80);
    const tag = await game(() => window.game.tag());
    await shot(label);
    await page.mouse.up();
    await page.waitForTimeout(80);
    return tag;
  };
  const openNation = async () => {
    if (!/Your nation/.test(await game(() => window.game.panelText()))) await page.locator('#hand button.nation').click();
    await page.waitForTimeout(100);
  };
  const favour = (v, a) => game(([v, a]) => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, i = (x) => g.owners.findIndex((o) => o.iso === x);
    return s.favour[i(v) * g.owners.length + i(a)];
  }, [v, a]);

  await openNation();
  const chips = await page.locator('#panel button[data-craft]').allInnerTexts();
  log('statecraft chips:', chips.join(' | '));
  assert(chips.includes('Chips') && chips.includes('Their goods') && !chips.some((c) => c.startsWith('$')), 'the nation card offers chips and a boycott; the treasury is in the hand');
  await shot('chips');

  const jpnBefore = await favour('JPN', 'KOR');
  const giftTag = await drag(await box('#hand [data-hand="treasury"]'), 'Fukuoka', 'gift-tag');
  log('tag:', giftTag);
  assert(/^Give Japan \$4\.\dbn from your treasury$/.test(giftTag), 'the tag says the gift before the drop');
  const giftTold = (await told()).pop();
  log('told:', giftTold);
  assert(/^Gave Japan \$4\.\dbn: \d+% of its people now view you favourably, [\d.]+ points more\.$/.test(giftTold), 'what is told says how Japan took it');
  const jpnAfter = await favour('JPN', 'KOR');
  assert(jpnAfter - jpnBefore > 0.02, 'the engine warmed Japan toward Korea');

  await openNation();
  const banTag = await drag(await box('#panel button[data-craft="ban:5"]'), 'Qingdao', 'ban-tag');
  log('tag:', banTag);
  assert.strictEqual(banTag, 'Stop selling China chips', 'the tag names the ban');
  const banTold = (await told()).pop();
  log('told:', banTold);
  assert.strictEqual(banTold, 'Stop selling China chips: China\'s people will think less of you.', 'what is told says the ban took');

  const factoryTag = await drag(await box('#hand [data-hand="treasury"]'), 'Busan', 'factory-tag', '6');
  log('tag:', factoryTag, '| told:', (await told()).pop());
  assert(/^Build a factory at Busan · /.test(factoryTag), 'key 6 picks a factory on the tag');

  // The user path is proven; fast-forward through a review and the months the factory takes.
  for (let i = 0; i < 4; i++) {
    await game(() => window.game.advance(14));
    await page.waitForTimeout(50);
  }
  const boycott = await game(() => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length, i = (x) => g.owners.findIndex((o) => o.iso === x);
    return s.ban[(i('CHN') * O + i('KOR')) * 7 + 6];
  });
  assert.strictEqual(boycott, 1, 'China answered the ban with a boycott');
  await game(() => window.game.zoomTo('Qingdao', 120));
  await page.waitForTimeout(200);
  await mouse.click(await game(() => window.game.groundPoint('Qingdao')));
  await page.waitForTimeout(200);
  const china = await game(() => window.game.panelText());
  log('China panel:', china.replace(/\n/g, ' | '));
  assert(/China boycotts your goods\./.test(china), 'China\'s panel names its boycott');
  assert(/You withhold chips from China\./.test(china), 'China\'s panel names your ban');
  assert(/About \d+% of China's people view your nation favourably, down from 30% at the start \(guess/.test(china), 'China\'s panel says its people turned, labelled');
  await shot('china-panel');

  for (let i = 0; i < 25; i++) await game(() => window.game.advance(20));
  const seen = await told();
  log('told:', seen.join(' | '));
  await game(() => window.game.zoomTo('Busan', 120));
  await page.waitForTimeout(200);
  await mouse.click(await game(() => window.game.groundPoint('Busan')));
  await page.waitForTimeout(200);
  const busan = await game(() => window.game.panelText());
  log('Busan panel:', busan.replace(/\n/g, ' | '));
  assert(/Opened here: factory\s*\n?\s*\+\$[\d.]+m output a year/.test(busan), 'Busan shows the factory it opened and what it adds');
  await page.locator('#panel .row', { hasText: 'Output' }).first().click();
  await page.waitForTimeout(150);
  const chain = await page.locator('#panel .why').first().innerText();
  log('why:', chain.replace(/\n/g, ' | '));
  assert(/The new factory opened here adds \$0\.\d\dbn of output a year/.test(chain), 'the output why-chain names the factory');
  await shot('busan-panel');
  await openNation();
  const nation = await game(() => window.game.panelText());
  assert(/Output is \$[\d.]+bn a year, (up|down) [\d.]+% since the start, [\d.-]+% a year; (up|down) [\d.]+% over the last month\./.test(nation), 'the nation card says what the months did to output');
  assert(/The treasury (gained|lost) \$[\d.]+(bn|m)? last month/.test(nation), 'the nation card says what last month did to the treasury');
};
