// play=TWN. China's own war to take Taiwan, seen from Taiwan: Taiwan strikes Quanzhou, and China's
// will answers. On the war's first day its rocket forces fire on Taiwan's air bases (craters stay on
// them) and within its first review its wings raid them (raid marks); over the winter it gathers
// troops and ferries at its staging port; before its ships sail its wings cover the seas off the beach
// and the strait washes in China's ink; when the crossing window opens in April it lands in strength
// on Taiwan itself, not on an island off the coast. Its emptied lift then sails home and carries
// later waves across, the requisitioned ferries among them.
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
  const salvo = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, chn = g.owners.findIndex((o) => o.iso === 'CHN');
    const fired = sim.intents.filter((i) => i.owner === chn && i.verb === 'fly' && i.origin === 'habit' && i.site >= 0 && g.sites[i.site].kind === 'airbase' && s.forms.arm[i.forms[0]] === 0);
    return { first: Math.min(...fired.map((i) => i.issuedDay)), brigades: fired.length, bases: [...new Set(fired.map((i) => g.sites[i.site].name))], start: s.warStart[chn] };
  });
  log('China\'s opening salvo:', JSON.stringify(salvo));
  assert(salvo.brigades > 0 && salvo.first <= salvo.start + 1, 'China\'s rocket forces fire on Taiwan\'s air bases the day after the war begins');
  const craters = (await game(() => window.game.marks())).filter((m) => m.kind === 'crater');
  log('craters:', craters.length, [...new Set(craters.map((m) => m.site))].join(', '));
  assert(craters.length >= 3, 'craters sit on Taiwan\'s struck air bases');
  await game(() => window.game.zoomToPoint(120.6, 23.8, 120));
  await page.waitForTimeout(200);
  await shot('salvo-craters');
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

  const sky = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, twn = sim.player, chn = g.owners.findIndex((o) => o.iso === 'CHN');
    const main = new Set([g.capital[twn]]);
    for (const x of main) for (const l of g.links) if (l.kind === 'land' && (l.a === x || l.b === x)) main.add(l.a === x ? l.b : l.a);
    const sails = () => sim.intents.find((i) => i.owner === chn && i.verb === 'take' && i.origin === 'habit' && main.has(i.beach));
    while (s.day < 140 && !sails()) window.game.advance(1);
    const it = sails();
    if (!it) return null;
    const off = [];
    for (let k = g.adjStart[it.beach]; k < g.adjStart[it.beach + 1]; k++) { const l = g.links[g.adjLink[k]], z = l.a === it.beach ? l.b : l.a; if (g.regions[z].kind === 'sea') off.push(g.regions[z].name); }
    const covering = sim.intents.filter((i) => i.owner === chn && i.verb === 'fly' && i.status === 'flying' && off.includes(g.regions[i.path[1]].name)).length;
    return { day: s.day, beach: g.regions[it.beach].name, off, covering };
  });
  log('the landing sails:', JSON.stringify(sky));
  assert(sky && sky.covering > 0, 'China\'s wings cover the seas off the beach as its landing sails');
  await game((n) => window.game.zoomTo(n, 110), sky.beach);
  await page.waitForTimeout(300);
  const chinas = (await game(() => window.game.sky())).filter((x) => x.owner === 'CHN' && sky.off.includes(x.region));
  log('China\'s sky off the beach, as Taiwan sees it:', JSON.stringify(chinas));
  assert(chinas.length > 0, 'Taiwan sees China holding the air over a sea off the beach');
  await shot('sky-before-the-ships');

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
