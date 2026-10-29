// play=USA. China strikes Taiwan and the United States enters a limited war beside it. The carrier east of
// Taiwan shows its air wing as a token of its own; dragged onto the Philippine Sea off Hualien City it
// says Cover in aircraft; two days on an orbit in the US ink circles the zone, the sky there washes in
// the US ink, the headline says the air is held by the US and Taiwan, one side, and the fleet has not moved.
const assert = require('assert');
const ZONE = 'Philippine Sea off Hualien City';

module.exports = async ({ page, game, shot, log }) => {
  const at = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, O = g.owners.length;
    const o = (iso) => g.owners.findIndex((x) => x.iso === iso), usa = o('USA'), chn = o('CHN'), twn = o('TWN');
    const shanghai = g.regions.find((r) => s.holder[r.id] === chn && r.name === 'Shanghai').id;
    sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, shanghai, 'air'), to: window.game.regionId('Taipei') } });
    const entered = sim.order({ owner: usa, origin: 'will', act: { verb: 'enter', against: chn, level: 1, beside: twn, reasons: [] } }).ok;
    const cv = s.forms.alive.findIndex((a, i) => a && s.forms.owner[i] === usa && s.forms.arm[i] === 1 && s.forms.kitFull[i * 11 + 4] > 0 && g.regions[s.forms.region[i]].kind === 'sea');
    return { entered, war: s.stance[usa * O + chn] === 1, region: g.regions[s.forms.region[cv]].name, slot: cv };
  });
  assert(at.entered && at.war, 'the United States is at war with China');
  log('carrier at', at.region);
  await game(() => window.game.advance(1));
  await game((n) => window.game.zoomTo(n, 40), at.region);
  await page.waitForTimeout(200);
  const badges = await game(() => window.game.badges());
  const wing = badges.find((b) => b.owner === 'USA' && b.arm === 'air' && b.regions.includes(at.region));
  const fleet = badges.find((b) => b.owner === 'USA' && b.arm === 'fleet' && b.regions.includes(at.region));
  log('wing', JSON.stringify(wing && { name: wing.name, total: wing.total }), 'fleet', JSON.stringify(fleet && { name: fleet.name, total: fleet.total }));
  assert(wing && wing.total >= 40 && wing.total <= 100, 'the carrier\'s air wing has a token of its own, counted in aircraft');
  assert.strictEqual(wing.name, 'CVW-2 from the Carl Vinson', 'the wing\'s token is named for the air wing, not the group again');
  assert(fleet, 'the carrier\'s fleet keeps its token');
  await shot('carrier-wing');
  const zone = await game((n) => window.game.screenPoint(n), ZONE);
  await page.mouse.move(wing.x, wing.y);
  await page.mouse.down();
  await page.mouse.move((wing.x + zone[0]) / 2, (wing.y + zone[1]) / 2, { steps: 6 });
  await page.mouse.move(zone[0], zone[1], { steps: 6 });
  await page.waitForTimeout(60);
  const tag = await game(() => window.game.tag());
  await page.mouse.up();
  log('tag', tag);
  assert(new RegExp(`^Cover ${ZONE} · all \\d+ aircraft$`).test(tag), 'the drag onto the sea says Cover, in aircraft');
  const heard = (await game(() => window.game.heard())).pop();
  log('told:', heard);
  assert(heard.startsWith(`Air wings covering ${ZONE} every day`), 'what is told says covering');
  await game(() => window.game.advance(2));
  await game((n) => window.game.zoomTo(n, 70), ZONE);
  await page.waitForTimeout(400);
  const covers = await game(() => window.game.covers());
  log('covers', JSON.stringify(covers));
  assert(covers.some((c) => c.region === ZONE && c.owner === 'USA' && c.planes > 0), 'an orbit in the US ink circles the zone');
  const sky = await game(() => window.game.sky());
  log('sky', JSON.stringify(sky));
  assert(sky.some((h) => h.region === ZONE && h.owner === 'USA' && h.ours), 'the zone washes in the US ink');
  const still = await game((cv) => window.game.sim.world.geo.regions[window.game.sim.world.state.forms.region[cv]].name, at.slot);
  assert.strictEqual(still, at.region, 'the fleet stays where it was: its wing flies from it');
  const lines = (await game(() => window.game.chronicle())).filter((l) => l.text.includes(ZONE)).map((l) => l.text);
  log('chronicle', JSON.stringify(lines));
  assert(lines.includes(`You and Taiwan now hold the air over the ${ZONE}.`), 'the headline tells the joint sky won, naming the partner');
  await shot('carrier-cover');
  await game((n) => window.game.zoomTo(n, 140), ZONE);
  await page.waitForTimeout(400);
  await shot('carrier-sky');
};
