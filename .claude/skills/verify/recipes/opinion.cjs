// play=TWN. The clock strip says how many of your people back you. A district's panel gives voices:
// what its people would say, each line the biggest pull on their views with its number. Raising the
// tax brings a voice about the tax; relief steps and a crackdown, in the nation card, are the nation's levers on opinion.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const backs = () => page.locator('#backs').innerText();
  log('strip:', await backs());
  assert(/^\d+% back you$/.test(await backs()), 'the clock strip says how many back you');
  const openTaipei = async () => {
    await page.click('#bar button[data-speed="0"]');
    await game(() => window.game.zoomTo('Taipei', 120));
    await page.waitForTimeout(100);
    await mouse.click(await game(() => window.game.groundPoint('Taipei')));
    await page.waitForTimeout(150);
    return game(() => window.game.panelText());
  };
  let panel = await openTaipei();
  assert(!/Voices/i.test(panel), 'at peace on the first day, nobody pulls on views: no voices');
  const nation = async () => { if (!(await page.locator('#panel .steps').count())) await page.locator('#hand button.nation').click(); };
  /** Presses step `n` (0 first) of the nation card's row for a setting (0 tax, 1 relief), returning its words. */
  const step = async (row, n) => {
    await nation();
    const b = page.locator('#panel .steps').nth(row).locator('button').nth(n);
    const words = await b.innerText();
    await b.click();
    await page.waitForTimeout(100);
    return words;
  };
  const top = await step(0, -1);
  await game(() => window.game.advance(20));
  panel = await openTaipei();
  log('panel:', panel.replace(/\n+/g, ' | '));
  assert(/Voices/i.test(panel) && new RegExp(`They take ${top} of everything we make now\\.`).test(panel), `a voice names the tax and its rate (${top})`);
  assert(/(a pensioner|a student|worker|a farmer) in Taipei/.test(panel), 'the speaker is one of the district\'s own people');
  await shot('voices-tax');
  const before = await backs();
  await step(0, 1);
  assert.strictEqual(await step(1, 3), '3%', 'the top relief step is 3% of output');
  assert(/Relief 3\.0% of output from now on\./.test(await game(() => window.game.heard().pop())), 'the relief step is told');
  await page.locator('button[data-crackdown]').click();
  await page.waitForTimeout(100);
  assert.equal(await game(() => window.game.sim.world.state.setting[window.game.sim.player * 4 + 3]), 1, 'the crackdown is on');
  assert(/Crackdown on/.test(await page.locator('button[data-crackdown]').innerText()), 'the button says the crackdown is on');
  await page.locator('button[data-crackdown]').click();
  await page.waitForTimeout(100);
  await game(() => window.game.advance(40));
  panel = await openTaipei();
  log('backing', before, '->', await backs(), '| panel:', panel.replace(/\n+/g, ' | '));
  assert(Number(/\d+/.exec(await backs())[0]) > Number(/\d+/.exec(before)[0]), 'with the tax back down and relief paid, more back you');
  await shot('relief');
};
