// Run with play=PRK. North Korea sees the south only through Russian satellites every few days.
// A South Korean army leaves its district just after a pass; the player still sees it there, aged,
// until the next pass shows the district empty.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  // A day's looks first, so districts North Korea patrols show as such.
  await game(() => window.game.advance(1));
  const setup = await game(() => {
    const G = window.game, w = G.sim.world, g = w.geo, s = w.state;
    const kor = g.owners.findIndex((o) => o.iso === 'KOR');
    const troopsAt = (r) => G.truth(g.regions[r].name, 'KOR');
    const far = g.regions.filter((r) => r.kind === 'land' && s.holder[r.id] === kor && troopsAt(r.id) > 5000 && G.look(r.name).how <= 2)
      .sort((a, b) => troopsAt(b.id) - troopsAt(a.id));
    for (const r of far) {
      const to = g.links.map((l) => (l.a === r.id ? l.b : l.b === r.id ? l.a : -1)).find((v) => v >= 0 && s.holder[v] === kor && g.regions[v].kind === 'land');
      if (to !== undefined) return { from: r.name, to: g.regions[to].name, troops: troopsAt(r.id), look: G.look(r.name) };
    }
    return null;
  });
  assert(setup, 'a South Korean army stands where North Korea sees only from orbit');
  log('army', setup);
  let waited = 0;
  while ((await game((n) => window.game.look(n).age, setup.from)) > 0 && waited < 30) { await game(() => window.game.advance(1)); waited++; }
  log(`waited ${waited} days (advance) for a fresh pass over ${setup.from}`);
  const ordered = await game(({ from, to }) => {
    const G = window.game, g = G.sim.world.geo, kor = g.owners.findIndex((o) => o.iso === 'KOR');
    return G.sim.order({ owner: kor, origin: 'will', act: { verb: 'move', from: G.regionId(from), to: G.regionId(to), share: 1, arm: 'army' } });
  }, setup);
  assert(ordered.ok, 'the South Korean army is ordered out (an engine shortcut: the player cannot order another nation)');
  const truthAt = (name) => game((n) => window.game.truth(n, 'KOR'), name);
  let days = 0;
  while ((await truthAt(setup.from)) >= 1 && days < 10) { await game(() => window.game.advance(1)); days++; }
  const look = await game((n) => window.game.look(n), setup.from);
  log(`after ${days} days (advance): troops really in ${setup.from}: ${Math.round(await truthAt(setup.from))}; last look ${look.age} days ago, how ${look.how}`);
  assert(look.age >= 1, 'the army left after the last look');
  await game((n) => window.game.zoomTo(n, 160), setup.from);
  await page.waitForTimeout(150);
  await mouse.click(await game((n) => window.game.groundPoint(n), setup.from));
  const stale = await game(() => window.game.panelText());
  log('panel:', stale.replace(/\n/g, ' | '));
  assert(/South Korea forces\s+about [\d.,]+k? troops/.test(stale), 'the panel still shows the South Korean army where it was last seen');
  assert(new RegExp(`Last look\\s+seen ${look.age === 1 ? 'yesterday' : `${look.age} days ago`} from orbit`).test(stale), 'the panel says how old the sighting is');
  const badge = (await game(() => window.game.badges())).find((b) => b.owner === 'KOR' && b.arm === 'army' && b.regions.includes(setup.from));
  log('badge drawn where the army was:', badge);
  assert(badge && badge.age >= 1, 'a faded badge still stands where the army was last seen');
  await shot('stale');
  let more = 0;
  while ((await game((n) => window.game.look(n).age, setup.from)) > 0 && more < 30) { await game(() => window.game.advance(1)); more++; }
  await mouse.click(await game((n) => window.game.groundPoint(n), setup.from));
  const fresh = await game(() => window.game.panelText());
  log(`after ${more} more days (advance), a new pass:`, fresh.replace(/\n/g, ' | '));
  assert(!/South Korea forces/.test(fresh), 'the next pass shows the district empty');
  await shot('seen-again');
};
