// play=CHN. At war with Taiwan, drag a wing onto the Taiwan Strait: the tag says Cover, the wing circles the
// strait in an orbit the next day, its token reads "covering the Taiwan Strait off Magong", and the zone's card reads its sky and the mission; Stand down ends it and the
// orbit goes. A wing dragged onto one of China's air bases rebases there.
const assert = require('assert');
const ZONE = 'Taiwan Strait off Magong';

async function dragTo(page, game, from, to) {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 6 });
  await page.mouse.move(to[0], to[1], { steps: 6 });
  await page.waitForTimeout(60);
  const tag = await game(() => window.game.tag());
  await page.mouse.up();
  return tag;
}

module.exports = async ({ page, game, shot, log }) => {
  const war = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, chn = sim.player, twn = g.owners.findIndex((o) => o.iso === 'TWN');
    const far = g.regions.find((r) => s.holder[r.id] === chn && r.name === 'Shanghai');
    return sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, far.id, 'air'), to: window.game.regionId('Taipei') } }).ok && s.stance[chn * g.owners.length + twn] === 1;
  });
  assert(war, 'a strike on Taipei puts China at war with Taiwan');
  await game(() => window.game.advance(1));
  await game(() => window.game.zoomTo('Quanzhou', 60));
  await page.waitForTimeout(150);
  const zone = await game((n) => window.game.screenPoint(n), ZONE);
  const wing = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'air' && b.moving < 0)
    .sort((a, b) => Math.hypot(a.x - zone[0], a.y - zone[1]) - Math.hypot(b.x - zone[0], b.y - zone[1]))[0];
  assert(wing, 'China has a wing in view');
  const tag = await dragTo(page, game, [wing.x, wing.y], zone);
  log(`${wing.name} onto ${ZONE}: tag "${tag}"`);
  assert(new RegExp(`^Cover ${ZONE} · all [\\d.,k]+ aircraft$`).test(tag), 'the drag onto the sea says Cover, in aircraft');
  const heard = (await game(() => window.game.heard())).pop();
  log('told:', heard);
  assert(/^Air wings covering Taiwan Strait off Magong every day/.test(heard), 'what is told says covering');
  await game(() => window.game.advance(1));
  await game((n) => window.game.zoomTo(n, 120), ZONE);
  await page.waitForTimeout(400);
  const covers = await game(() => window.game.covers());
  log('covers', JSON.stringify(covers));
  const orbit = covers.find((c) => c.region === ZONE && c.owner === 'CHN');
  assert(orbit && orbit.planes > 0, 'an orbit circles the strait in China\'s ink');
  assert(!(await game(() => window.game.raids())).some((m) => m.targets.includes(ZONE)), 'a cover carries no strike mark');
  await shot('orbit');
  const flying = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'air' && b.mission);
  log('wing token says:', flying && flying.mission);
  assert(flying && flying.mission === `covering the ${ZONE}`, 'the wing\'s token says what it is flying');
  await page.mouse.move(flying.x, flying.y);
  await page.waitForTimeout(200);
  await shot('wing-mission');
  await page.mouse.click(orbit.x, orbit.y);
  await page.waitForTimeout(200);
  const card = await game(() => window.game.panelText());
  log('card:', card.replace(/\n/g, ' | '));
  assert(card.includes(ZONE), 'clicking the orbit opens the zone\'s card');
  assert(/Sky, as seen\s*(Yours|Contested|.*'s),/.test(card), 'the card reads who holds the sky');
  assert(/Covering from .* aircraft/.test(card), 'the card lists the mission');
  await shot('card');
  await page.locator('#panel button[data-standdown]').first().click();
  await page.waitForTimeout(150);
  const live = await game((n) => window.game.sim.intents.filter((i) => i.owner === window.game.sim.player && i.verb === 'fly' && i.status === 'flying' && i.path[1] === window.game.regionId(n)).length, ZONE);
  assert.strictEqual(live, 0, 'Stand down ends the mission');
  await page.waitForTimeout(300);
  assert(!(await game(() => window.game.covers())).some((c) => c.region === ZONE), 'the orbit goes with it');
  await game(() => window.game.zoomTo('Quanzhou', 130));
  await page.waitForTimeout(150);
  const badges = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'air' && b.moving < 0);
  const bases = (await game(() => window.game.places())).filter((p) => p.kind === 'airbase' && p.x > 40 && p.y > 40 && p.x < 1000 && p.y < 860);
  const pair = bases.map((p) => ({ p, w: badges.find((b) => !b.regions.includes(p.region) && Math.hypot(b.x - p.x, b.y - p.y) > 60) })).find((x) => x.w);
  assert(pair, 'a Chinese air base and a wing elsewhere are in view');
  const own = await game((r) => window.game.sim.world.state.holder[window.game.regionId(r)] === window.game.sim.player, pair.p.region);
  assert(own, 'the base is on China\'s ground');
  const rebase = await dragTo(page, game, [pair.w.x, pair.w.y], [pair.p.x, pair.p.y]);
  log(`${pair.w.name} onto ${pair.p.name}: tag "${rebase}"`);
  assert(rebase.startsWith(`Rebase to ${pair.p.name}`), 'a drag onto an air base says Rebase');
  const moving = await game((r) => window.game.sim.intents.some((i) => i.owner === window.game.sim.player && i.verb === 'move' && i.status === 'moving' && i.path[i.path.length - 1] === window.game.regionId(r)), pair.p.region);
  assert(moving, 'the wing moves to the base');
};
