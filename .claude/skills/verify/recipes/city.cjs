// A city close in (play=CHN). At peace, Xiamen zoomed in shows its built-up land, darker than the
// open land around it, and its real sites named in place; hovering Houshi power station gives its
// one line, "working". Taiwan strikes Houshi and China strikes Taiwan's plants: Houshi's chip goes
// dark and its line reads "wrecked ... struck <date>", while Xiamen stays lit (one plant is a small
// share of the mainland grid); Kaohsiung's and Taichung's built-up land goes graphite where China
// sees their lights out. Zoomed back to the strait view the layer is gone and the label budget holds.
// As Taiwan, Taipei close in shows its own built-up land at peace, and in the war its plants' lines.
const assert = require('assert');
const PLANT = 'Houshi power station';
module.exports = async ({ page, game, shot, log }) => {
  const view = async (lon, lat, k) => {
    await game(([a, b, c]) => window.game.zoomToPoint(a, b, c), [lon, lat, k]);
    await page.mouse.move(5, 895);
    await page.waitForTimeout(300);
  };
  const place = async (name) => (await game(() => window.game.places())).find((p) => p.name === name);
  const hover = async (name) => {
    const p = await place(name);
    assert(p, `${name} is drawn`);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(150);
    return game(() => window.game.card());
  };
  // Median colour of a 7 px square of the map at a world point, as drawn.
  const paper = (lon, lat) => game(([lo, la]) => {
    const c = document.getElementById('map'), ctx = c.getContext('2d'), dpr = devicePixelRatio;
    const [x, y] = window.game.screenPointAt(lo, la);
    const d = ctx.getImageData(Math.round(x * dpr) - 3, Math.round(y * dpr) - 3, 7, 7).data, ch = [[], [], []];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) ch[k].push(d[i + k]);
    return ch.map((v) => v.sort((a, b) => a - b)[v.length >> 1]).reduce((a, b) => a + b, 0) / 3;
  }, [lon, lat]);

  await page.selectOption('#who', { label: 'Play Taiwan' });
  await view(121.52, 25.04, 600);
  const taipeiPeace = await game(() => window.game.city());
  log('as Taiwan at peace, Taipei:', JSON.stringify(taipeiPeace));
  assert(taipeiPeace.share === 1 && taipeiPeace.dark.length === 0, 'Taiwan sees Taipei built up and lit at peace');
  await shot('taipei-peace-twn');
  await page.selectOption('#who', { label: 'Play China' });

  await view(118.12, 24.55, 800);
  const peace = await game(() => window.game.city());
  log('Xiamen at k 800:', JSON.stringify(peace));
  assert.equal(peace.share, 1, 'the city layer shows in full close in');
  assert.deepStrictEqual(peace.dark, [], 'nothing is dark at peace');
  const names = (await game(() => window.game.places())).map((p) => p.name);
  log('places:', names.join(', '));
  for (const n of ['Xiamen', PLANT, 'Xiamen Gaoqi International Airport']) assert(names.includes(n), `${n} is drawn`);
  const [built, open] = [await paper(118.12, 24.62), await paper(117.75, 24.75)];
  log('paper brightness: built-up Jimei', built, 'open land west of Zhangzhou', open);
  assert(built < open - 8, 'built-up land is drawn darker than open land');
  const working = await hover(PLANT);
  log('hover:', working);
  assert(/^Houshi power station · 4\.2 GW of coal · working$/.test(working), 'the plant\'s line says what it is and that it works');
  await shot('xiamen-peace');

  // Frame work close in: the whole frame standing still, and while the view pans, the whole frame and
  // the built-up layer's own share of it (it is redrawn with the base on every frame of a pan).
  const stat = (xs) => { const v = [...xs].sort((a, b) => a - b); return { n: v.length, p50: +v[v.length >> 1].toFixed(2), p95: +v[Math.floor(v.length * 0.95)].toFixed(2) }; };
  await game(() => window.game.frames(true));
  await page.waitForTimeout(2000);
  const still = stat(await game(() => window.game.frames()));
  await game(() => window.game.frames(true));
  const layer = stat(await game(() => new Promise((done) => {
    const ms = [];
    const step = () => { window.game.zoomToPoint(118.12 + 0.002 * (ms.length % 60), 24.55, 800); ms.push(window.game.city().ms); if (ms.length < 90) requestAnimationFrame(step); else done(ms.slice(1)); };
    requestAnimationFrame(step);
  })));
  const panning = stat(await game(() => window.game.frames()));
  log('frame work at k 800, ms: still', JSON.stringify(still), 'panning', JSON.stringify(panning), 'built-up layer while panning', JSON.stringify(layer));
  assert(layer.p50 < 3, 'the built-up layer costs a few milliseconds at most while panning');
  await view(118.12, 24.55, 800);

  const orders = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state;
    const chn = g.owners.findIndex((o) => o.iso === 'CHN'), twn = g.owners.findIndex((o) => o.iso === 'TWN');
    const plants = g.sites.filter((x) => x.kind === 'power' && s.holder[x.region] === twn).sort((a, b) => b.size - a.size).slice(0, 8);
    const bases = g.regions.filter((r) => s.holder[r.id] === chn && sim.pick(chn, r.id, 'air').length);
    bases.forEach((r, i) => { const p = plants[i % plants.length]; sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, r.id, 'air'), to: p.region, site: p.id } }); });
    const houshi = g.sites.find((x) => x.name === 'Houshi power station');
    const from = g.regions.filter((r) => s.holder[r.id] === twn && sim.pick(twn, r.id, 'air').length);
    return from.map((r) => sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: sim.pick(twn, r.id, 'air'), to: houshi.region, site: houshi.id } }).ok).filter(Boolean).length;
  });
  assert(orders > 0, 'Taiwan strikes Houshi');
  let left = 1;
  for (let d = 0; d < 20 && left >= 0.5; d++) { await game(() => window.game.advance(1)); left = (await place(PLANT))?.condition ?? 1; }
  await view(118.12, 24.55, 800);
  left = (await place(PLANT)).condition;
  const wrecked = await hover(PLANT);
  log('Houshi condition', left.toFixed(3), 'hover:', wrecked);
  assert(left < 0.5, 'Houshi is wrecked');
  assert(/^Houshi power station · 4\.2 GW of coal · wrecked, \d+% left, struck \d+ \w+$/.test(wrecked), 'its line says it is wrecked and when it was struck');
  const smoke = (await game(() => window.game.marks())).filter((m) => m.site === PLANT).map((m) => m.kind);
  log('marks on Houshi:', smoke.join(', '));
  assert(smoke.includes('plume') && smoke.includes('scar'), 'smoke stands over the wrecked plant and its damage shows on its mark');
  const lit = await game(() => { const s = window.game.sim, g = s.world.geo; return s.report().energyMet[g.regions.find((x) => x.name === 'Quanzhou').id]; });
  log('Xiamen\'s district energy met', lit.toFixed(3), 'city layer', JSON.stringify(await game(() => window.game.city())));
  assert(lit > 0.9 && !(await game(() => window.game.city())).dark.includes('Quanzhou'), 'Xiamen stays lit: Houshi is 4.2 of the mainland grid\'s 1,328 GW');
  await shot('houshi-wrecked');

  let dark = [];
  for (let d = 0; d < 14 && dark.length < 2; d++) {
    await game(() => window.game.advance(1));
    await view(120.45, 23.2, 330);
    dark = (await game(() => window.game.city())).dark;
  }
  log('Taiwan close in, dark districts:', dark.join(', '));
  assert(dark.length >= 2, 'Taiwan\'s built-up land goes dark where China sees its lights out');
  const city = (await game(() => window.game.places())).filter((p) => p.kind === 'city' && dark.includes(p.region))[0];
  const line = await hover(city.name);
  log('hover', city.name, ':', line);
  assert(/· lights out/.test(line), 'a dark city\'s line says its lights are out');
  await shot('taiwan-dark');

  await view(119.8, 24.3, 136);
  const strait = await game(() => window.game.city());
  const labels = await game(() => window.game.labels());
  log('strait view:', JSON.stringify(strait), 'labels', labels.names.length, 'of', labels.budget);
  assert.equal(strait.share, 0, 'the strait view draws no built-up land');
  assert(labels.names.length <= labels.budget, 'the label budget holds');
  await shot('strait');

  await page.selectOption('#who', { label: 'Play Taiwan' });
  await view(121.52, 25.04, 600);
  const taipei = await game(() => window.game.city());
  const plant = (await game(() => window.game.places())).find((p) => p.kind === 'power');
  const own = await hover(plant.name);
  log('as Taiwan, Taipei:', JSON.stringify(taipei), 'hover:', own);
  assert.equal(taipei.share, 1, 'Taipei close in shows its built-up land');
  assert(new RegExp(`^${plant.name} · [\\d.]+ (GW|MW) of \\w+ · (working|damaged|wrecked|idle)`).test(own), 'Taiwan reads its own plant\'s line');
  await page.mouse.move(5, 895);
  await page.waitForTimeout(150);
  await shot('taipei-twn');
};
