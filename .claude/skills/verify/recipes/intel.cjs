// play=TWN. A rival's panel carries an intelligence line read only from the forces you have seen. At the
// start China reads the US as fighting for Taiwan in full, so nothing gathers. With the US partnership
// cut (setup only), China presses its claim and gathers troops at Quanzhou; the line names the place,
// the forces against what you usually see there and the confidence.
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
  let panel = await openFuzhou();
  log('panel:', panel.replace(/\n+/g, ' | '));
  assert(/No gathering seen across from your land\./.test(panel), 'deterred China shows no gathering');
  await game(() => { const g = window.game.sim.world.geo, O = g.owners.length, i = (c) => g.owners.findIndex((o) => o.iso === c);
    g.partners[i('USA') * O + i('TWN')] = 0; });
  await game(() => window.game.advance(30));
  panel = await openFuzhou();
  log('panel:', panel.replace(/\n+/g, ' | '));
  assert(/[\d.,]+[kM]? troops.* gathered at \S+, across from your \S+, up from the [\d.,]+[kM]? you usually see there/.test(panel), 'the line names the gathering, your ground across from it and the count it rose from');
  assert(/seen today/.test(panel) && /Confidence high\./.test(panel), 'a fresh watched look gives high confidence');
  await shot('intel-aim');
};
