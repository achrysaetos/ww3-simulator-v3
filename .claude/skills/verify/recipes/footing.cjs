// play=CHN. Drag the Eastern Theatre's army onto Quanzhou: Taiwan sees it gather across the strait and warns,
// the United States warns too, and Taiwan's panel says where it stands toward you and why, in its own numbers,
// and the word "ready" stands under Taipei.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const openTaipei = async () => {
    await page.click('#bar button[data-speed="0"]');
    await game(() => window.game.zoomTo('Taipei', 120));
    await page.waitForTimeout(100);
    await mouse.click(await game(() => window.game.groundPoint('Taipei')));
    await page.waitForTimeout(150);
    return game(() => window.game.panelText());
  };
  let panel = await openTaipei();
  log('day 0:', panel.replace(/\n+/g, ' | '));
  assert(/Taiwan is calm toward every nation\./.test(panel), 'Taiwan is calm at the start');

  await game(() => window.game.zoomToPoint(119, 28, 40));
  await page.waitForTimeout(200);
  const army = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && b.command === 'Eastern Theatre');
  log('dragging', army.command, army.total);
  await mouse.drag([army.x, army.y], await game(() => window.game.screenPoint('Quanzhou')));
  await page.waitForTimeout(150);
  log('said:', await game(() => window.game.heard()));

  const told = [];
  let warned = '';
  for (let d = 0; d < 40 && !warned; d++) {
    await game(() => window.game.advance(1));
    const now = await game(() => window.game.heard());
    told.push(...now);
    warned = now.find((x) => /^Taiwan warns you: /.test(x)) ?? '';
  }
  log('day', await game(() => window.game.day()), 'warning:', warned);
  assert(/^Taiwan warns you: it has seen [\d.,]+[kM]? troops.* gather at \S+, across from its \S+, up from the [\d.,]+[kM]? it usually sees there\.$/.test(warned), 'Taiwan warns, naming the gathering and the count it rose from');
  panel = await openTaipei();
  log('panel:', panel.replace(/\n+/g, ' | '));
  assert(/Taiwan has been ready toward you since \d+ \w+ 2025: it has seen .+ gather at /.test(panel), 'Taiwan\'s panel gives its footing and why');
  await page.waitForTimeout(150);
  const words = await game(() => window.game.footings());
  log('footing words:', JSON.stringify(words));
  assert(words.some((f) => f.owner === 'TWN' && f.word === 'ready'), 'Taiwan\'s capital carries its footing word toward you');
  await shot('taiwan-ready');
  for (let d = 0; d < 10; d++) { await game(() => window.game.advance(1)); told.push(...await game(() => window.game.heard())); }
  await page.click('#panel button.close');
  await game(() => window.game.zoomTo('Jinhu', 160));
  await page.waitForTimeout(200);
  const foreign = (await game(() => window.game.badges())).filter((b) => b.owner !== 'CHN' && b.moving === -1);
  const looks = await game((names) => names.map((n) => window.game.look(n)), [...new Set(foreign.flatMap((b) => b.regions))]);
  log('foreign tokens on screen:', JSON.stringify(foreign.map((b) => [b.owner, b.arm, b.regions.join('+'), b.posture])));
  assert(foreign.some((b) => ['counter', 'patrol', 'support'].includes(b.posture) && b.mark), 'a watched Taiwanese token shows its active posture');
  assert(foreign.every((b) => b.posture === null || ['counter', 'patrol', 'support'].includes(b.posture)), 'a foreign token shows only an active posture, never a default one');
  log('looks', JSON.stringify(looks));
  await shot('taiwan-postures');
  const news = [...new Set(told)].filter((x) => /warns|watching|stands down/.test(x));
  log('words:', news);
  assert(!news.concat(panel).some((x) => /\b(should|consider|recommend|must)\b/i.test(x)), 'nothing suggests what to do');
};
