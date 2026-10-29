// play=TWN. China's own war to take Taiwan, seen from Taiwan: Taiwan strikes Quanzhou, and China's
// will answers. Within its first review China's wings raid Taiwan's air bases (raid marks on them);
// over the winter it gathers troops and ferries at its staging port; and when the crossing window
// opens in April it lands in strength on Taiwan itself, not on an island off the coast. Its emptied
// lift then sails home and carries later waves across, the requisitioned ferries among them.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const started = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, twn = sim.player, O = g.owners.length;
    const from = g.regions.find((r) => s.holder[r.id] === twn && window.game.truth(r.name, 'TWN', 2) > 0).id;
    const quanzhou = g.regions.find((r) => r.name === 'Quanzhou').id;
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: sim.pick(twn, from, 'air'), to: quanzhou } });
    window.game.advance(8);
    return { ok: res.ok, war: s.stance[g.owners.findIndex((o) => o.iso === 'CHN') * O + twn] === 1 };
  });
  log('strike and war:', JSON.stringify(started));
  assert(started.ok && started.war, 'Taiwan strikes Quanzhou and China is at war with it');
  const raided = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, chn = g.owners.findIndex((o) => o.iso === 'CHN');
    return sim.intents.filter((i) => i.owner === chn && i.verb === 'fly' && i.origin === 'habit' && i.site >= 0 && g.sites[i.site].kind === 'airbase').map((i) => `${g.regions[i.path[0]].name} -> ${g.regions[i.path[1]].name}`);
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

  const watch = (days, stopHomeward) => game(({ days, stopHomeward }) => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, f = s.forms, twn = sim.player, chn = g.owners.findIndex((o) => o.iso === 'CHN');
    const home = g.regions.filter((r) => r.kind === 'land' && g.homeOwner[r.id] === twn).map((r) => r.name);
    let most = 0;
    for (let d = 0; d < days; d++) {
      window.game.advance(1);
      most = Math.max(most, home.reduce((a, n) => a + window.game.truth(n, 'CHN', 0), 0));
      if (!stopHomeward) continue;
      const it = sim.intents.find((x) => x.owner === chn && x.origin === 'posture' && x.verb === 'move' && x.status === 'moving' && x.carry[0] < 1 && x.carry[1] > 0 && g.homeOwner[x.path[x.path.length - 1]] === chn);
      const i = it && it.forms.find((k) => g.regions[f.region[k]].kind === 'sea');
      if (i !== undefined) return { day: s.day, most, homeward: { at: g.regions[f.region[i]].name, to: g.regions[it.path[it.path.length - 1]].name } };
    }
    return { day: s.day, most, homeward: null };
  }, { days, stopHomeward });
  const sail = await watch(30, true);
  log('lift sailing home:', JSON.stringify(sail));
  assert(sail.homeward, 'an emptied landing fleet sails home to fetch the next wave within 30 days of the first');
  await game((n) => window.game.zoomTo(n, 110), sail.homeward.at);
  await page.waitForTimeout(200);
  await shot('lift-sails-home');
  const later = await watch(45 - (sail.day - landed.day), false);
  const most = Math.max(sail.most, later.most);
  log('after the first wave:', JSON.stringify({ first: landed.most, most, day: later.day }));
  assert(most > landed.most + 10000, 'later waves cross: more than 10k more Chinese troops on Taiwan within 45 days of the first wave');
  const heard = await game(() => window.game.heard());
  log('told (last 12):', heard.slice(-12).join(' | '));
  assert(heard.some((x) => /China requisitions its civilian ferries at Fuzhou for the war: 30k troop berths join its lift/.test(x)), 'the chronicle tells Taiwan China requisitioned its ferries');
  await game(() => window.game.zoomToPoint(120.3, 24.0, 140));
  await page.waitForTimeout(200);
  await shot('second-waves');
};
