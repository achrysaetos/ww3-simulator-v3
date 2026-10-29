// play=TWN&seed=10. A seeded crisis, untouched: China presses its claim, gathers at Quanzhou, the United
// States warns China and surges from its home off the map; deterred from a landing, China quarantines
// Taiwan's energy instead and says why, US and Taiwanese ships escort the tankers through the cordon, China
// lifts the quarantine and says why, and the US stands down after it. Taiwan reads it all from China's
// panel (footing and intelligence) and what is told, and sees it on the map: a bracket in China's ink
// rings Quanzhou with the intelligence line's count and age, the US warning and the quarantine ink in as
// headlines, the cordon rings Taiwan's waters, and Beijing carries China's rung word (under CHINA at the strait view).
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const openFuzhou = async () => {
    await page.click('#bar button[data-speed="0"]');
    await game(() => window.game.zoomTo('Fuzhou', 120));
    await page.waitForTimeout(100);
    await mouse.click(await game(() => window.game.groundPoint('Fuzhou')));
    await page.waitForTimeout(150);
    return game(() => window.game.panelText());
  };
  const flat = (x) => x.replace(/\n+/g, ' | ');
  const gatherings = async () => (await game(() => window.game.brackets())).filter((b) => b.regions.includes('Quanzhou'));
  const capitals = async () => {
    await game(() => window.game.zoomToPoint(116.4, 34, 26));
    await page.waitForTimeout(250);
    return game(() => window.game.footings());
  };
  const until = async (day, seen) => {
    while (await game(() => window.game.day()) < day) {
      await game(() => window.game.advance(1));
      seen.push(...await game(() => window.game.heard()));
    }
  };
  assert.strictEqual(await game(() => window.game.sim.world.state.seed), 10, 'the page runs seed 10');
  let panel = await openFuzhou();
  log('day 0:', flat(panel));
  assert(/No gathering seen across from your land\./.test(panel), 'no gathering at the start');
  assert(/FOOTING\s+China presses you: none of its forces in your waters last week\.\s+INTELLIGENCE/i.test(panel), 'at the start China stands only at its floor, pressure on Taiwan');
  assert.deepStrictEqual(await gatherings(), [], 'no gathering bracket at the start');
  assert.deepStrictEqual(await capitals(), [], 'no footing word under any capital at the start: China\'s pressure has its own bracket');

  const told = [];
  await until(118, told);
  panel = await openFuzhou();
  log('day 118:', flat(panel));
  assert(/[\d.,]+[kM]? troops.* gathered at Quanzhou, across from your \S+, up from the [\d.,]+[kM]? you usually see there/.test(panel), 'the intelligence line names the gathering at Quanzhou');
  assert(/China presses its claim on you: its constitution claims your land\./.test(panel), 'the footing line says China presses its claim, and why');
  await shot('intel-gathering');
  const intel = panel.match(/INTELLIGENCE\s*(.+?) gathered at Quanzhou, across from your \S+, up from the ([\d.,]+[kM]?) you usually see there; (seen today|last seen \d+ days ago)\. Confidence (\w+)\./i);
  assert(intel, 'the intelligence line reads as count, place, normal, age and confidence');
  await page.click('#panel button.close');
  await game(() => window.game.zoomTo('Quanzhou', 136));
  await page.waitForTimeout(250);
  const [ring] = await gatherings();
  log('gathering bracket:', JSON.stringify(ring));
  assert(ring && ring.owner === 'CHN' && ring.regions.length === 1, 'one bracket in China\'s ink rings Quanzhou');
  assert.strictEqual(ring.lines[0], `China · ${intel[1]}, up from ${intel[2]}`, 'the bracket counts what the intelligence line counts');
  assert.match(ring.lines[1], new RegExp(`^${intel[3]} · within \\d+% · confidence ${intel[4]}$`), 'the bracket gives the line\'s age, how close its count is, and its confidence');
  const strait = await game(() => window.game.footings());
  log('footing words at the strait:', JSON.stringify(strait));
  assert.deepStrictEqual(strait.map((f) => [f.owner, f.word]), [['CHN', 'pressing']], 'at the strait view, Beijing out of sight, China\'s word stands under its name');
  await shot('gathering-bracket');
  const words = await capitals();
  log('footing words:', JSON.stringify(words));
  assert.deepStrictEqual(words.map((f) => [f.owner, f.word]), [['CHN', 'pressing']], 'Beijing carries China\'s footing word toward you');
  await shot('beijing-pressing');

  let warned = '';
  while (!warned && await game(() => window.game.day()) < 135) {
    await game(() => window.game.advance(1));
    const now = await game(() => window.game.heard());
    told.push(...now);
    warned = now.find((x) => /^The United States warns China: it has seen /.test(x)) ?? '';
  }
  log('warning:', warned, 'on day', await game(() => window.game.day()));
  assert(/across from your \S+, up from the [\d.,]+[kM]? it usually sees there\.$/.test(warned), 'the US warning names the gathering across from Taiwan and the count it rose from');
  assert((await game(() => window.game.chronicle())).find((l) => l.text === warned).big, 'the warning over Taiwan\'s land is momentous');
  await game(() => window.game.zoomTo('Quanzhou', 136));
  await page.waitForTimeout(400);
  const head = await page.$eval('#chronicle .headline', (e) => e.textContent).catch(() => '');
  log('headline:', head);
  assert(head.includes(warned), 'the US warning inks in as the headline');
  await shot('us-warns');

  await game(() => window.game.zoomToPoint(138, 30, 40));
  await page.click('#bar button[data-speed="1"]');
  await page.waitForTimeout(1500);
  await page.click('#bar button[data-speed="0"]');
  const us = await game(() => window.game.convoys().filter((c) => c.owner === 'USA'));
  log('US on the move:', JSON.stringify(us.map((c) => [c.arm, c.here, c.next])));
  assert(us.some((c) => c.arm === 'fleet') && us.some((c) => c.arm === 'air'), 'the United States surges fleets and wings from its home');
  await shot('us-surge');

  const heardBy = async (re, day) => {
    let line = '';
    while (!line && await game(() => window.game.day()) < day) {
      await game(() => window.game.advance(1));
      const now = await game(() => window.game.heard());
      told.push(...now);
      line = now.find((x) => re.test(x)) ?? '';
    }
    return line;
  };
  const quarantine = await heardBy(/^China quarantines your energy shipping/, 200);
  log('quarantine:', quarantine, 'on day', await game(() => window.game.day()));
  assert(/^China quarantines your energy shipping: it reads that the United States would not fight a quarantine\. Its coast guard inspects the tankers bound for your ports and turns them back; food and other goods pass\.$/.test(quarantine), 'China says it quarantines instead, and why');
  assert(!told.some((x) => /^China stands down /.test(x)), 'the press became a quarantine, not a stand-down');
  await game(() => window.game.advance(3));
  await game(() => window.game.zoomTo('Taichung', 45));
  await page.waitForTimeout(400);
  const qHead = await page.$eval('#chronicle .headline', (e) => e.textContent).catch(() => '');
  log('headline:', qHead);
  assert(qHead.includes(quarantine) || (await game(() => window.game.chronicle())).find((l) => l.text === quarantine).big, 'the quarantine is momentous');
  const cordons = await game(() => window.game.cordons());
  log('cordons:', JSON.stringify(cordons));
  assert(cordons.length === 1 && cordons[0].owner === 'CHN' && cordons[0].toward === 'TWN', 'China\'s cordon rings Taiwan\'s waters');
  await shot('cordon');
  const rung = await capitals();
  log('footing words:', JSON.stringify(rung));
  assert.deepStrictEqual(rung.map((f) => [f.owner, f.word]), [['CHN', 'quarantine']], 'Beijing carries the rung word quarantine');
  await shot('beijing-quarantine');

  const down = await heardBy(/^China lifts its quarantine/, 230);
  log('stand-down:', down, 'on day', await game(() => window.game.day()));
  assert(/^China lifts its quarantine of you and stands down its forces at Quanzhou: the United States' ships( and yours)? escort your tankers through its cordon\.$/.test(down), 'China says it lifts the quarantine, and why');
  assert((await game(() => window.game.chronicle())).find((l) => l.text === down).big, 'the lift is momentous');
  await game(() => window.game.zoomTo('Taichung', 45));
  await page.waitForTimeout(400);
  await shot('china-lifts');

  const downDay = await game(() => window.game.day());
  while (!told.includes('The United States stands down toward China.') && await game(() => window.game.day()) < downDay + 42) {
    await game(() => window.game.advance(1));
    told.push(...await game(() => window.game.heard()));
  }
  log('the US stood down on day', await game(() => window.game.day()), `(${(await game(() => window.game.day())) - downDay} days after China)`);
  const news = [...new Set(told)].filter((x) => /warns|watching|stands down|quarantine|escort|enters the war|is at war/.test(x));
  log('the crisis as told:', news);
  assert(news.includes('The United States stands down toward China.'), 'the US stands down once China has gone home');
  panel = await openFuzhou();
  log('after the US stands down:', flat(panel));
  assert(/No gathering seen across from your land\./.test(panel) && /FOOTING\s+China presses you: [^.]+\.\s+INTELLIGENCE/i.test(panel), 'back to its floor');
  await page.click('#panel button.close');
  assert.deepStrictEqual(await gatherings(), [], 'the gathering bracket is gone');
  assert.deepStrictEqual(await capitals(), [], 'Beijing\'s word is gone with the claim');
  assert.deepStrictEqual(await game(() => window.game.cordons()), [], 'the cordon is gone');
  assert(!news.concat(panel).some((x) => /\b(should|consider|recommend|must)\b/i.test(x)), 'nothing suggests what to do');
  await shot('calm-again');
};
