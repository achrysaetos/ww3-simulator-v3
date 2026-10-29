// Frame time with the clock at top speed, at the strait view and at the whole East Asia view, then
// in a war (China takes Taipei and blockades Taiwan, through the order shortcut) at the strait and
// close over Taiwan. Logs rAF intervals and, where the page reports it, the work each frame did.
const measure = async (game, page, ms) => {
  await game(() => { window.__iv = []; let last = performance.now(); const tick = (t) => { window.__iv.push(t - last); last = t; if (window.__iv.length < 100000) window.__raf = requestAnimationFrame(tick); }; window.__raf = requestAnimationFrame(tick); window.game.frames?.(true); });
  await page.waitForTimeout(ms);
  return game(() => {
    cancelAnimationFrame(window.__raf);
    const stat = (xs) => { const s = [...xs].sort((a, b) => a - b); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { n: s.length, mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2), p50: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), max: +s[s.length - 1].toFixed(2) }; };
    const work = window.game.frames?.();
    return { raf: stat(window.__iv.slice(5)), work: work ? stat(work) : null, shown: window.game.places().length };
  });
};

module.exports = async ({ page, game, shot, log }) => {
  await page.locator('#bar button[data-speed="30"]').click();
  await page.waitForTimeout(1500);
  log('strait view at 30 days/s:', await measure(game, page, 5000));
  await shot('strait-running');
  await game(() => window.game.zoomToPoint(123, 33, 28));
  await page.waitForTimeout(1500);
  log('East Asia view at 30 days/s:', await measure(game, page, 5000));
  await shot('east-asia-running');
  log('day', await game(() => window.game.day()));
  await page.locator('#bar button[data-speed="0"]').click();
  await page.reload();
  await page.waitForFunction(() => window.game && window.game.sim);
  await page.locator('#help-go').click();
  await game(() => { window.game.order('take', 'Quanzhou', 'Taipei'); window.game.order('take', 'Zhangzhou', 'Kaohsiung'); window.game.advance(10); });
  await game(() => window.game.zoomToPoint(120.5, 24.2, 136));
  await page.locator('#bar button[data-speed="7"]').click();
  await page.waitForTimeout(1500);
  log('war, strait view at 7 days/s:', await measure(game, page, 5000));
  await shot('war-strait');
  await game(() => window.game.zoomToPoint(120.8, 24.0, 320));
  await page.waitForTimeout(1000);
  log('war, close over Taiwan at 7 days/s:', await measure(game, page, 5000));
  await shot('war-close');
  log('day', await game(() => window.game.day()));
};
