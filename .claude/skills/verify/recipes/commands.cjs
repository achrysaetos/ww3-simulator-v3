// Zoomed out, a nation's forces at home draw one mark per command and arm, named; in between, a
// nation at peace keeps its garrisons behind the lines in one mark per command; close in, every
// formation shows. Pressing a command's mark names it, and dragging it orders the whole command.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const marks = async (label, lon, lat, k) => {
    await game(([a, b, c]) => window.game.zoomToPoint(a, b, c), [lon, lat, k]);
    await page.waitForTimeout(250);
    const b = await game(() => window.game.badges());
    const by = {};
    for (const x of b) by[x.owner] = (by[x.owner] ?? 0) + 1;
    log(`${label}: ${b.length} marks`, JSON.stringify(by), 'commands:', [...new Set(b.filter((x) => x.command).map((x) => x.command))].join(', '));
    await shot(label);
    return b;
  };

  const east = await marks('east-asia', 123, 33, 28);
  const chn = east.filter((b) => b.owner === 'CHN' && b.moving < 0);
  assert(chn.length <= 15, `China draws at most one mark per theatre and arm (${chn.length})`);
  assert(chn.every((b) => /Theatre$/.test(b.command)), 'every Chinese mark at home is a theatre command');
  for (const t of ['Eastern', 'Southern', 'Western', 'Northern', 'Central']) {
    assert(chn.some((b) => b.command === `${t} Theatre` && b.arm === 'army'), `the ${t} Theatre's army has a mark`);
  }
  assert(east.some((b) => b.command === 'US Forces Japan'), 'US forces in Japan draw as US Forces Japan');

  const eastern = chn.find((b) => b.command === 'Eastern Theatre' && b.arm === 'army');
  await mouse.click([eastern.x, eastern.y]);
  const panel = await game(() => window.game.panelText());
  log('panel:', panel.replace(/\s+/g, ' '));
  assert(/Eastern Theatre/.test(panel), 'pressing the mark opens a panel naming the command');
  await shot('eastern-theatre-panel');

  const before = await game(() => window.game.sim.intents.length);
  await mouse.drag([eastern.x, eastern.y], await game(() => window.game.screenPoint('Fuzhou')));
  const sent = await game((n) => window.game.sim.intents.slice(n).filter((it) => it.origin === 'will').map((it) => window.game.sim.world.geo.regions[it.path[0]].name), before);
  log(`dragging the Eastern Theatre's army to Fuzhou sent ${sent.length} orders from`, sent.join(', '));
  assert(sent.length > 1, 'dragging a command moves its forces from every district it covers');
  await shot('eastern-theatre-dragged');

  const mid = await marks('mid', 121, 30, 60);
  assert(mid.some((b) => b.owner === 'CHN' && b.command), 'between the views, garrisons behind the lines keep one mark per command');

  const strait = await marks('strait', 120.5, 24.2, 136);
  assert(strait.every((b) => !b.command), 'at the strait every formation shows on its own');
};
