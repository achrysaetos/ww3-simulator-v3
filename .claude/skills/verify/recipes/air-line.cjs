// play=CHN. At war with Taiwan, China covers the strait with every wing in reach: the strait's held skies wash
// in the holder's ink, the wash moves to China's as its cover wins, the chronicle's headline says China now
// holds the air over a strait zone once it has for two days, and the aim on Taichung reads the air as seen.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const war = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, chn = sim.player;
    const far = g.regions.find((r) => r.name === 'Shanghai');
    return sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, far.id, 'air'), to: window.game.regionId('Taipei') } }).ok
      && s.stance[chn * g.owners.length + g.owners.findIndex((o) => o.iso === 'TWN')] === 1;
  });
  assert(war, 'a strike on Taipei puts China at war with Taiwan');
  await game(() => window.game.advance(1));
  await game(() => window.game.zoomTo('Taichung', 55));
  await page.waitForTimeout(300);
  const before = await game(() => window.game.sky());
  log('day 1 skies', JSON.stringify(before));
  await shot('day1');
  const sent = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, chn = sim.player, O = g.owners.length;
    const zones = g.regions.filter((r) => r.kind === 'sea' && /^Taiwan Strait/.test(r.name)).map((r) => r.id);
    const km = (a, b) => { const x = g.regions[a], y = g.regions[b]; return 111 * Math.hypot(x.lat - y.lat, (x.lon - y.lon) * Math.cos((x.lat * Math.PI) / 180)); };
    let n = 0;
    const bases = g.regions.filter((r) => s.holder[r.id] === chn && window.game.truth(r.name, 'CHN', 2) > 0);
    bases.forEach((b, i) => {
      const near = zones.filter((z) => km(b.id, z) < 900);
      if (near.length && sim.order({ owner: chn, origin: 'will', act: { verb: 'fly', forms: sim.pick(chn, b.id, 'air'), to: near[i % near.length] } }).ok) n++;
    });
    return { n, zones: zones.map((z) => g.regions[z].name), O };
  });
  log('cover orders', JSON.stringify(sent));
  assert(sent.n > 3, 'China sends its wings to cover the strait');
  let held = [], day = 0, headline = null;
  for (day = 1; day <= 6 && !headline; day++) {
    await game(() => window.game.advance(1));
    held = await game(() => window.game.sky());
    headline = (await game(() => window.game.chronicle())).find((l) => l.big && /now holds? the air over/.test(l.text));
  }
  log(`after ${day - 1} days`, JSON.stringify(held));
  log('headline', headline && headline.text);
  assert(held.some((h) => h.owner === 'CHN' && h.ours && /^Taiwan Strait/.test(h.region)), 'China holds the air over a strait zone, and the map washes it');
  assert(headline && /^You now hold the air over the Taiwan Strait/.test(headline.text), 'the headline says the strait\'s air is China\'s');
  await game(() => window.game.zoomTo('Taichung', 55));
  await page.waitForTimeout(300);
  await shot('wash');
  const flag = await page.locator('#flag').boundingBox();
  await mouse.drag([flag.x + flag.width / 2, flag.y + flag.height / 2], await game(() => window.game.groundPoint('Taichung')));
  await page.waitForTimeout(200);
  const aim = await page.locator('#aim').innerText();
  log('aim:', aim.replace(/\n/g, ' | '));
  assert(/air over the Taiwan Strait[^|]*as seen/.test(aim.replace(/\n/g, ' | ')), 'the aim reads who holds the air over the strait');
};
