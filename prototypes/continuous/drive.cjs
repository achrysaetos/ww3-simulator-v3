#!/usr/bin/env node
// Drive the second slice in headless Chromium with the real mouse and keyboard, and screenshot each moment.
//   node prototypes/continuous/drive.cjs war|peace|quarantine [url] [outdir]
// war: the page starts paused and framed; demand talks with the flag; hover a rocket brigade over a SAM battery and
// read the preview; right-click and confirm the war in the ring; move a wing up; send two groups across with the
// odds on the cursor; let the clock run until a battle wakes it; commit the reserve; read the why line.
// peace: give no order, run ten days, and check nothing happens.
// quarantine: blockade the Kaohsiung approach with two fleets and run until a US-escorted tanker wakes the player with the
// fire-or-let-pass ring; let it pass.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const [mode = 'war', url = 'http://127.0.0.1:4232/dist/play.html', out = '/tmp/c2/shots'] = process.argv.slice(2);

const errors = [];
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.proto);
  let n = 0;
  const shot = async (label) => { await page.waitForTimeout(200); const f = path.join(out, `${mode}-${String(++n).padStart(2, '0')}-${label}.png`); await page.screenshot({ path: f }); console.log('shot', f); };
  const g = (fn, ...a) => page.evaluate(fn, ...a);
  const at = (lon, lat) => g(([lon, lat]) => proto.screen(lon, lat), [lon, lat]);
  const unit = (part) => g((p) => { const id = proto.find(p); return { id, xy: proto.unitScreen(id) }; }, part);
  const site = (part) => g((p) => { const id = proto.site(p); return { id, xy: proto.siteScreen(id) }; }, part);
  const state = () => g(() => {
    const s = proto.s;
    return { t: s.t, twn: s.wills.TWN, chn: s.wills.CHN, war: s.war, speed: proto.getSpeed(), chron: s.chronicle.length, over: s.over && s.over.text,
      battles: s.battles.length, why: s.battles.filter((b) => b.result).map((b) => b.result.text), missiles: s.missiles, headline: s.headline && s.headline.text };
  });
  const drag = async (from, to, steps = 10) => {
    await page.mouse.move(...from); await page.mouse.down();
    for (let i = 1; i <= steps; i++) await page.mouse.move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps);
    await page.mouse.up();
  };
  await page.waitForTimeout(500);
  const s0 = await state();
  assert.equal(s0.speed, 0, 'the page starts paused');
  await shot('start-paused-framed');

  if (mode === 'quarantine') {
    await g(() => proto.centre(121.6, 30.2, 1.3));
    await page.waitForTimeout(100);
    const d = await unit('3rd Destroyer'), f = await unit('Frigate Flotilla');
    await page.mouse.click(...d.xy);
    await page.keyboard.down('Shift'); await page.mouse.click(...f.xy); await page.keyboard.up('Shift');
    await g(() => proto.centre(120.4, 23.6, 1.3));
    await page.waitForTimeout(100);
    const lane = await at(119.85, 22.5);
    await page.mouse.move(...lane);
    await page.waitForTimeout(150);
    const pv = await g(([x, y]) => { const r = document.getElementById('map').getBoundingClientRect(); return proto.preview(x - r.left, y - r.top); }, lane);
    console.log('preview', JSON.stringify(pv));
    assert.ok(/Blockade/.test(pv.lines[0]) && !pv.war, 'a blockade previews as short of war');
    await shot('blockade-preview');
    await page.mouse.click(...lane, { button: 'right' });
    await page.keyboard.press('3');
    await page.waitForFunction(() => proto.s.pending || proto.s.t > 400, null, { timeout: 120000, polling: 100 });
    await page.waitForSelector('#ring.open', { timeout: 5000 });
    const q = await state();
    console.log(JSON.stringify(q));
    assert.equal(q.speed, 0, 'the escorted tanker woke the player');
    assert.ok(!q.war.USA && !q.war.TWN, 'a quarantine is short of war');
    await shot('escort-ring');
    await page.click('#ring button:has-text("Let it pass")');
    assert.ok(!(await state()).war.USA, 'letting the tanker pass keeps the peace with the US');
  } else if (mode === 'peace') {
    await g(() => proto.resetCost());
    await page.keyboard.press('3');
    await page.waitForFunction(() => proto.s.t >= 240, null, { timeout: 120000, polling: 250 });
    await page.keyboard.press('Space');
    const after = await state();
    console.log(JSON.stringify(after));
    assert.equal(after.chron, 0, 'no chronicle line in ten quiet days');
    assert.ok(!after.war.TWN && !after.war.USA, 'no war at peace');
    assert.ok(Math.abs(after.twn - s0.twn) < 1, `Taiwan's will steady at peace (${s0.twn.toFixed(1)} to ${after.twn.toFixed(1)})`);
    await shot('ten-quiet-days');
  } else {
    const flag = await page.locator('#flag').boundingBox();
    await drag([flag.x + 12, flag.y + 14], await at(120.75, 23.9), 12);
    await page.waitForSelector('#ring.open');
    await shot('demand-ring');
    await page.click('#ring button:has-text("unification talks")');

    const rocket = await unit('short-range');
    await g(() => proto.centre(119.0, 25.6, 1.1));
    await page.mouse.click(...(await unit('short-range')).xy);
    assert.deepEqual(await g(() => proto.selected()), [rocket.id], 'a click selects the rocket brigade');
    await g(() => proto.centre(120.3, 24.6, 1.6));
    await page.waitForTimeout(100);
    const sam = await site('Air defence centre');
    await page.mouse.move(sam.xy[0] + 1, sam.xy[1] + 1);
    await page.waitForTimeout(150);
    const pv = await g(([x, y]) => { const r = document.getElementById('map').getBoundingClientRect(); return proto.preview(x - r.left, y - r.top); }, sam.xy);
    console.log('preview', JSON.stringify(pv));
    assert.ok(pv.lines[0].startsWith('Missile salvo') && /Opens war with Taiwan/.test(pv.war), 'the cursor previews a salvo that opens war');
    await shot('salvo-preview');
    await page.mouse.click(...sam.xy, { button: 'right' });
    await page.waitForSelector('#ring.open');
    assert.ok(!(await state()).war.TWN, 'a war-opening order waits for the ring');
    await shot('war-ring');
    await page.click('#ring button.danger');
    const s1 = await state();
    assert.ok(s1.war.TWN && s1.missiles < 1000, 'confirming in the ring fires the salvo and opens the war');

    await g(() => proto.centre(119.2, 25.5, 1.3));
    await page.waitForTimeout(100);
    const wing = await unit('93rd Air');
    await g(() => proto.centre(120.4, 29.5, 1.3));
    await page.waitForTimeout(100);
    await page.mouse.click(...(await unit('93rd Air')).xy);
    await g(() => proto.centre(119.6, 26.6, 1.3));
    await page.waitForTimeout(100);
    await page.mouse.click(...(await site('Longtian')).xy, { button: 'right' });
    assert.equal(await g((id) => proto.s.units[id].orders[0] && proto.s.units[id].orders[0].verb, wing.id), 'rebase', 'a wing dropped on a Fujian field moves up to it');
    await g(() => { const f = ['Longtian', 'Huian', 'Fuzhou Air', 'Quanzhou']; proto.s.units.filter((u) => u.side === 'CHN' && u.arm === 'air' && u.range > 500 && !/93rd/.test(u.name)).forEach((u, i) => proto.orderSite([u.id], proto.site(f[i % 4]))); });
    await page.keyboard.press('3');
    await page.waitForFunction(() => proto.s.t >= 14 || proto.getSpeed() === 0, null, { timeout: 60000 });
    await page.keyboard.press('Space');
    await g(() => { const r = proto.s.units.filter((u) => u.arm === 'missile'); proto.orderSite([r[1].id], proto.site('Ching Chuang Kang')); proto.orderSite([r[0].id], proto.site('Air defence north')); });

    await g(() => proto.centre(118.3, 24.6, 1.6));
    await page.waitForTimeout(100);
    const a = await unit('73rd Group Army amphibious'), b = await unit('3rd Marine');
    await page.mouse.click(...a.xy);
    await page.keyboard.down('Shift'); await page.mouse.click(...b.xy); await page.keyboard.up('Shift');
    assert.equal((await g(() => proto.selected())).length, 2, 'two groups selected by click and shift-click');
    await g(() => proto.centre(119.6, 24.3, 1.3));
    await page.waitForTimeout(100);
    const beach = await at(120.42, 24.08);
    await page.mouse.move(...beach);
    await page.waitForTimeout(150);
    const lp = await g(([x, y]) => { const r = document.getElementById('map').getBoundingClientRect(); return proto.preview(x - r.left, y - r.top); }, beach);
    console.log('landing preview', JSON.stringify(lp));
    assert.ok(lp.lines[0] === 'Land' && lp.lines.some((l) => /odds about|no defenders seen/.test(l)), 'the landing preview says what Beijing sees there');
    await shot('landing-preview');
    await page.mouse.click(...beach, { button: 'right' });
    await g(() => { const f = proto.s.units.filter((u) => u.side === 'CHN' && u.arm === 'air' && u.range > 500).map((u) => u.id); proto.order(f, 120.42, 24.08); });

    await page.keyboard.press('3');
    await page.waitForFunction(() => proto.s.battles.length > 0 || proto.s.t > 200, null, { timeout: 120000, polling: 100 });
    await page.waitForTimeout(400);
    const s2 = await state();
    console.log(JSON.stringify(s2));
    assert.ok(s2.battles > 0, 'a battle starts');
    assert.equal(s2.speed, 0, 'the battle woke the player: the clock paused');
    await g(() => proto.centre(120.4, 24.2, 2));
    await shot('battle-wakes');
    await page.click('#commit');
    await page.waitForTimeout(100);
    assert.ok(await g(() => proto.s.chronicle.some((l) => /commits its reserve|No reserve within reach/.test(l.text))), 'commit reserve answers in the chronicle');
    for (let i = 0; i < 40 && !(await state()).why.length && !(await state()).over; i++) {
      await page.keyboard.press('3');
      await page.waitForTimeout(1500);
    }
    await page.keyboard.press('Space');
    const s3 = await state();
    console.log(JSON.stringify(s3));
    assert.ok(s3.why.length > 0, 'a battle ended with a why line');
    assert.ok(/broke\. (Why|Evenly)/.test(s3.why[0]), `the why line says who broke and why (${s3.why[0]})`);
    await g(() => proto.centre(120.4, 24.1, 1.4));
    await shot('why-line');
  }
  const cost = await g(() => proto.cost());
  console.log('frame cost', JSON.stringify(cost));
  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
  console.log('PASS', mode);
})().catch((e) => { console.error(e); console.error('page errors', errors); process.exit(1); });
