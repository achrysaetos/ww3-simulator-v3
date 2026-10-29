// play=CHN. Drag China's Eastern Theatre fleets, the East Sea coast guard among them, onto Taiwan's coast and choose the quarantine on the ring:
// no war, a dashed cordon in China's ink through the zones its cutters stand in, and a weekly chronicle line
// with the share of tankers turned back and Taiwan's LNG days falling. Then the answers: within two weeks the
// headline says the United States stands ready and sails to escort Taiwan's tankers, US fleets stand in the
// cordon, Taiwan stops selling China chips over the quarantine, and the turned-back share falls.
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
  const heard = async () => lines.push(...(await game(() => window.game.chronicle())).filter((l) => !lines.some((x) => x.day === l.day && x.text === l.text)));
  let answer = null;
  for (let d = 0; d < 14 && !answer; d++) {
    await game(() => window.game.advance(1));
    await heard();
    answer = lines.find((l) => l.big && /^The United States answers your quarantine of Taiwan/.test(l.text));
  }
  log('answer:', answer && `${answer.day} ${answer.text}`);
  assert(answer, 'within two weeks the headline says the United States answers the quarantine');
  assert.strictEqual(answer.text, 'The United States answers your quarantine of Taiwan: it stands ready, and its fleets sail to escort Taiwan\'s tankers through the cordon.');
  await page.waitForTimeout(1500);
  await shot('escort-headline');
  for (let d = await game(() => window.game.day()); d < 21; d++) {
    await game(() => window.game.advance(1));
    await heard();
  }
  const atWar = await game(() => { const s = window.game.sim.world.state, g = window.game.sim.world.geo, O = g.owners.length, c = g.owners.findIndex((o) => o.iso === 'CHN'), t = g.owners.findIndex((o) => o.iso === 'TWN'), u = g.owners.findIndex((o) => o.iso === 'USA'); return s.stance[c * O + t] === 2 || s.stance[c * O + u] === 2; });
  assert(!atWar, 'the quarantine and its escorts start no war');
  log('chronicle:', lines.map((l) => `${l.day}${l.big ? '*' : ''} ${l.text}`).join(' || '));
  assert(lines.some((l) => /^China quarantines Taiwan's energy shipping: .+ It is not war\.$/.test(l.text)), 'the chronicle says the quarantine began');
  assert(lines.some((l) => /^Taiwan stops selling you chips over your quarantine; \d+% of its people view you favourably\.$/.test(l.text)), 'Taiwan bans its chips to China, saying why');
  const weeks = lines.filter((l) => /^Quarantine of Taiwan, week \d/.test(l.text));
  assert(weeks.length >= 2, 'a weekly line follows the quarantine');
  assert(/the United States' ships escort its tankers/.test(weeks[weeks.length - 1].text), 'the weekly line names the US escorts');
  const lng = weeks.map((l) => /Its LNG lasts (under a day|\d+ days)/.exec(l.text)).map((m) => (m[1] === 'under a day' ? 0 : Number(m[1].split(' ')[0])));
  log('LNG days by week:', lng);
  assert(lng[lng.length - 1] < lng[0], 'Taiwan\'s LNG days fall week by week');
  const turned = weeks.map((l) => Number(/turned back (\d+)%/.exec(l.text)[1]));
  log('turned back by week:', turned);
  assert(turned[0] > 50, 'most tankers are turned back before the escorts come');
  assert(turned[turned.length - 1] < turned[0], 'the escorts let tankers through');

  await game(() => window.game.zoomTo('Taichung', 45));
  await page.waitForTimeout(300);
  const cordons = await game(() => window.game.cordons());
  log('cordons:', JSON.stringify(cordons));
  assert.strictEqual(cordons.length, 1, 'one cordon');
  assert.strictEqual(cordons[0].owner, 'CHN');
  assert.strictEqual(cordons[0].toward, 'TWN');
  assert(cordons[0].zones.length >= 4, 'the cordon runs through the zones the cutters stand in');
  assert(/^China's quarantine · \d+% of tankers turned back$/.test(cordons[0].words), 'the cordon says what it turns back');
  const us = (await game(() => window.game.badges())).filter((b) => b.owner === 'USA' && b.arm === 'fleet' && b.regions.some((r) => cordons[0].zones.includes(r)));
  log('US fleets in the cordon:', us.map((b) => `${b.name} at ${b.regions.join(', ')}`).join('; '));
  assert(us.length > 0, 'US fleets stand in the cordon');
  await shot('cordon-escorts');

  await game(() => window.game.zoomTo('Quanzhou', 28));
  await page.waitForTimeout(200);
  const guard2 = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'fleet' && b.moving < 0 && !b.regions.some((r) => cordons[0].zones.includes(r)));
  if (guard2) {
    await mouse.drag([guard2.x, guard2.y], await game(() => window.game.screenPoint('Kaohsiung')));
    const ring2 = (await page.locator('#ring').innerText()).split('\n').filter(Boolean);
    log('ring with escorts:', ring2.join(' | '));
    assert(ring2.some((x) => /^Blockade Taiwan's coast \(war with Taiwan; .*United States.* ships in Taiwan's waters\)$/.test(x)), 'the blockade item says whose ships stand in the waters');
    await shot('ring-escorts');
    await page.locator('#ring button', { hasText: 'Cancel' }).click();
  }
};
