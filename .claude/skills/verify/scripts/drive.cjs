#!/usr/bin/env node
// Drive the map in Chromium.
//   node drive.cjs <recipe.cjs> [query]   run a recipe: module.exports = async ({ page, game, shot, log, mouse }) => {}
//   node drive.cjs --boot-only            load the page, report boot time and errors, exit
// Evidence lands in .verify/evidence/<recipe>-<time>/ (screenshots, log.txt) and survives stop.sh.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../../..');
const PORT = process.env.PORT || '4173';
const args = process.argv.slice(2);
const bootOnly = args[0] === '--boot-only';
const recipe = bootOnly ? null : path.resolve(args[0]);
const query = args[1] || 'play=CHN';

(async () => {
  const name = bootOnly ? 'boot' : path.basename(recipe, '.cjs');
  const dir = path.join(ROOT, '.verify/evidence', `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  const log = (...xs) => { const t = xs.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); lines.push(t); console.log(t); };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const t0 = Date.now();
  await page.goto(`http://localhost:${PORT}/?${query}`);
  await page.waitForFunction(() => window.game && window.game.sim, null, { timeout: 30000 });
  log(`booted in ${Date.now() - t0} ms at ?${query}`);
  if (await page.locator('#help').isVisible()) {
    log('help card shown on boot; pressing Start');
    await page.locator('#help-go').click();
  }
  let n = 0;
  const shot = async (label) => { const f = path.join(dir, `${String(++n).padStart(2, '0')}-${label}.png`); await page.waitForTimeout(80); await page.screenshot({ path: f }); log(`screenshot ${f}`); };
  const game = (fn, ...a) => page.evaluate(fn, ...a);
  /** A real pointer drag between two named regions' screen points, through intermediate moves. */
  const mouse = {
    drag: async ([x0, y0], [x1, y1]) => {
      await page.mouse.move(x0, y0); await page.mouse.down();
      await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 6 });
      await page.mouse.move(x1, y1, { steps: 6 }); await page.mouse.up();
    },
    click: async ([x, y]) => page.mouse.click(x, y),
  };
  let failed = false;
  try {
    if (!bootOnly) await require(recipe)({ page, game, shot, log, mouse });
    else { await shot('boot'); }
  } catch (e) {
    failed = true;
    log(`FAILED: ${e.message}`);
    await shot('failure').catch(() => {});
  }
  log(errors.length ? errors.join('\n') : 'no page errors');
  fs.writeFileSync(path.join(dir, 'log.txt'), lines.join('\n') + '\n');
  console.log(`evidence: ${dir}`);
  await browser.close();
  process.exit(failed || errors.length ? 1 : 0);
})();
