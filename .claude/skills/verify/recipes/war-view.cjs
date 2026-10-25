// The same war states, photographed and counted, so a change to how war is drawn can be compared:
// a war over Taiwan at the strait view and at the East Asia view, a raid target selected, a blockade
// close in, and the Korean front. Wars start through the order shortcut and the days step with
// `advance`, so every run reaches the same day.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const settle = async () => {
    await page.locator('#bar button[data-speed="1"]').click();
    await page.waitForTimeout(800);
    await page.locator('#bar button[data-speed="0"]').click();
    await page.waitForTimeout(150);
  };
  const look = async (label) => {
    await page.waitForTimeout(150);
    const seen = await game(() => ({ day: window.game.day(), lines: window.game.lines(), marks: window.game.raids() }));
    log(label, JSON.stringify(seen));
    await shot(label);
    return seen;
  };

  await game(() => { window.game.order('take', 'Quanzhou', 'Taipei'); window.game.order('take', 'Xiamen', 'Kaohsiung'); window.game.advance(40); });
  await game(() => window.game.zoomToPoint(120.5, 24.2, 136));
  await settle();
  const strait = await look('war-strait');
  await game(() => window.game.zoomToPoint(123, 33, 28));
  await look('war-east-asia');

  // Select the land target raided with the most planes, by clicking its ground.
  const target = await game(() => {
    const s = window.game.sim, w = s.world, by = new Map();
    for (const it of s.intents) if (it.status === 'striking' && w.geo.regions[it.path[1]].kind === 'land') by.set(it.path[1], (by.get(it.path[1]) ?? 0) + it.carry[2]);
    const best = [...by].sort((a, b) => b[1] - a[1])[0];
    return best ? w.geo.regions[best[0]].name : null;
  });
  log('raided hardest:', target);
  assert(target, 'someone is raiding');
  await game((n) => window.game.zoomTo(n, 136), target);
  await page.waitForTimeout(150);
  const unselected = await look('raid-target-unselected');
  const mark = unselected.marks.find((m) => m.targets.includes(target));
  assert(mark && mark.wings > 1, `${target} carries one mark counting its raids`);
  assert.strictEqual(unselected.lines.raids, 0, 'no raid arcs before anything is selected');
  await mouse.click(await game((n) => window.game.groundPoint(n), target));
  const selected = await look('raid-target-selected');
  assert(/./.test(await game(() => window.game.panelText())), 'the target\'s panel is open');
  assert(selected.lines.raids > 0 && selected.lines.raids < mark.wings, `selecting the target draws its arcs, bases in one direction sharing one (${selected.lines.raids} arcs for ${mark.wings} raids)`);
  assert(selected.marks.find((m) => m.targets.includes(target)).lit, 'the selected target\'s mark is lit');

  await page.reload();
  await page.waitForFunction(() => window.game && window.game.sim);
  await page.locator('#help-go').click();
  await game(() => window.game.zoomToPoint(119.5, 25.1, 136));
  await page.waitForTimeout(150);
  for (const port of ['Quanzhou', 'Shanghai', 'Guangzhou']) {
    const p = await game((n) => window.game.screenPoint(n), port);
    const b = (await game(() => window.game.badges())).filter((x) => x.owner === 'CHN' && x.arm === 'fleet')
      .sort((a, c) => Math.hypot(a.x - p[0], a.y - p[1]) - Math.hypot(c.x - p[0], c.y - p[1]))[0];
    await mouse.drag([b.x, b.y], await game(() => window.game.screenPoint('Kaohsiung')));
    if (await page.locator('#ring').isVisible()) await page.locator('#ring button.danger').click();
  }
  await game(() => window.game.advance(12));
  await game(() => window.game.zoomToPoint(120.1, 22.8, 300));
  await settle();
  const blockade = await look('blockade-close');
  await game(() => window.game.zoomToPoint(120.6, 23.6, 100));
  await look('blockade-island');

  await page.locator('select#who').selectOption({ label: 'Play North Korea' });
  await page.waitForTimeout(300);
  await game(() => { window.game.order('take', 'Kaesong', 'Seoul', 'army'); window.game.order('take', 'Haeju', 'Suwon', 'army'); window.game.order('take', 'Changdo', 'Wonju', 'army'); window.game.advance(14); });
  await game(() => window.game.zoomTo('Kaesong', 136));
  await settle();
  const korea = await look('korean-front');
  const sum = (x) => x.lines.raids + x.lines.lanes + x.lines.orders;
  log('lines drawn: strait', sum(strait), 'selected target', sum(selected), 'blockade', sum(blockade), 'korea', sum(korea));
};
