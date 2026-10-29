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
    const seen = await game(() => ({ day: window.game.day(), lines: window.game.lines(), marks: window.game.raids(), tokens: window.game.badges().length, fleets: window.game.badges().filter((b) => b.owner === 'CHN' && b.arm === 'fleet' && b.x >= 0 && b.y >= 0 && b.x <= innerWidth - 360 && b.y <= innerHeight).length }));
    log(label, JSON.stringify(seen));
    await shot(label);
    return seen;
  };

  await game(() => { window.game.order('take', 'Quanzhou', 'Taipei'); window.game.order('take', 'Zhangzhou', 'Kaohsiung'); window.game.advance(40); });
  // China is the player here, so its wings strike only by order: those in reach strike Taiwan's biggest air base.
  await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, chn = sim.player, twn = g.owners.findIndex((o) => o.iso === 'TWN');
    const base = g.sites.filter((x) => x.kind === 'airbase' && s.holder[x.region] === twn).sort((a, b) => b.size - a.size)[0];
    for (const r of g.regions) {
      if (r.kind !== 'land' || s.holder[r.id] !== chn || r.lon < 115 || r.lat < 21 || r.lat > 30 || window.game.truth(r.name, 'CHN', 2) <= 0) continue;
      sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', forms: sim.pick(chn, r.id, 'air'), to: base.region, site: base.id } });
    }
    window.game.advance(2);
  });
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
  const mine = await game(() => window.game.sim.intents.filter((it) => it.status === 'striking' && it.owner === window.game.sim.player).length);
  assert(unselected.lines.raids <= mine, `before anything is selected only the player's own raids draw arcs (${unselected.lines.raids} arcs, ${mine} raids of its own)`);
  await mouse.click(await game((n) => window.game.groundPoint(n), target));
  const selected = await look('raid-target-selected');
  assert(/./.test(await game(() => window.game.panelText())), 'the target\'s panel is open');
  assert(selected.lines.raids > 0 && selected.lines.raids < mark.wings, `selecting the target draws its arcs, bases in one direction sharing one (${selected.lines.raids} arcs for ${mark.wings} raids)`);
  assert(selected.marks.find((m) => m.targets.includes(target)).lit, 'the selected target\'s mark is lit');

  await page.reload();
  await page.waitForFunction(() => window.game && window.game.sim);
  await page.locator('#help-go').click();
  await game(() => window.game.zoomTo('Quanzhou', 28));
  await page.waitForTimeout(150);
  for (const port of ['Eastern Theatre', 'Southern Theatre']) {
    const b = (await game(() => window.game.badges())).find((x) => x.owner === 'CHN' && x.arm === 'fleet' && x.command === port && x.moving < 0);
    assert(b, `${port} has a fleet to drag`);
    await mouse.drag([b.x, b.y], await game(() => window.game.screenPoint('Kaohsiung')));
    if (await page.locator('#ring').isVisible()) await page.locator('#ring button.danger').click();
  }
  await game(() => window.game.advance(12));
  await game(() => window.game.zoomToPoint(120.1, 22.8, 300));
  await settle();
  const blockade = await look('blockade-close');
  assert(blockade.fleets <= 20, `the blockade close in stands as a few squadrons, not a part of every fleet in every zone (${blockade.fleets} Chinese fleet tokens on screen)`);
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
