// play=CHN. Drag China's wings onto Taipei and Taichung and run three days of war: each raid draws as an arc
// from its base in China's ink with bursts over the target, and the mark on the target counts the aircraft
// the raids lost there; the chronicle names what shot them down.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomTo('Quanzhou', 45));
  await page.waitForTimeout(100);
  const sent = [];
  for (const city of ['Taipei', 'Taichung']) {
    const target = await game((n) => window.game.screenPoint(n), city);
    const wing = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'air' && b.moving < 0 && !sent.includes(b.name))
      .sort((a, b) => Math.hypot(a.x - target[0], a.y - target[1]) - Math.hypot(b.x - target[0], b.y - target[1]))[0];
    assert(wing, `China has a wing in view for ${city}`);
    sent.push(wing.name);
    await mouse.drag([wing.x, wing.y], target);
    const ring = await page.locator('#ring').count() ? await page.locator('#ring').innerText() : '';
    if (/Strike/.test(ring)) await page.locator('#ring button.danger').click();
    log(`${wing.name} (${wing.total} aircraft) onto ${city}`);
  }
  const live = await game(() => window.game.sim.intents.filter((i) => i.origin === 'will' && i.verb === 'strike' && i.status === 'striking').length);
  assert(live >= 2, 'both strikes are live');
  await game(() => window.game.advance(3));
  await game(() => window.game.zoomTo('Taichung', 30));
  await page.waitForTimeout(300);
  const lines = await game(() => window.game.lines());
  const marks = await game(() => window.game.raids());
  log('arcs drawn', lines.raids, 'marks', JSON.stringify(marks));
  assert(lines.raids >= 2, 'each raid draws its arc without being selected');
  const struck = marks.filter((m) => m.targets.some((t) => t === 'Taipei' || t === 'Taichung'));
  assert(struck.length > 0, 'the targets carry raid marks');
  assert(struck.some((m) => m.lost > 0), 'a mark counts the aircraft its raids lost');
  const rep = await game(() => window.game.sim.report().strikes.filter((x) => x.owner === window.game.sim.player).map((x) => ({ planes: Math.round(x.planes), lost: +(x.byFighters + x.byLaunchers).toFixed(1), damage: Math.round(x.damage) })));
  log('today\'s raids', JSON.stringify(rep));
  assert(rep.every((x) => x.lost < x.planes), 'a raid loses some of its aircraft, not all');
  await shot('arcs');
  const told = (await game(() => window.game.chronicle())).map((l) => l.text);
  const loss = told.filter((t) => /raid on .* lost \d+ of \d+ aircraft/.test(t));
  log('raid lines:', loss.slice(-3).join(' | '));
  assert(loss.length > 0, 'the chronicle tells a raid's costly day');
  assert(/to fighters|to air defence/.test(loss[0]), 'the line names what shot them down');
};
