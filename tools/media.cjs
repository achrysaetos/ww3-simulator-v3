#!/usr/bin/env node
// Remake the README's screenshots and demo video from the real game.
//   .claude/skills/verify/scripts/serve.sh && node tools/media.cjs [name ...]
// Writes docs/media/<name>.jpg for each still and docs/media/demo.mp4 and demo.gif for `demo`; with no
// names it makes them all. PORT picks the server (default 4173). Needs Playwright and ffmpeg.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = process.env.PORT || '4173';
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

async function open(browser, query, { scale = 2, cursor = false } = {}) {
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
    const [x0, y0] = pointer, t0 = Date.now();
    for (let t = 0; t < 1;) {
      await page.waitForTimeout(16);
      t = Math.min(1, (Date.now() - t0) / ms);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
    }
    pointer = [x, y];
  };
  const click = async (p, ms) => { await glide(p, ms); await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up(); };
  /** Press, carry and hold over the target for `hold` ms so the tag reads, then let go unless `keep`. */
  const drag = async (from, to, ms = 1100, hold = 700, keep = false) => {
    await glide(from, 600); await page.mouse.down(); await page.waitForTimeout(150);
    await glide(to, ms); await page.waitForTimeout(hold);
    if (!keep) await page.mouse.up();
  };
  const centre = async (selector) => { const b = await page.locator(selector).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const badge = async (owner, arm, test) => (await game(() => window.game.badges())).find((b) => b.owner === owner && b.arm === arm && b.moving < 0 && test(b));
  const at = (name) => game((n) => window.game.screenPoint(n), name);
  const ground = (name) => game((n) => window.game.groundPoint(n), name);
  const zoom = async (name, k) => { await game(([n, z]) => window.game.zoomTo(n, z), [name, k]); await page.waitForTimeout(250); };
  const zoomPoint = async (lon, lat, k) => { await game((v) => window.game.zoomToPoint(...v), [lon, lat, k]); await page.waitForTimeout(250); };
  const away = () => page.mouse.move(VIEW.width - 370, VIEW.height - 6);
  const shot = async (name) => { await page.waitForFunction(() => !window.game.said(), null, { timeout: 6000 }); await page.waitForTimeout(300); await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 82 }); console.log(`wrote ${name}.jpg`); };
  const start = () => page.locator('#help-go').click();
  return { context, page, game, glide, click, drag, centre, badge, at, ground, zoom, zoomPoint, away, shot, start };
}

/** Each still: the page it opens, and the steps from boot to the picture. */
const STILLS = {
  async strait(s) {
    await s.start();
    await s.page.locator('#bar button[data-speed="1"]').click();
    await s.page.waitForTimeout(2500);
    await s.page.locator('#bar button[data-speed="0"]').click();
    await s.away();
    await s.shot('strait');
  },
  async aim(s) {
    await s.start();
    await s.zoomPoint(120.6, 24.6, 150);
    await s.drag(await s.centre('#flag'), await s.ground('Taipei'), 200, 100);
    await s.away();
    await s.shot('aim');
  },
  async landing(s) {
    await s.start();
    await s.zoom('Quanzhou', 136);
    const army = await s.badge('CHN', 'army', (b) => b.regions.includes('Quanzhou'));
    await s.drag([army.x, army.y], await s.at('Jinhu'), 200, 100);
    await s.page.locator('#ring button.danger').click();
    await s.drag(await s.centre('#flag'), await s.ground('Jinhu'), 200, 100);
    await s.zoomPoint(118.45, 24.6, 420);
    await s.away();
    await s.shot('landing');
    let lens = null;
    for (let d = 0; d < 30 && !lens; d++) {
      await s.game(() => window.game.advance(1));
      lens = await s.game(() => { const l = window.game.lens(), p = window.game.fronts().pushes.find((x) => x.region === 'Jinhu'); return l && p && p.share > 0.15 ? l : null; });
    }
    await s.zoom('Quanzhou', 136);
    await s.away();
    await s.shot('lens');
  },
  async air(s) {
    await s.start();
    await s.zoomPoint(119.5, 26.5, 250);
    const brigade = (await s.game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.name.startsWith('614 Brigade'));
    const base = (await s.game(() => window.game.places())).find((p) => p.name === 'Hsinchu Air Base');
    await s.drag([brigade.x, brigade.y], [base.x, base.y], 200, 100);
    await s.page.locator('#ring button.danger').click();
    await s.game(() => window.game.advance(1));
    await s.game(() => {
      const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, chn = sim.player;
      const zones = g.regions.filter((r) => r.kind === 'sea' && /^Taiwan Strait/.test(r.name)).map((r) => r.id);
      const km = (a, b) => { const x = g.regions[a], y = g.regions[b]; return 111 * Math.hypot(x.lat - y.lat, (x.lon - y.lon) * Math.cos((x.lat * Math.PI) / 180)); };
      g.regions.filter((r) => s.holder[r.id] === chn && window.game.truth(r.name, 'CHN', 2) > 0).forEach((b, i) => {
        const near = zones.filter((z) => km(b.id, z) < 900);
        if (near.length) sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, b.id, 'air'), to: near[i % near.length] } });
      });
    });
    await s.game(() => window.game.advance(4));
    await s.zoomPoint(120.25, 24.45, 150);
    await s.away();
    await s.shot('air');
  },
  async quarantine(s) {
    await s.start();
    for (let d = 0; d < 260; d++) {
      await s.game(() => window.game.advance(1));
      const ready = await s.game(() => {
        const c = window.game.cordons()[0];
        return !!c && window.game.badges().some((b) => b.owner === 'USA' && b.arm === 'fleet' && b.regions.some((r) => c.zones.includes(r)));
      });
      if (ready) break;
    }
    await s.zoomPoint(121.2, 23.6, 80);
    await s.away();
    await s.shot('quarantine');
  },
  async city(s) {
    await s.start();
    await s.zoomPoint(118.12, 24.55, 800);
    const plant = (await s.game(() => window.game.places())).find((p) => p.name === 'Houshi power station');
    await s.page.mouse.move(plant.x, plant.y);
    await s.shot('city');
  },
  async korea(s) {
    await s.start();
    await s.game(() => window.game.plant('Kimchaek', 'KOR', 0, 60000));
    await s.zoom('Kimchaek', 45);
    const army = await s.badge('KOR', 'army', (b) => b.regions.includes('Kimchaek'));
    await s.drag([army.x, army.y], await s.at('Paekam'), 200, 100);
    await s.page.locator('#ring button.danger').first().click();
    for (let d = 0; d < 30; d++) {
      await s.game(() => window.game.advance(1));
      if (await s.game(() => window.game.chronicle().some((l) => /threatens you with nuclear weapons/.test(l.text)))) break;
    }
    await s.zoom('Pyongyang', 60);
    await s.away();
    await s.shot('korea');
  },
  async hand(s) {
    await s.start();
    await s.zoom('Quanzhou', 220);
    const row = await s.centre('#hand [data-hand="reservists"]');
    await s.drag(row, await s.ground('Quanzhou'), 200, 100);
    await s.game(() => window.game.advance(10));
    await s.page.waitForFunction(() => !window.game.said(), null, { timeout: 6000 });
    await s.drag(await s.centre('#hand [data-hand="reservists"]'), await s.ground('Putian'), 400, 300, true);
    await s.shot('hand');
    await s.page.mouse.up();
  },
};
const QUERY = { quarantine: 'play=TWN&seed=10', korea: 'play=KOR' };

async function video(browser) {
  const s = await open(browser, 'play=CHN', { scale: 1, cursor: true });
  const { page, game, glide, click, drag, centre, badge, at, ground } = s;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'));
  const frames = [];
  const cdp = await s.context.newCDPSession(page);
  cdp.on('Page.screencastFrame', async (f) => {
    const file = path.join(dir, `${String(frames.length).padStart(5, '0')}.jpg`);
    frames.push({ file, t: f.metadata.timestamp });
    await fs.promises.writeFile(file, Buffer.from(f.data, 'base64'));
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: VIEW.width, maxHeight: VIEW.height });
  const speed = async (d) => click(await centre(`#bar button[data-speed="${d}"]`), 500);
  /** Wheel the view to [lon, lat, k] around the one screen point that scaling keeps still. */
  const wheelTo = async (target) => {
    const [a0, b0, a1, b1] = await game((t) => {
      const g = window.game, v = g.view(), pts = () => ['Jinhu', 'Taipei'].map((n) => g.screenPoint(n));
      const before = pts();
      g.zoomToPoint(...t);
      const after = pts();
      g.zoomToPoint(v.at[0], v.at[1], v.k);
      return [...before, ...after];
    }, target);
    const f = Math.hypot(a1[0] - b1[0], a1[1] - b1[1]) / Math.hypot(a0[0] - b0[0], a0[1] - b0[1]);
    await glide([0, 1].map((i) => (a1[i] - f * a0[i]) / (1 - f)), 900);
    const notches = 20, delta = -Math.log(f) / 0.0015 / notches;
    for (let i = 0; i < notches; i++) { await page.mouse.wheel(0, delta); await page.waitForTimeout(70); }
  };

  await page.waitForTimeout(2500);
  await click(await centre('#help-go'), 900);
  await page.waitForTimeout(1000);

  await drag(await centre('#flag'), await ground('Jinhu'), 1400, 300);
  await page.waitForTimeout(4000);

  const army = await badge('CHN', 'army', (b) => b.regions.includes('Quanzhou'));
  await drag([army.x, army.y], await at('Jinhu'), 1100, 1800);
  await page.waitForTimeout(1500);
  await click(await centre('#ring button.danger'), 700);
  await page.waitForTimeout(3500);

  const wing = await badge('CHN', 'air', (b) => b.regions.includes('Zhangpingxian'));
  if (wing) {
    await drag([wing.x, wing.y], await at('Taiwan Strait off Magong'), 1100, 1600);
    await page.waitForTimeout(2500);
  }

  await speed(1);
  await page.waitForTimeout(7000);
  const lens = await game(() => window.game.lens());
  if (lens) {
    await click([lens.x, lens.y], 900);
    await page.waitForTimeout(5000);
    const [lon, lat] = await game(() => { const r = window.game.world().geo.regions.find((x) => x.name === 'Quanzhou'); return [r.lon, r.lat]; });
    await wheelTo([lon, lat, 136]);
  }
  await page.waitForTimeout(7000);
  await speed(0);
  const line = page.locator('#chronicle .line', { hasText: 'out of supply' }).first();
  if (await line.count()) {
    await click(await centre('#chronicle .line:has-text("out of supply")'), 900);
    const why = page.locator('#chronicle .line.open + .why');
    console.log('the why under the line:', (await why.count()) ? await why.innerText() : 'none');
    await page.waitForTimeout(5500);
  }

  await speed(7);
  await page.waitForTimeout(3000);
  await wheelTo(WIDE);
  await page.waitForTimeout(4500);
  await speed(0);
  await page.waitForTimeout(1500);

  await cdp.send('Page.stopScreencast');
  await s.context.close();
  return { dir, frames };
}

function encode({ dir, frames }) {
  const list = [];
  frames.forEach((f, i) => {
    const next = frames[i + 1]?.t ?? f.t + 1 / 30;
    list.push(`file '${f.file}'`, `duration ${Math.max(1 / 60, next - f.t).toFixed(4)}`);
  });
  list.push(`file '${frames[frames.length - 1].file}'`);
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
  const names = process.argv.slice(2);
  const want = (n) => !names.length || names.includes(n);
  const browser = await chromium.launch();
  for (const [name, steps] of Object.entries(STILLS)) {
    if (!want(name)) continue;
    const s = await open(browser, QUERY[name] || 'play=CHN');
    await steps(s);
    await s.context.close();
  }
  if (want('demo')) encode(await video(browser));
  await browser.close();
})();
