// Marks that stay (play=CHN). A month of peace draws no marks. China drags an air wing onto Taiwan's
// Taichung power plant and strikes its seven next largest; Taiwan strikes China's Houshi power
// station. Smoke stands over Houshi and its damage shows, while Xiamen stays lit: one plant is a small
// share of the mainland grid. Taiwan's cities go dark as China sees them. China lands on a Kinmen
// reinforced to about 29k (planted through the hook) and is beaten: a stamp with the outcome, date and
// losses stands at Jinhu, and 60 days on it is still drawn, shrunk to a scar. Taiwan's wings turn from
// Houshi to Quanzhou, China repairs the plant, and once it is whole its smoke and scar are gone.
const assert = require('assert');
const PLANT = 'Houshi power station';
const TARGET = 'Taizhong Taichung';
module.exports = async ({ page, game, shot, log }) => {
  const marks = () => game(() => window.game.marks());
  const view = async (lon, lat, k) => {
    await game(([a, b, c]) => window.game.zoomToPoint(a, b, c), [lon, lat, k]);
    await page.mouse.move(5, 895);
    await page.waitForTimeout(300);
  };
  const told = (ms) => JSON.stringify(ms.map((m) => `${m.kind}@${m.region}${m.site ? `/${m.site}` : ''}`));

  await view(120.5, 24.2, 136);
  const peace = await marks();
  log('peace, day 0:', told(peace));
  assert.deepStrictEqual(peace.filter((m) => m.kind !== 'scaffold'), [], 'the first day of peace draws no marks');
  await game(() => window.game.advance(30));
  const month = await marks();
  log('peace, day 30:', told(month));
  assert.deepStrictEqual(month.filter((m) => ['stamp', 'scar', 'plume', 'blackout', 'resisters'].includes(m.kind)), [], 'a month of peace leaves no stamp, scar, smoke, blackout or resisters');
  await shot('peace');

  await view(119.7, 24.4, 200);
  const plant = (await game(() => window.game.places())).find((p) => p.name === TARGET);
  assert(plant && plant.siteId >= 0, `${TARGET} is drawn`);
  const wing = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'air')
    .sort((a, b) => Math.hypot(a.x - plant.x, a.y - plant.y) - Math.hypot(b.x - plant.x, b.y - plant.y))[0];
  assert(wing, 'a Chinese air wing is in view');
  await page.mouse.move(wing.x, wing.y);
  await page.mouse.down();
  await page.mouse.move((wing.x + plant.x) / 2, (wing.y + plant.y) / 2, { steps: 6 });
  await page.mouse.move(plant.x, plant.y, { steps: 6 });
  await page.mouse.up();
  const ring = await page.locator('#ring').innerText();
  assert(ring.includes(`Strike ${TARGET} (war with Taiwan)`), `the drop offers to strike the plant: ${ring}`);
  await page.locator('#ring button.danger').click();

  await game(() => window.game.plant('Jinhu', 'TWN', 0, 20000));
  const orders = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state;
    const chn = g.owners.findIndex((o) => o.iso === 'CHN'), twn = g.owners.findIndex((o) => o.iso === 'TWN');
    const region = (name) => g.regions.find((x) => x.name === name).id;
    const plants = g.sites.filter((x) => x.kind === 'power' && s.holder[x.region] === twn).sort((a, b) => b.size - a.size).slice(1, 8);
    const struck = sim.intents.filter((i) => i.status === 'striking').flatMap((i) => i.forms);
    const bases = g.regions.filter((r) => s.holder[r.id] === chn && sim.pick(chn, r.id, 'air').some((f) => !struck.includes(f.slot)));
    bases.forEach((r, i) => { const p = plants[i % plants.length]; sim.order({ owner: chn, origin: 'will', act: { verb: 'strike', forms: sim.pick(chn, r.id, 'air'), to: p.region, site: p.id } }); });
    const houshi = g.sites.find((x) => x.name === 'Houshi power station');
    const from = g.regions.filter((r) => s.holder[r.id] === twn && sim.pick(twn, r.id, 'air').length);
    const ok = from.map((r) => sim.order({ owner: twn, origin: 'will', act: { verb: 'strike', forms: sim.pick(twn, r.id, 'air'), to: houshi.region, site: houshi.id } }).ok);
    const landing = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, region('Quanzhou'), 'landing'), to: region('Jinhu') } });
    return { onHoushi: ok.filter(Boolean).length, landing: landing.ok };
  });
  log('orders', JSON.stringify(orders));
  assert(orders.onHoushi > 0 && orders.landing, 'Taiwan strikes Houshi and China lands on Kinmen');

  await game(() => window.game.advance(3));
  await view(118.2, 24.4, 300);
  const struck = await marks();
  log('after 3 days:', told(struck));
  assert(struck.some((m) => m.kind === 'plume' && m.site === PLANT), 'smoke stands over the struck plant');
  assert(struck.some((m) => m.kind === 'scar' && m.site === PLANT), 'its damage shows on its mark');
  const xiamen = (await game(() => window.game.places())).find((p) => p.kind === 'city' && p.name === 'Xiamen');
  const lit = await game((name) => { const s = window.game.sim, g = s.world.geo; return s.report().energyMet[g.regions.find((x) => x.name === name).id]; }, xiamen.region);
  log('Xiamen, in', xiamen.region, 'energy met', lit.toFixed(3));
  assert(lit > 0.9 && !struck.some((m) => m.kind === 'blackout' && m.region === xiamen.region), 'Xiamen stays lit: one plant is a small share of the mainland grid');
  await shot('houshi-smoke');

  await game(() => window.game.advance(4));
  await view(120.9, 23.7, 150);
  const dark = (await marks()).filter((m) => m.kind === 'blackout');
  log('a week into the strikes on Taiwan\'s grid:', told(dark));
  assert(dark.length >= 2, 'Taiwan\'s cities go dark as China sees them');
  await shot('taiwan-dark');

  const ended = () => game(() => { const s = window.game.sim, g = s.world.geo, r = g.regions.find((x) => x.name === 'Jinhu').id; const b = s.world.state.battles.filter((x) => x.region === r && x.ended >= 0).pop(); return b ? { ended: b.ended, outcome: b.outcome, lost: b.lost.map(Math.round) } : null; });
  for (let d = 0; d < 40 && !(await ended()); d++) await game(() => window.game.advance(1));
  const battle = await ended();
  log('Jinhu battle', JSON.stringify(battle));
  assert(battle && battle.outcome === 'held', 'the landing on Kinmen was beaten');
  await view(118.4, 24.45, 300);
  const stamp = (await marks()).find((m) => m.kind === 'stamp' && m.region === 'Jinhu');
  log('stamp:', JSON.stringify(stamp));
  assert(stamp && /^(Beaten off|Surrendered) \d+ \w+\nChina [\d,.k]+ · Taiwan [\d,.k]+ lost$/.test(stamp.text), 'a stamp with the outcome, its date and the losses stands at Jinhu');
  await shot('kinmen-stamp');

  await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, twn = g.owners.findIndex((o) => o.iso === 'TWN');
    const houshi = g.sites.find((x) => x.name === 'Houshi power station').id, quanzhou = g.regions.find((x) => x.name === 'Quanzhou').id;
    for (const it of sim.intents.filter((x) => x.owner === twn && x.status === 'striking' && x.site === houshi)) {
      sim.order({ owner: twn, origin: 'will', act: { verb: 'strike', forms: it.forms.map((slot) => ({ slot, gen: s.forms.gen[slot] })), to: quanzhou } });
    }
  });
  let day = await game(() => window.game.day());
  while (day - battle.ended < 60) { await game(() => window.game.advance(10)); day = await game(() => window.game.day()); }
  await view(118.4, 24.45, 300);
  const later = (await marks()).filter((m) => m.region === 'Jinhu' && (m.kind === 'stamp' || m.kind === 'scar'));
  log(`${day - battle.ended} days on:`, told(later));
  assert.deepStrictEqual(later.map((m) => m.kind), ['scar'], 'sixty days on the stamp is still drawn, shrunk to a scar');
  await shot('kinmen-scar');

  let condition = 0;
  for (let n = 0; n < 30; n++) {
    condition = (await game(() => window.game.places())).find((p) => p.name === PLANT)?.condition ?? 0;
    if (condition >= 0.98) break;
    await game(() => window.game.advance(10));
  }
  await view(118.2, 24.4, 300);
  const mended = (await marks()).filter((m) => m.site === PLANT);
  log('Houshi', condition.toFixed(3), 'on day', await game(() => window.game.day()), told(mended));
  assert(condition >= 0.98, 'China repaired the plant');
  assert.deepStrictEqual(mended, [], 'the repaired plant carries no smoke and no scar');
  await shot('houshi-mended');
};
