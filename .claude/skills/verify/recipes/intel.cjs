// play=TWN. A rival's panel carries an intelligence line read only from the forces you have seen. At the
// start the US deters China, so there is no sign of an aim. With the US partnership cut (setup only),
// China sets an aim on Kinmen and gathers troops; the line names the aim, the forces and the confidence.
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
  assert(/No sign of an aim in what you have seen of its forces\./.test(panel), 'deterred China shows no sign of an aim');
  await game(() => { const g = window.game.sim.world.geo, O = g.owners.length, i = (c) => g.owners.findIndex((o) => o.iso === c);
    g.partners[i('USA') * O + i('TWN')] = 0; });
  await game(() => window.game.advance(30));
  panel = await openFuzhou();
  log('panel:', panel.replace(/\n+/g, ' | '));
  assert(/Likely aims to take your \S+\. It has [\d.,]+[kM]? troops/.test(panel), 'the line names the aim on your ground and the troops seen');
  assert(/seen today/.test(panel) && /Confidence high\./.test(panel), 'a fresh watched look gives high confidence');
  await shot('intel-aim');
};
