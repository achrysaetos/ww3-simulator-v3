#!/usr/bin/env node
// Drive the continuous prototype in headless Chromium with the real mouse and keyboard.
//   node prototypes/continuous/drive.cjs war|peace [url] [outdir]
// war: demand talks with the flag, blockade with two fleets, cover with wings, land three brigades near
// Taichung, run the clock, and check the front line appears and moves and Taiwan's will falls.
// peace: give no order, run ten days, and check nothing happens.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const [mode = 'war', url = 'http://localhost:4230/dist/play.html', out = '/tmp/claude-0/c1/shots'] = process.argv.slice(2);

const errors = [];
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.proto);
  let n = 0;
  const shot = async (label) => { await page.waitForTimeout(150); const f = path.join(out, `${mode}-${String(++n).padStart(2, '0')}-${label}.png`); await page.screenshot({ path: f }); console.log('shot', f); };
  const g = (fn, ...a) => page.evaluate(fn, ...a);
  const at = (lon, lat) => g(([lon, lat]) => proto.screen(lon, lat), [lon, lat]);
  const unit = (part) => g((p) => { const id = proto.find(p); return { id, xy: proto.unitScreen(id) }; }, part);
  const state = () => g(() => {
    const s = proto.s;
    return { t: s.t, twn: s.nat.TWN.will, chn: s.nat.CHN.will, front: s.front.length / 4, closed: s.lanes.filter((l) => l.closed).map((l) => l.name),
      war: s.war, lng: s.lng, held: s.keys.filter((k) => k.holder === 'CHN').map((k) => k.name), headline: s.headline && s.headline.text,
      ashore: s.units.filter((u) => u.side === 'CHN' && !u.dead && u.arm === 'army' && u.phase !== 'afloat' && u.y > 0 && u.x > 470).length,
      chron: s.chronicle.length, over: s.over && s.over.text, cost: proto.cost() };
  });
  const runFor = async (hours, speed = 12) => {
    await page.keyboard.press(speed === 12 ? '3' : speed === 4 ? '2' : '1');
    const t0 = (await state()).t;
    await page.waitForFunction(([t0, h]) => proto.s.t >= t0 + h || proto.s.over, [t0, hours], { timeout: 120000, polling: 200 });
    await page.keyboard.press('Space');
  };
  await page.waitForTimeout(400);
  await page.keyboard.press('Space');
  await shot('start');

  if (mode === 'peace') {
    const before = await state();
    await g(() => proto.resetCost());
    await runFor(240);
    const after = await state();
    console.log(JSON.stringify(after));
    assert.equal(after.chron, 0, 'no chronicle line in ten quiet days');
    assert.equal(after.front, 0, 'no front line at peace');
    assert.ok(Math.abs(after.twn - before.twn) < 0.5, `Taiwan's will steady at peace (${before.twn.toFixed(1)} to ${after.twn.toFixed(1)})`);
    assert.ok(!after.war.TWN && !after.war.USA, 'no war at peace');
    await shot('ten-quiet-days');
  } else {
    const flag = await page.locator('#flag').boundingBox();
    const taichung = await at(120.75, 24.1);
    await page.mouse.move(flag.x + 12, flag.y + 14);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(flag.x + 12 + (taichung[0] - flag.x - 12) * i / 12, flag.y + 14 + (taichung[1] - flag.y - 14) * i / 12);
    await page.mouse.up();
    await page.waitForSelector('#ring.open');
    await shot('demand-ring');
    await page.click('#ring button[data-d="talks"]');

    await g(() => proto.centre(121.6, 30.4, 1.4));
    await page.waitForTimeout(100);
    const destroyers = await unit('3rd Destroyer'), frigates = await unit('Frigate Flotilla'), guard = await unit('Coast Guard East Sea');
    await page.mouse.click(...destroyers.xy);
    await page.keyboard.down('Shift'); await page.mouse.click(...frigates.xy); await page.keyboard.up('Shift');
    assert.deepEqual((await g(() => proto.selected())).sort(), [destroyers.id, frigates.id].sort(), 'two fleets selected by click and shift-click');
    await g(() => proto.centre(120.6, 24.0, 1.6));
    await page.waitForTimeout(100);
    const westLane = await at(119.95, 24.35);
    await page.mouse.click(...westLane, { button: 'right' });
    await g(() => proto.centre(121.6, 30.4, 1.4));
    await page.waitForTimeout(100);
    await page.mouse.click(...(await unit('Coast Guard East Sea')).xy);
    await g(() => proto.centre(120.6, 24.0, 1.6));
    await page.waitForTimeout(100);
    await page.mouse.click(...(await at(119.85, 22.35)), { button: 'right' });
    await shot('fleets-ordered');

    const wings = [await unit('7th Air Brigade'), await unit('94th Air Brigade'), await unit('78th Air Brigade')];
    await page.mouse.click(...wings[0].xy);
    await page.keyboard.down('Shift');
    for (const w of wings.slice(1)) await page.mouse.click(...w.xy);
    await page.keyboard.up('Shift');
    const cover = await at(120.35, 24.15), from = (await unit('7th Air Brigade')).xy;
    await page.mouse.move(...from); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(from[0] + (cover[0] - from[0]) * i / 10, from[1] + (cover[1] - from[1]) * i / 10);
    await page.mouse.up();
    assert.ok(await g((ids) => ids.every((id) => proto.s.units[id].orders[0]?.verb === 'cover'), wings.map((w) => w.id)), 'dragging one selected wing sends all three to cover');

    await runFor(96);
    await shot('blockade-holds');
    const mid = await state();
    console.log(JSON.stringify(mid));
    assert.ok(mid.closed.length >= 1, `a lane closed by the blockade (${mid.closed})`);

    await g(() => proto.centre(119.0, 24.6, 1.8));
    await page.waitForTimeout(100);
    const a = await at(117.25, 24.45), b = await at(118.35, 23.85);
    await page.mouse.move(...a); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(a[0] + (b[0] - a[0]) * i / 10, a[1] + (b[1] - a[1]) * i / 10);
    await page.mouse.up();
    const sel = await g(() => proto.selected().map((id) => proto.s.units[id].name));
    console.log('box selected', sel);
    assert.ok(sel.length >= 2, 'a box drag selects the brigades around Zhangzhou');
    const marine = await unit('3rd Marine Brigade');
    await page.keyboard.down('Shift'); await page.mouse.click(...marine.xy); await page.keyboard.up('Shift');
    const beach = await at(120.45, 24.2);
    await page.mouse.click(...beach, { button: 'right' });
    await g(() => proto.centre(119.8, 24.3, 1.25));
    await shot('landing-ordered');

    await runFor(14, 4);
    await shot('crossing');
    let s1 = await state();
    console.log(JSON.stringify(s1));
    await runFor(16, 4);
    s1 = await state();
    await g(() => proto.centre(120.5, 24.15, 2.2));
    await shot('ashore');
    console.log(JSON.stringify(s1));
    assert.ok(s1.war.TWN, 'the landing opened the war');
    const fronts = [];
    const sample = async () => fronts.push(await g(() => Array.from(proto.s.front)));
    for (let i = 0; i < 4; i++) { await runFor(6); await sample(); }

    await g(() => proto.centre(119.4, 25.6, 1.6));
    await page.waitForTimeout(100);
    const wave = ['86th Heavy', '91st Medium', '92nd Light'];
    for (const [i, name] of wave.entries()) {
      const u = await unit(name);
      if (i) await page.keyboard.down('Shift');
      await page.mouse.click(...u.xy);
      await page.keyboard.up('Shift');
    }
    assert.equal((await g(() => proto.selected())).length, 3, 'three brigades of the second wave selected');
    await g(() => proto.centre(120.3, 24.4, 1.6));
    await page.waitForTimeout(100);
    await page.mouse.click(...(await at(120.5, 24.3)), { button: 'right' });
    await shot('second-wave-ordered');
    for (let i = 0; i < 5 && !(await state()).over; i++) {
      await runFor(24);
      await sample();
      const s = await state();
      console.log(JSON.stringify(s));
      if (i === 1 || i === 3) { await g(() => proto.centre(120.6, 24.1, 2)); await shot(`day-${i + 3}`); }
    }
    const end = await state();
    const drawn = fronts.filter((f) => f.length);
    const moved = drawn.some((f) => JSON.stringify(f) !== JSON.stringify(drawn[0]));
    assert.ok(drawn.length >= 2, `a front line was drawn (${drawn.length} of ${fronts.length} samples)`);
    assert.ok(moved, 'the front line moved');
    assert.ok(end.twn < mid.twn - 3 || end.over, `Taiwan's will fell (${mid.twn.toFixed(1)} to ${end.twn.toFixed(1)})`);
    await g(() => proto.centre(120.4, 24.0, 1.1));
    await shot('end');
  }
  const cost = await g(() => proto.cost());
  console.log('frame cost', JSON.stringify(cost));
  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
  console.log('PASS', mode);
})().catch((e) => { console.error(e); console.error('page errors', errors); process.exit(1); });
