// play=TWN. China's own war to take Taiwan, seen from Taiwan: Taiwan strikes Quanzhou, and China's
// will answers. Within its first review China's wings raid Taiwan's air bases (raid marks on them);
// over the winter it gathers troops and ferries at its staging port; and when the crossing window
// opens in April it lands in strength on Taiwan itself, not on an island off the coast.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const started = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, twn = sim.player, O = g.owners.length;
    const from = g.regions.find((r) => s.holder[r.id] === twn && window.game.truth(r.name, 'TWN', 2) > 0).id;
    const quanzhou = g.regions.find((r) => r.name === 'Quanzhou').id;
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'strike', forms: sim.pick(twn, from, 'air'), to: quanzhou } });
    window.game.advance(8);
    return { ok: res.ok, war: s.stance[g.owners.findIndex((o) => o.iso === 'CHN') * O + twn] === 1 };
  });
  log('strike and war:', JSON.stringify(started));
  assert(started.ok && started.war, 'Taiwan strikes Quanzhou and China is at war with it');
  const raided = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, chn = g.owners.findIndex((o) => o.iso === 'CHN');
    return sim.intents.filter((i) => i.owner === chn && i.verb === 'strike' && i.origin === 'habit' && i.site >= 0 && g.sites[i.site].kind === 'airbase').map((i) => `${g.regions[i.path[0]].name} -> ${g.regions[i.path[1]].name}`);
  });
  log('China raids Taiwan\'s air bases:', raided.join('; '));
  assert(raided.length > 0, 'China\'s will raids Taiwan\'s air bases in its first week of war');
  await game(() => window.game.zoomToPoint(120.6, 23.8, 70));
  await page.waitForTimeout(200);
  const marks = await game(() => window.game.raids());
  log('raid marks:', JSON.stringify(marks.map((m) => ({ targets: m.targets, wings: m.wings }))));
  assert(marks.some((m) => m.targets.length > 0), 'the raids show as marks on Taiwan');
  await shot('air-base-raids');

  const landed = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, twn = sim.player;
    const main = new Set([g.capital[twn]]);
    for (const x of main) for (const l of g.links) if (l.kind === 'land' && (l.a === x || l.b === x)) main.add(l.a === x ? l.b : l.a);
    let most = 0, where = '';
    for (let d = 0; d < 110 && most < 20000; d++) {
      window.game.advance(1);
      for (const r of main) { const n = window.game.truth(g.regions[r].name, 'CHN', 0); if (n > most) { most = n; where = g.regions[r].name; } }
    }
    return { day: s.day, most: Math.round(most), where };
  });
  log('landing on Taiwan:', JSON.stringify(landed));
  assert(landed.most >= 20000, 'China lands at least 20k troops on Taiwan itself within the first spring');
  await game((n) => window.game.zoomTo(n, 110), landed.where);
  await page.waitForTimeout(200);
  await shot('landing-in-strength');
  log('told:', (await game(() => window.game.heard().join('\n'))).replace(/\n/g, ' | '));
};
