// play=KOR. South Korea goes to war by dragging a formation at Suwon onto Kaesong, then drags its
// armies along the border onto Changdo: the tag says they leave a screen in Wonju. Once the advance
// has left it, one small token stands on Wonju under its own name, "Screen of ...".
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const settle = () => page.waitForTimeout(400);
  const armyAt = async (name, k, centre = name) => {
    await game((a) => window.game.zoomTo(a[0], a[1]), [centre, k]);
    await settle();
    return (await game(() => window.game.badges())).filter((b) => b.owner === 'KOR' && b.arm === 'army' && b.moving < 0 && b.regions.includes(name)).sort((a, b) => b.total - a.total)[0];
  };
  const dragTo = async (badge, to, label) => {
    const [x, y] = await game((n) => window.game.screenPoint(n), to);
    await page.mouse.move(badge.x, badge.y);
    await page.mouse.down();
    await page.mouse.move((badge.x + x) / 2, (badge.y + y) / 2, { steps: 6 });
    await page.mouse.move(x, y, { steps: 6 });
    await page.waitForTimeout(60);
    const tag = await game(() => window.game.tag());
    log(`${label} tag:`, tag);
    await shot(label);
    await page.mouse.up();
    return tag;
  };

  await dragTo(await armyAt('Suwon', 300, 'Seoul'), 'Kaesong', 'war-tag');
  await page.locator('#ring button.danger').click();
  await settle();

  const border = await armyAt('Seoul', 150);
  log('border badge covers', border.regions.join(', '));
  const tag = await dragTo(border, 'Changdo', 'take-tag');
  assert(/ · leaves a screen in Wonju \([\d.,]+k?\)/.test(tag), 'the tag says the advance leaves a screen in Wonju, next to Changdo; Suwon keeps the US troops there and needs none');

  await game(() => window.game.zoomTo('Wonju', 300));
  let screen = null;
  for (let d = 0; d < 30 && !screen; d++) {
    await game(() => window.game.advance(1));
    await settle();
    const here = (await game(() => window.game.badges())).filter((b) => b.owner === 'KOR' && b.arm === 'army' && b.moving < 0 && b.regions.length === 1 && b.regions[0] === 'Wonju');
    log(`day ${d + 1}: ${here.length} tokens on Wonju`);
    if (here.length === 1) screen = here[0];
  }
  log('Wonju token', JSON.stringify(screen));
  assert(screen && screen.regions.length === 1 && screen.total < 5000, 'one small token stands on Wonju once the advance has left it');
  await mouse.click([screen.x, screen.y]);
  await settle();
  const card = await game(() => window.game.panelText());
  log('Wonju token panel:', card.replace(/\n/g, ' | '));
  assert(/Screen of /.test(card), 'the token left on Wonju is a screen, under its formation\'s name');
  await shot('screen-token');
  await game(() => window.game.zoomTo('Wonju', 150));
  await settle();
  await shot('screen-wide');
};
