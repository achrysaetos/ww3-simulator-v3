// Run the clock, pause (which autosaves), reload, press Continue and find the same date, the same
// Shanghai panel and why-chain and the same engine numbers. Then save to a file, start a new game,
// open the file, and check a save from another build is refused, the help card saying why.
const assert = require('assert');
const path = require('path');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const waitBoot = () => page.waitForFunction(() => window.game && window.game.sim);
  const read = () => game(() => {
    const g = window.game, s = g.sim.world.state, r = g.regionId('Shanghai');
    return { day: g.day(), date: document.getElementById('date').textContent, player: g.sim.player, print: g.sim.fingerprint(), shanghai: Array.from(s.amount.slice(r * 17, r * 17 + 17)) };
  });
  const shanghaiPanel = async () => {
    await game(() => window.game.zoomTo('Shanghai', 60));
    await mouse.click(await game(() => window.game.groundPoint('Shanghai')));
    await page.locator('#panel .row', { hasText: /^Food/ }).click();
    return { panel: await game(() => window.game.panelText()), why: await page.locator('#panel .why').innerText() };
  };

  await page.locator('#bar button[data-speed="30"]').click();
  await page.waitForTimeout(2500);
  await page.locator('#bar button[data-speed="0"]').click();
  const before = await read();
  const seen = await shanghaiPanel();
  log('paused at', before.date, 'day', before.day, 'fingerprint', before.print);
  log('Shanghai panel:', seen.panel.replace(/\n/g, ' | '));
  log('Shanghai food why:', seen.why.replace(/\n/g, ' | '));
  assert(before.day >= 30, 'the clock ran past a month');
  const cost = await game(() => { const t = performance.now(); const n = JSON.stringify(window.game.sim.save()).length; return { ms: Math.round(performance.now() - t), bytes: n }; });
  log('one save costs', cost.ms, 'ms and', cost.bytes, 'bytes');
  await shot('paused');

  await page.reload();
  await waitBoot();
  const go = page.locator('#help-continue');
  assert(await go.isVisible(), 'the help card offers to continue');
  const label = await go.innerText();
  log('help card offers:', label);
  assert(label.includes(before.date), 'Continue names the saved date');
  await shot('continue-offered');
  await go.click();
  assert(!(await page.locator('#help').isVisible()), 'Continue closes the card');
  const after = await read();
  log('continued at', after.date, 'day', after.day, 'fingerprint', after.print);
  assert.deepStrictEqual(after, before, 'date, nation, Shanghai\'s numbers and the whole state come back');
  const back = await shanghaiPanel();
  assert.strictEqual(back.panel, seen.panel, 'the Shanghai panel reads the same');
  assert.strictEqual(back.why, seen.why, 'the food why-chain reads the same');
  await shot('continued');
  await page.locator('#bar button[data-speed="7"]').click();
  await page.waitForTimeout(800);
  await page.locator('#bar button[data-speed="0"]').click();
  const later = await read();
  log('ran on to', later.date);
  assert(later.day > after.day, 'the continued game runs on');

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
  await shot('saved');
  const file = path.join(require('os').tmpdir(), download.suggestedFilename());
  await download.saveAs(file);
  log('saved file', file);
  await page.reload();
  await waitBoot();
  await page.locator('#help-go').click();
  assert.strictEqual(await game(() => window.game.day()), 0, 'Start begins a new game');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#open').click()]);
  await chooser.setFiles(file);
  await page.waitForFunction((d) => window.game.day() === d, later.day);
  const opened = await read();
  assert.strictEqual(opened.print, later.print, 'opening the file restores the saved state');
  const told = await game(() => window.game.heard().join('\n'));
  log('told:', told);
  assert(told.includes(`Continued from ${later.date}`), 'a line says where the game continues from');
  await shot('opened');

  await game(() => {
    const k = 'world-2025-autosave', f = JSON.parse(localStorage.getItem(k));
    localStorage.setItem(k, JSON.stringify({ ...f, world: '0000000000000000' }));
  });
  await page.reload();
  await waitBoot();
  assert(!(await page.locator('#help-continue').isVisible()), 'a save from another build is not offered');
  const refused = await page.locator('#help-note').innerText();
  log('refusal on the help card:', refused);
  assert(/not continued.*another version/.test(refused), 'the help card says why the last game cannot be continued');
  await shot('refused');
};
