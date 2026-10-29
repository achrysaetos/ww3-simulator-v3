// play=TWN. The clock strip says how many of your people back you. A district's panel gives voices:
// what its people would say, each line the biggest pull on their views with its number. Raising the
// tax brings a voice about the tax; relief and a crackdown, in the nation card, are the nation's levers on opinion.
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
  const nation = async () => { if (!(await page.locator('#panel input[data-setting]').count())) await page.locator('#hand button.nation').click(); };
  const set = async (k, v) => {
    await nation();
    await page.locator(`input[data-setting="${k}"]`).evaluate((el, v) => { el.value = String(v); el.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    await page.waitForTimeout(100);
  };
  await set(0, 0.4);
  await game(() => window.game.advance(20));
  panel = await openTaipei();
  log('panel:', panel.replace(/\n+/g, ' | '));
  assert(/Voices/i.test(panel) && /They take 40% of everything we make now\./.test(panel), 'a voice names the tax and its rate');
  assert(/(a pensioner|a student|worker|a farmer) in Taipei/.test(panel), 'the speaker is one of the district\'s own people');
  await shot('voices-tax');
  const before = await backs();
  await set(0, 0.14);
  await set(2, 0.03);
  assert(/Relief 3\.0% of output/.test(await page.locator('label:has(input[data-setting="2"]) span').innerText()), 'the relief slider says its share of output');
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
