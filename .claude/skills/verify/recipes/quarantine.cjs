// play=CHN. Drag China's Eastern Theatre fleets, the East Sea coast guard among them, onto Taiwan's coast and choose the quarantine on the ring:
// no war, a dashed cordon in China's ink through the zones its cutters stand in, a weekly chronicle line
// with the share of tankers turned back and Taiwan's LNG days falling, and Taiwan's cities going dark.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await page.click('#bar button[data-speed="0"]');
  await game(() => window.game.zoomTo('Quanzhou', 28));
  await page.waitForTimeout(200);
  const badges = await game(() => window.game.badges());
  const guard = badges.find((b) => b.owner === 'CHN' && b.arm === 'fleet' && b.moving < 0 && b.command === 'Eastern Theatre');
  log('fleet badge:', guard && `${guard.name} at ${guard.regions.join(', ')}`);
  assert(guard, 'the Eastern Theatre has a fleet token to drag');
  await mouse.drag([guard.x, guard.y], await game(() => window.game.screenPoint('Kaohsiung')));
  assert(await page.locator('#ring').isVisible(), 'a fleet dropped on a coast at peace asks first');
  const ring = (await page.locator('#ring').innerText()).split('\n').filter(Boolean);
  log('ring:', ring.join(' | '));
  assert(ring.includes('Quarantine Taiwan\'s energy (not war)'), 'the ring offers the quarantine, saying it is not war');
  assert(ring.includes('Blockade Taiwan\'s coast (war with Taiwan)'), 'the ring offers the blockade, saying it is war');
  await shot('ring');
  await page.locator('#ring button', { hasText: 'Quarantine' }).click();
  const told = (await game(() => window.game.heard())).pop();
  log('told:', told);
  assert(/^Fleet sailing to quarantine Taiwan: quarantining from \d+ sea zones, not war\.$/.test(told), 'the drop says what it did');

  const lines = [];
  for (let d = 0; d < 21; d++) {
    await game(() => window.game.advance(1));
    lines.push(...(await game(() => window.game.chronicle())).filter((l) => !lines.some((x) => x.day === l.day && x.text === l.text)));
  }
  const atWar = await game(() => { const s = window.game.sim.world.state, g = window.game.sim.world.geo, O = g.owners.length, c = g.owners.findIndex((o) => o.iso === 'CHN'), t = g.owners.findIndex((o) => o.iso === 'TWN'); return s.stance[c * O + t] === 2; });
  assert(!atWar, 'the quarantine starts no war');
  log('chronicle:', lines.map((l) => `${l.day}${l.big ? '*' : ''} ${l.text}`).join(' || '));
  assert(lines.some((l) => /^China quarantines Taiwan's energy shipping: .+ It is not war\.$/.test(l.text)), 'the chronicle says the quarantine began');
  const weeks = lines.filter((l) => /^Quarantine of Taiwan, week \d/.test(l.text));
  assert(weeks.length >= 2, 'a weekly line follows the quarantine');
  const lng = weeks.map((l) => /Its LNG lasts (under a day|\d+ days)/.exec(l.text)).map((m) => (m[1] === 'under a day' ? 0 : Number(m[1].split(' ')[0])));
  log('LNG days by week:', lng);
  assert(lng[lng.length - 1] < lng[0], 'Taiwan\'s LNG days fall week by week');
  assert(/turned back (\d+)% of the tankers/.test(weeks[weeks.length - 1].text) && Number(/turned back (\d+)%/.exec(weeks[weeks.length - 1].text)[1]) > 50, 'most tankers are turned back');

  await game(() => window.game.zoomTo('Taichung', 45));
  await page.waitForTimeout(300);
  const cordons = await game(() => window.game.cordons());
  log('cordons:', JSON.stringify(cordons));
  assert.strictEqual(cordons.length, 1, 'one cordon');
  assert.strictEqual(cordons[0].owner, 'CHN');
  assert.strictEqual(cordons[0].toward, 'TWN');
  assert(cordons[0].zones.length >= 4, 'the cordon runs through the zones the cutters stand in');
  assert(/^China's quarantine · \d+% of tankers turned back$/.test(cordons[0].words), 'the cordon says what it turns back');
  await shot('cordon');

  let dark = [];
  for (let d = 0; d < 30 && !dark.length; d++) {
    await game(() => window.game.advance(1));
    await page.waitForTimeout(30);
    dark = (await game(() => window.game.marks())).filter((m) => m.kind === 'blackout');
  }
  const day = await game(() => window.game.day());
  log('dark on day', day, dark.map((m) => m.region).join(', '));
  assert(dark.length > 0, 'Taiwan\'s cities go dark within weeks');
  await shot('dark');
};
