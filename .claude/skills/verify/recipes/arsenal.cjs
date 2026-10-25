// play=CHN. An army's card names the kit it fields by type (Type 99A tanks, PCH-191 guns). In the
// nation's panel the arms works line sets what war money makes: press the tank and, with the
// military budget raised, the first of the month tells how many tanks were made, by name.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomToPoint(118.6, 24.75, 300));
  await page.waitForTimeout(300);
  const army = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'army' && b.moving < 0).sort((a, b) => b.total - a.total)[0];
  await page.mouse.click(army.x, army.y);
  await page.waitForTimeout(200);
  const card = await game(() => window.game.panelText());
  log('card:', card.replace(/\n+/g, ' | '));
  assert(/Type 99A|Type 96B|PCH-191|PLZ-05|HQ-9/.test(card), 'the card names the kit by type');
  await shot('kit-names');

  await game(() => window.game.zoomTo('Beijing', 45));
  await page.waitForTimeout(150);
  await mouse.click(await game(() => window.game.groundPoint('Beijing')));
  await page.waitForTimeout(150);
  assert.equal(await page.locator('button.makechip[data-make]').count(), 4, 'most needed and one chip per kind');
  assert(await page.locator('button.makechip[data-make="-1"]').evaluate((el) => el.classList.contains('on')), 'the works start on most needed');
  await page.locator('button.makechip[data-make="0"]').click();
  await page.waitForTimeout(150);
  assert(await page.locator('button.makechip[data-make="0"]').evaluate((el) => el.classList.contains('on')), 'the tank chip is now on');
  assert.equal(await game(() => window.game.sim.world.state.makes[window.game.sim.player]), 0, 'the world makes armour');
  const input = page.locator('input[data-setting="1"]');
  await input.evaluate((el) => { el.value = '2'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(150);
  await shot('makes-tanks');
  await game(() => window.game.advance(31));
  await page.waitForTimeout(200);
  const toasts = await page.locator('#toasts').innerText();
  log('toasts:', toasts.replace(/\n+/g, ' | '));
  assert(/This month your arms works made [\d,.k]+ tanks \(Type 99A\)/.test(toasts), 'the month tells how many tanks were made, by name');
  await shot('delivered');
};
