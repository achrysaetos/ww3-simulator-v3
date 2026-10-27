#!/usr/bin/env node
// Remake the README's screenshots and demo video from the real game.
//   .claude/skills/verify/scripts/serve.sh && node tools/media.cjs [port]
// Writes docs/media/*.jpg, docs/media/demo.mp4 and docs/media/demo.gif. Needs Playwright and ffmpeg.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = process.argv[2] || process.env.PORT || '4173';
const OUT = path.resolve(__dirname, '../docs/media');
const VIEW = { width: 1440, height: 900 };
const WIDE = [122, 33.5, 30];

const CURSOR = `addEventListener('DOMContentLoaded', () => {
  const c = document.createElement('div');
  c.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647;transform:translate(-50px,-50px);transition:scale 80ms';
  c.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M4 2.5v16.2l4.4-4 3 6.6 2.6-1.2-3-6.4h6.1z" fill="#1d2933" stroke="#f5f6f4" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  document.body.appendChild(c);
  const at = (e) => { c.style.transform = 'translate(' + (e.clientX - 4) + 'px,' + (e.clientY - 2) + 'px)'; };
  addEventListener('mousemove', at, true);
  addEventListener('mousedown', () => { c.style.scale = '0.85'; }, true);
  addEventListener('mouseup', () => { c.style.scale = '1'; }, true);
});`;

async function open(browser, query, { scale = 1, cursor = false } = {}) {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: scale });
  if (cursor) await context.addInitScript(CURSOR);
  const page = await context.newPage();
  page.on('pageerror', (e) => { throw e; });
  await page.goto(`http://localhost:${PORT}/?${query}`);
  await page.waitForFunction(() => window.game && window.game.sim, null, { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  const game = (fn, ...a) => page.evaluate(fn, ...a);
  let pointer = [VIEW.width / 2, VIEW.height / 2];
  /** Move the pointer at a hand's pace, so the video shows the path. */
  const glide = async ([x, y], ms = 600) => {
    const [x0, y0] = pointer, n = Math.max(2, Math.round(ms / 16));
    for (let i = 1; i <= n; i++) {
      const t = i / n, e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
      await page.waitForTimeout(16);
    }
    pointer = [x, y];
  };
  const click = async (p, ms) => { await glide(p, ms); await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up(); };
  const drag = async (from, to, ms = 1100) => {
    await glide(from); await page.mouse.down(); await page.waitForTimeout(150);
    await glide(to, ms); await page.waitForTimeout(700); await page.mouse.up();
  };
  const centre = async (selector) => { const b = await page.locator(selector).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const badge = async (arm, near, region) => {
    const p = await game((n) => window.game.screenPoint(n), near);
    return (await game(() => window.game.badges()))
      .filter((b) => b.owner === 'CHN' && b.arm === arm && b.moving < 0 && (!region || b.regions.includes(region)))
      .sort((a, b) => Math.hypot(a.x - p[0], a.y - p[1]) - Math.hypot(b.x - p[0], b.y - p[1]))[0];
  };
  const confirm = async () => { if (await page.locator('#ring').isVisible()) await click(await centre('#ring button.danger'), 500); };
  return { context, page, game, glide, click, drag, centre, badge, confirm };
}

async function stills(browser) {
  const shot = async (page, name) => { await page.waitForTimeout(250); await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 82 }); console.log(`wrote ${name}.jpg`); };
  const run = async (page, ms) => { await page.locator('#bar button[data-speed="1"]').click(); await page.waitForTimeout(ms); await page.locator('#bar button[data-speed="0"]').click(); };

  let s = await open(browser, 'play=CHN', { scale: 2 });
  await s.page.locator('#help-go').click();
  await run(s.page, 2500);
  await shot(s.page, 'strait');
  await s.game(() => window.game.zoomTo('Quanzhou', 150));
  await s.page.waitForTimeout(200);
  await s.page.mouse.click(...await s.game(() => window.game.groundPoint('Quanzhou')));
  await shot(s.page, 'district');
  await s.page.keyboard.press('Escape');
  await s.game(() => window.game.zoomToPoint(120.6, 24.6, 150));
  await s.page.waitForTimeout(200);
  await s.drag(await s.centre('#flag'), await s.game(() => window.game.groundPoint('Taipei')), 200);
  await shot(s.page, 'aim');
  await s.page.locator('#aim .close').click();
  await s.game((v) => window.game.zoomToPoint(...v), WIDE);
  await shot(s.page, 'east-asia');
  await s.game(() => window.game.zoomToPoint(119.5, 25.1, 136));
  await s.page.waitForTimeout(200);
  for (const port of ['Quanzhou', 'Fuzhou']) {
    const fleet = await s.badge('fleet', port);
    await s.drag([fleet.x, fleet.y], await s.game(() => window.game.screenPoint('Kaohsiung')), 200);
    await s.confirm();
  }
  const wing = await s.badge('air', 'Taichung');
  await s.drag([wing.x, wing.y], await s.game(() => window.game.screenPoint('Taichung')), 200);
  await s.game(() => window.game.advance(16));
  await run(s.page, 1200);
  await s.page.waitForTimeout(7500);
  await shot(s.page, 'war');
  await s.context.close();

  s = await open(browser, 'play=KOR', { scale: 2 });
  await s.page.locator('#help-go').click();
  await s.game(() => {
    const g = window.game.sim.world.geo, st = window.game.sim.world.state, O = g.owners.length;
    const iso = (c) => g.owners.findIndex((o) => o.iso === c), kor = iso('KOR'), prk = iso('PRK');
    st.stance[kor * O + prk] = st.stance[prk * O + kor] = 1;
    window.game.plant('Suwon', 'PRK', 0, 250000);
  });
  await s.page.locator('#bar button[data-speed="7"]').click();
  await s.game(() => window.game.advance(1));
  await s.page.waitForTimeout(300);
  await s.page.locator('#battles button.v').first().click();
  await s.page.waitForTimeout(1500);
  await s.page.locator('#bar button[data-speed="0"]').click();
  await s.page.waitForTimeout(7500);
  await shot(s.page, 'battle');
  await s.context.close();
}

/** The screen point to zoom out around, so the wheel takes the opening view to the wide one. */
async function pivot(browser) {
  const s = await open(browser, 'play=CHN');
  const at = () => s.game(() => ['Seoul', 'Taipei'].map((n) => window.game.screenPoint(n)));
  const [a0, b0] = await at();
  await s.game((v) => window.game.zoomToPoint(...v), WIDE);
  const [a1, b1] = await at();
  await s.context.close();
  const f = Math.hypot(a1[0] - b1[0], a1[1] - b1[1]) / Math.hypot(a0[0] - b0[0], a0[1] - b0[1]);
  return { f, at: [0, 1].map((i) => (a1[i] - f * a0[i]) / (1 - f)) };
}

async function video(browser) {
  const zoom = await pivot(browser);
  const s = await open(browser, 'play=CHN', { cursor: true });
  const { page, game, glide, click, drag, centre, badge, confirm } = s;
  const frames = [];
  const cdp = await s.context.newCDPSession(page);
  cdp.on('Page.screencastFrame', async (f) => {
    frames.push({ data: f.data, t: f.metadata.timestamp });
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: VIEW.width, maxHeight: VIEW.height });
  const speed = async (d) => click(await centre(`#bar button[data-speed="${d}"]`), 500);

  await page.waitForTimeout(2000);
  await click(await centre('#help-go'), 900);
  await page.waitForTimeout(600);
  await speed(7);
  await page.waitForTimeout(3000);
  await speed(0);

  await click(await game(() => window.game.groundPoint('Quanzhou')), 800);
  await page.waitForTimeout(3200);
  await click(await centre('#panel .close'), 600);
  await page.waitForTimeout(400);

  await drag(await centre('#flag'), await game(() => window.game.groundPoint('Taipei')), 1400);
  await page.waitForTimeout(2500);

  const fleet = await badge('fleet', 'Quanzhou');
  await drag([fleet.x, fleet.y], await game(() => window.game.screenPoint('Kaohsiung')));
  await page.waitForTimeout(1600);
  await confirm();
  await page.waitForTimeout(1200);
  const north = await badge('fleet', 'Fuzhou');
  await drag([north.x, north.y], await game(() => window.game.screenPoint('Kaohsiung')));
  await page.waitForTimeout(900);
  const wing = await badge('air', 'Taichung');
  await drag([wing.x, wing.y], await game(() => window.game.screenPoint('Taichung')));
  await page.waitForTimeout(900);
  const army = await badge('army', 'Fuzhou', 'Fuzhou');
  await drag([army.x, army.y], await game(() => window.game.screenPoint('Zhongli')));
  await page.waitForTimeout(1500);

  await speed(7);
  await page.waitForTimeout(12000);
  await glide(zoom.at, 900);
  const notches = 20, delta = -Math.log(zoom.f) / 0.0015 / notches;
  for (let i = 0; i < notches; i++) { await page.mouse.wheel(0, delta); await page.waitForTimeout(70); }
  await page.waitForTimeout(4500);
  await speed(0);
  await page.waitForTimeout(1500);

  await cdp.send('Page.stopScreencast');
  await s.context.close();
  return frames;
}

function encode(frames) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  const list = [];
  frames.forEach((f, i) => {
    const file = path.join(dir, `${String(i).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
    const next = frames[i + 1]?.t ?? f.t + 1 / 30;
    list.push(`file '${file}'`, `duration ${Math.max(1 / 60, next - f.t).toFixed(4)}`);
  });
  list.push(`file '${path.join(dir, `${String(frames.length - 1).padStart(5, '0')}.jpg`)}'`);
  fs.writeFileSync(path.join(dir, 'list.txt'), list.join('\n') + '\n');
  const mp4 = path.join(OUT, 'demo.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'),
    '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-movflags', '+faststart', mp4]);
  console.log('wrote demo.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-vf',
    'setpts=PTS/3,fps=8,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
    path.join(OUT, 'demo.gif')]);
  console.log('wrote demo.gif');
  fs.rmSync(dir, { recursive: true });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  await stills(browser);
  encode(await video(browser));
  await browser.close();
})();
