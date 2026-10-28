// Run with play=PRK. North Korea knows South Korea's interior only from open sources taken as play begins.
// A South Korean army leaves a coastal district; the player still sees it there, aged, until a North
// Korean fleet sails off that coast and its look shows the district empty.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  // A day's looks first, so districts North Korea watches show as such.
  await game(() => window.game.advance(1));
  const setup = await game(() => {
    const G = window.game, w = G.sim.world, g = w.geo, s = w.state;
    const kor = g.owners.findIndex((o) => o.iso === 'KOR');
    const troopsAt = (r) => G.truth(g.regions[r].name, 'KOR');
    const near = (r) => g.links.map((l) => (l.a === r ? l.b : l.b === r ? l.a : -1)).filter((v) => v >= 0);
    const far = g.regions.filter((r) => r.kind === 'land' && s.holder[r.id] === kor && troopsAt(r.id) > 5000 && G.look(r.name).how === 1)
      .sort((a, b) => troopsAt(b.id) - troopsAt(a.id));
    for (const r of far) {
      const to = near(r.id).find((v) => s.holder[v] === kor && g.regions[v].kind === 'land');
      const sea = near(r.id).find((v) => g.regions[v].kind === 'sea');
      if (to !== undefined && sea !== undefined) return { from: r.name, to: g.regions[to].name, sea: g.regions[sea].name, troops: troopsAt(r.id), look: G.look(r.name) };
    }
    return null;
  });
  assert(setup, 'a South Korean army stands on a coast North Korea knows only from open sources');
  log('army', setup);
  const ordered = await game(({ from, to }) => {
    const G = window.game, g = G.sim.world.geo, kor = g.owners.findIndex((o) => o.iso === 'KOR');
    return G.sim.order({ owner: kor, origin: 'will', act: { verb: 'move', forms: G.sim.pick(kor, G.regionId(from), 'army'), to: G.regionId(to) } });
  }, setup);
  assert(ordered.ok, 'the South Korean army is ordered out (an engine shortcut: the player cannot order another nation)');
  const truthAt = (name) => game((n) => window.game.truth(n, 'KOR'), name);
  let days = 0;
  while ((await truthAt(setup.from)) >= 1 && days < 10) { await game(() => window.game.advance(1)); days++; }
  const look = await game((n) => window.game.look(n), setup.from);
  log(`after ${days} days (advance): troops really in ${setup.from}: ${Math.round(await truthAt(setup.from))}; last look ${look.age} days ago, how ${look.how}`);
  assert(look.age >= 1 && look.how === 1, 'the army left after the open-source look');
  await game((n) => window.game.zoomTo(n, 160), setup.from);
  await page.waitForTimeout(150);
  await mouse.click(await game((n) => window.game.groundPoint(n), setup.from));
  const stale = await game(() => window.game.panelText());
  log('panel:', stale.replace(/\n/g, ' | '));
  assert(/South Korea forces\s+about [\d.,]+k? troops/.test(stale), 'the panel still shows the South Korean army where it was last seen');
  assert(new RegExp(`Last look\\s+open sources, ${look.age === 1 ? 'yesterday' : `${look.age} days ago`}`).test(stale), 'the panel says how old the sighting is');
  const badge = (await game(() => window.game.badges())).find((b) => b.owner === 'KOR' && b.arm === 'army' && b.regions.includes(setup.from));
  log('badge drawn where the army was:', badge);
  assert(badge && badge.age >= 1, 'a faded badge still stands where the army was last seen');
  await shot('stale');
  const sailed = await game((sea) => {
    const G = window.game, g = G.sim.world.geo;
    const fleet = g.regions.filter((r) => G.truth(r.name, 'PRK', 1) > 0).sort((a, b) => G.truth(b.name, 'PRK', 1) - G.truth(a.name, 'PRK', 1))[0];
    if (!fleet) return null;
    G.order('move', fleet.name, sea, 'fleet');
    const prk = g.owners.findIndex((o) => o.iso === 'PRK');
    return { from: fleet.name, sailing: G.sim.intents.filter((it) => it.owner === prk && it.verb === 'move').length };
  }, setup.sea);
  log('North Korean fleet sails (order shortcut):', sailed);
  assert(sailed && sailed.sailing > 0, 'a North Korean fleet sails off the coast');
  let more = 0;
  while ((await game((n) => window.game.look(n).how, setup.from)) !== 3 && more < 60) { await game(() => window.game.advance(1)); more++; }
  await mouse.click(await game((n) => window.game.groundPoint(n), setup.from));
  const fresh = await game(() => window.game.panelText());
  log(`after ${more} more days (advance), the fleet's look:`, fresh.replace(/\n/g, ' | '));
  assert(/Last look\s+seen today/.test(fresh) && !/South Korea forces\s+about [\d.,]+k? troops/.test(fresh), 'the fleet\'s look shows the army gone');
  await shot('seen-again');
};
