// play=TWN. China's coast guard quarantines Taiwan (set up through the same order the ring gives):
// the start inks in as the headline, the cordon in China's ink rings Taiwan's waters, China's card
// names the quarantine with no presence bracket beside the cordon, and Taiwan's ships sailed into the
// cordon cut what it turns back.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await page.click('#bar button[data-speed="0"]');
  const ok = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, chn = g.owners.findIndex((o) => o.iso === 'CHN');
    const bureau = g.formations.findIndex((d) => d.name === 'China Coast Guard East Sea Bureau');
    const slot = [...s.forms.alive.keys()].find((i) => s.forms.alive[i] && s.forms.nameOf[i] === bureau);
    return sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: [{ slot, gen: s.forms.gen[slot] }], coast: g.regions.find((r) => r.name === 'Kaohsiung').id, quarantine: true } }).ok;
  });
  assert(ok, 'China quarantines Taiwan');
  await game(() => window.game.advance(1));
  await page.waitForTimeout(200);
  const head = page.locator('#chronicle .headline');
  assert.strictEqual(await head.count(), 1, 'one headline');
  const headText = await head.innerText();
  log('headline:', headText.replace(/\n/g, ' | '));
  assert(/China quarantines your energy shipping: its ships inspect the tankers bound for your ports and turn them back\. Food and other goods pass\. It is not war\./.test(headText), 'the quarantine inks in as the headline');
  await shot('headline');

  await game(() => window.game.advance(8));
  await game(() => window.game.zoomTo('Taichung', 45));
  await page.waitForTimeout(300);
  const cordons = await game(() => window.game.cordons());
  log('cordons:', JSON.stringify(cordons));
  assert(cordons.length === 1 && cordons[0].owner === 'CHN' && cordons[0].toward === 'TWN', 'China\'s cordon rings Taiwan\'s waters');
  assert.deepStrictEqual(await game(() => window.game.brackets()), [], 'the cordon is the one mark for China\'s ships: no presence bracket beside it');
  const week = (await game(() => window.game.chronicle())).find((l) => /^Quarantine, week 1: China turned back \d+% of the tankers bound for you\. Your LNG lasts/.test(l.text));
  log('week 1:', week && week.text);
  assert(week && !week.big, 'a weekly line tells Taiwan its LNG days, not as a headline');
  await shot('cordon');

  await game(() => window.game.zoomTo('Beijing', 60));
  await page.waitForTimeout(150);
  await mouse.click(await game(() => window.game.groundPoint('Beijing')));
  await page.waitForTimeout(150);
  const card = await game(() => window.game.panelText());
  log('China card:', card.replace(/\n+/g, ' | '));
  assert(/China quarantines your energy shipping since .+: \d+% of the tankers bound for you were turned back yesterday\. It is not war\./.test(card), 'China\'s card names the quarantine');
  await page.click('#panel button.close');

  const before = Number(/(\d+)%/.exec(cordons[0].words)[1]);
  for (const z of cordons[0].zones) await game((zone) => window.game.plant(zone, 'TWN', 1, 3000), z);
  await game(() => window.game.advance(2));
  await game(() => window.game.zoomTo('Taichung', 45));
  await page.waitForTimeout(300);
  const after = Number(/(\d+)%/.exec((await game(() => window.game.cordons()))[0].words)[1]);
  log('turned back before and after Taiwan\'s escorts:', before, after);
  assert(after < before / 2, 'escorts in the cordon let tankers through');
  await shot('escorted');
};
