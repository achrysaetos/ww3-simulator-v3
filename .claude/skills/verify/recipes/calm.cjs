// The calm screen. At the strait view at the start and in the war-view war, at most the label budget
// of formation names show, foreign sightings unnamed until hovered or close in, and no lane route is
// drawn until a port is selected (denied-lane stubs may still draw). Then, playing Taiwan, China's
// fleets blockade the island until its districts run short of energy, and Taiwan's land on screen
// still carries only its holder's tint: sampled pixels match the tint under the grey relief.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const strait = async () => {
    await game(() => window.game.zoomToPoint(120.5, 24.2, 136));
    await page.mouse.move(5, 895);
    await page.waitForTimeout(250);
  };
  const look = async (label) => {
    const seen = await game(() => ({ day: window.game.day(), labels: window.game.labels(), lines: window.game.lines(), tokens: window.game.badges().length }));
    log(label, 'day', seen.day, 'tokens', seen.tokens, 'names', seen.labels.names.length, JSON.stringify(seen.labels.names.map((n) => `${n.owner} ${n.name}`)), 'lines', JSON.stringify(seen.lines));
    await shot(label);
    return seen;
  };

  await strait();
  const start = await look('start-strait');
  assert(start.labels.names.length <= start.labels.budget, `at most ${start.labels.budget} formation names at the start (${start.labels.names.length})`);
  assert(start.labels.names.length > 0, 'the player\'s own formations are named at the start');
  assert(start.labels.names.every((n) => n.owner === 'CHN'), 'foreign sightings carry no name at the strait view');
  assert.strictEqual(start.lines.routes, 0, 'no lane route is drawn with no port selected');

  const foreign = (await game(() => window.game.badges())).find((b) => b.owner === 'TWN' && b.x > 40 && b.y > 40 && b.x < 1000 && b.y < 860);
  assert(foreign, 'a Taiwanese token is on screen');
  await page.mouse.move(foreign.x, foreign.y);
  await page.waitForTimeout(200);
  const hovered = await game(() => window.game.labels().names);
  log('hovering', foreign.regions.join(', '), '->', JSON.stringify(hovered[0]));
  assert(hovered[0] && hovered[0].owner === 'TWN', 'a hovered foreign token shows its name and estimate');
  await shot('hover-foreign');
  await page.mouse.move(5, 895);

  const port = (await game(() => window.game.places())).find((p) => p.kind === 'port' && p.x > 40 && p.y > 40 && p.x < 1000 && p.y < 860);
  assert(port, 'a port is on screen');
  await mouse.click([port.x, port.y]);
  await page.waitForTimeout(250);
  const lit = await game(() => window.game.lines());
  log('selected', port.name, 'lines', JSON.stringify(lit));
  assert(lit.routes > 0, `selecting ${port.name} draws its lane routes`);
  await shot('port-selected');
  await page.keyboard.press('Escape');

  await game(() => { window.game.order('take', 'Quanzhou', 'Taipei'); window.game.order('take', 'Zhangzhou', 'Kaohsiung'); window.game.advance(40); });
  await strait();
  const war = await look('war-strait');
  assert(war.labels.names.length <= war.labels.budget, `at most ${war.labels.budget} formation names in the war (${war.labels.names.length})`);
  assert.strictEqual(war.lines.routes, 0, 'no lane route is drawn in the war with no port selected');

  await page.goto(page.url().replace(/play=[A-Z-0-9]+/, 'play=TWN'));
  await page.waitForFunction(() => window.game && window.game.sim);
  await page.locator('#help-go').click();
  const crisis = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, chn = g.owners.findIndex((o) => o.iso === 'CHN');
    const coast = window.game.regionId('Kaohsiung');
    for (const r of g.regions) {
      if (r.kind !== 'land' || s.holder[r.id] !== chn || window.game.truth(r.name, 'CHN', 1) <= 0) continue;
      sim.order({ owner: chn, origin: 'will', act: { verb: 'blockade', forms: sim.pick(chn, r.id, 'fleet'), coast } });
    }
    window.game.advance(60);
    const rep = sim.report(), twn = sim.player;
    const short = g.regions.filter((r) => r.kind === 'land' && s.holder[r.id] === twn && r.lon >= 120.1 && r.lat <= 25.4 && rep.energyMet[r.id] < 0.85).map((r) => r.name);
    return { day: s.day, short };
  });
  log('crisis day', crisis.day, 'Taiwan districts short of energy', JSON.stringify(crisis.short));
  assert(crisis.short.length > 0, 'the blockade leaves Taiwan\'s districts short of energy');
  await game(() => window.game.zoomToPoint(120.9, 23.7, 136));
  await page.mouse.move(5, 895);
  await page.waitForTimeout(300);
  await shot('crisis-taiwan');
  const samples = await game((names) => {
    const c = document.getElementById('map'), ctx = c.getContext('2d'), dpr = devicePixelRatio, out = [];
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    // A formation's name runs right of its token along its row: what lies under it is ink, not land.
    const named = window.game.labels().names, underName = (x, y) => named.some((n) => Math.abs(y - n.y) <= 10 && x >= n.x && x <= n.x + 40 + 7 * n.name.length);
    for (const name of names) {
      const [x, y] = window.game.groundPoint(name);
      if (x < 20 || y < 20 || x > innerWidth - 380 || y > innerHeight - 20 || underName(x, y)) continue;
      const d = ctx.getImageData(Math.round((x - 3) * dpr), Math.round((y - 3) * dpr), 7, 7).data, ch = [[], [], []];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) ch[k].push(d[i + k]);
      const px = ch.map((v) => v.sort((a, b) => a - b)[v.length >> 1]), tint = hex(window.game.holderTint(name));
      const f = (px[0] + px[1] + px[2]) / (tint[0] + tint[1] + tint[2]);
      out.push({ name, px, tint, off: Math.max(...px.map((v, k) => Math.abs(v - f * tint[k]))) });
    }
    return out;
  }, crisis.short);
  for (const x of samples) log('sample', x.name, 'pixel', x.px.join(','), 'holder tint', x.tint.join(','), 'off by', x.off.toFixed(1));
  assert(samples.length >= 3, `at least three short districts sampled on screen (${samples.length})`);
  const worst = Math.max(...samples.map((x) => x.off));
  assert(worst <= 6, `Taiwan's land in the crisis carries only its holder's tint under the relief (worst channel off by ${worst.toFixed(1)})`);
};
