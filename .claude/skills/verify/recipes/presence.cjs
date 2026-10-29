// play=TWN. China starts at pressure toward Taiwan. A Chinese coast guard patrol sailed off Magong is
// met by Taiwan's wings: a weekly chronicle line counts the patrol and its cost, a pencil bracket in
// China's ink rings the zone with the same count, and the wings that meet it say so. (An AI Taiwan
// also turns watchful: tests/presence.test.ts; the player's footing is the player's.)
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await page.click('#bar button[data-speed="0"]');
  const openCard = async (place) => {
    await game((p) => window.game.zoomTo(p, 60), place);
    await page.waitForTimeout(150);
    await mouse.click(await game((p) => window.game.groundPoint(p), place));
    await page.waitForTimeout(150);
    return game(() => window.game.panelText());
  };
  let panel = await openCard('Beijing');
  log('China day 0:', panel.replace(/\n+/g, ' | '));
  assert(/China presses you: none of its forces in your waters last week\./.test(panel), 'China\'s card names its pressure on Taiwan from the first day');
  await page.click('#panel button.close');

  const sent = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state;
    const chn = g.owners.findIndex((o) => o.iso === 'CHN');
    const bureau = g.formations.findIndex((d) => d.name === 'China Coast Guard East Sea Bureau');
    const slot = s.forms.alive.findIndex((a, i) => a && s.forms.nameOf[i] === bureau);
    return sim.order({ owner: chn, origin: 'will', act: { verb: 'move', forms: [{ slot, gen: s.forms.gen[slot], people: 2000 }], to: window.game.regionId('Taiwan Strait off Magong') } });
  });
  log('patrol sent:', JSON.stringify(sent));
  assert(sent.ok, 'China\'s coast guard detachment sails for Magong');

  const told = [];
  for (let d = 0; d < 15; d++) {
    await game(() => window.game.advance(1));
    told.push(...await game(() => window.game.heard()));
  }
  const heard = [...new Set(told)];
  log('heard:', heard);
  const weekly = heard.filter((x) => /^China's forces in your waters this week: /.test(x));
  assert(weekly.length === 2, 'a weekly line counts China\'s forces in Taiwan\'s waters');
  const last = weekly[weekly.length - 1];
  const m = /this week: (\d+) ships? and no aircraft a day\. You met all of them, at a cost of US\$([\d.]+m)\.$/.exec(last);
  assert(m, `the weekly line gives ships a day, what was met and the cost: ${last}`);
  const chron = await game(() => window.game.chronicle());
  const line = chron.find((l) => l.text === last);
  assert(line && !line.big && line.at === 'Taiwan Strait off Magong', 'the weekly line is not a headline and is placed off Magong');

  await game(() => window.game.zoomTo('Magong', 110));
  await page.waitForTimeout(250);
  const brackets = await game(() => window.game.brackets());
  log('brackets:', JSON.stringify(brackets));
  assert.strictEqual(brackets.length, 1, 'one bracket');
  assert.strictEqual(brackets[0].owner, 'CHN');
  assert.deepStrictEqual(brackets[0].zones, ['Taiwan Strait off Magong'], 'the bracket rings the zone China pressed');
  assert.strictEqual(brackets[0].lines[0], `China · ${m[1]} ships, 0 aircraft a day`, 'the bracket counts what the chronicle line counts');
  assert.strictEqual(brackets[0].lines[1], 'last week · you met all');
  await shot('presence-bracket');

  const wings = (await game(() => window.game.badges())).filter((b) => b.owner === 'TWN' && b.arm === 'air' && b.forms > 0);
  log('Taiwanese wings on screen:', wings.map((b) => `${b.name} (${b.forms})`).join(', '));
  assert(wings.length > 0, 'a Taiwanese wing is on screen');
  await mouse.click([wings[0].x, wings[0].y]);
  await page.waitForTimeout(150);
  const card = await game(() => window.game.panelText());
  log('wing card:', card.replace(/\n+/g, ' | '));
  assert(/\d+%\s+ready, meeting China's patrols/.test(card), 'the wing\'s card says it is meeting China\'s patrols, with its readiness');
  await shot('presence-wing');

  panel = await openCard('Beijing');
  log('China day 15:', panel.replace(/\n+/g, ' | '));
  assert(new RegExp(`China presses you: ${m[1]} ships and 0 aircraft a day in your waters last week, as you reported\\.`).test(panel), 'China\'s card gives last week\'s count');
  assert(!heard.concat(panel, card).some((x) => /\b(should|consider|recommend|must)\b/i.test(x)), 'nothing suggests what to do');
};
