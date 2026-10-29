// play=TWN. China starts at pressure toward Taiwan, and its will keeps a coast guard patrol in Taiwan's
// waters with no order from anyone, sailed to a fresh zone each week, and about 8 aircraft a day over it
// (Taiwan's 2024 count). Taiwan's wings meet them: a weekly
// chronicle line counts the patrol and its cost, a pencil bracket in China's ink rings the zones it
// stood in with the same count, and the wings that meet it say so. (An AI Taiwan also turns watchful:
// tests/presence.test.ts and tests/ladder.test.ts; the player's footing is the player's.)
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
  const m = /this week: (\d+) ships? and (\d+) aircraft a day\. You met (all|\d+%) of them, at a cost of US\$([\d.]+[km]?)\.$/.exec(last);
  assert(m, `the weekly line gives ships and aircraft a day, what was met and the cost: ${last}`);
  assert(Number(m[2]) >= 4 && Number(m[2]) <= 16, `China's aircraft a day near Taiwan's 2024 count of 8.4: ${m[2]}`);
  const chron = await game(() => window.game.chronicle());
  const line = chron.find((l) => l.text === last);
  log('weekly line placed at:', line && line.at);
  assert(line && !line.big, 'the weekly line is not a headline');

  await game(() => window.game.zoomTo('Taipei', 40));
  await page.waitForTimeout(250);
  const brackets = await game(() => window.game.brackets());
  log('brackets:', JSON.stringify(brackets));
  assert.strictEqual(brackets.length, 1, 'one bracket');
  assert.strictEqual(brackets[0].owner, 'CHN');
  assert(brackets[0].regions.length > 0 && brackets[0].regions.includes(line.at), 'the bracket rings the zones China patrolled, the weekly line\'s among them');
  assert.strictEqual(brackets[0].lines[0], `China · ${m[1]} ships, ${m[2]} aircraft a day`, 'the bracket counts what the chronicle line counts');
  assert.strictEqual(brackets[0].lines[1], `last week · you met ${m[3]}`);
  await shot('presence-bracket');

  const wings = (await game(() => window.game.badges())).filter((b) => b.owner === 'TWN' && b.arm === 'air' && b.forms > 0);
  log('Taiwanese wings on screen:', wings.map((b) => `${b.name} (${b.forms})`).join(', '));
  assert(wings.length > 0, 'a Taiwanese wing is on screen');
  await mouse.click([wings[0].x, wings[0].y]);
  await page.waitForTimeout(150);
  const card = await game(() => window.game.panelText());
  log('wing card:', card.replace(/\n+/g, ' | '));
  const ready = /(\d+)%\s+ready, meeting China's patrols/.exec(card);
  assert(ready, 'the wing\'s card says it is meeting China\'s patrols, with its readiness');
  assert(Number(ready[1]) > 50 && Number(ready[1]) <= 100, `the readiness is a share of the wing at full: ${ready[1]}%`);
  await shot('presence-wing');

  panel = await openCard('Beijing');
  log('China day 15:', panel.replace(/\n+/g, ' | '));
  assert(new RegExp(`China presses you: ${m[1]} ships and ${m[2]} aircraft a day in your waters last week, as you reported\\.`).test(panel), 'China\'s card gives last week\'s count');
  assert(!heard.concat(panel, card).some((x) => /\b(should|consider|recommend|must)\b/i.test(x)), 'nothing suggests what to do');
};
