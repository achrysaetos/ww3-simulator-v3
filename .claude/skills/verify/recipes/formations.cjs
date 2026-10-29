// Close in, every force is a named formation on a framed token. Pressing one opens its card with its
// name, parent, kit, the days of food and fuel it carries and the rounds in its magazine, and a wing's
// card counts aircraft with its people apart; dragging it moves that formation, which arrives under its own name.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomToPoint(118.6, 24.75, 300));
  await page.waitForTimeout(300);
  const badges = await game(() => window.game.badges());
  const named = badges.filter((b) => b.owner === 'CHN' && b.arm === 'army' && b.forms === 1 && b.moving < 0 && /Brigade/.test(b.name));
  log(`${badges.length} marks, ${named.length} single Chinese brigades:`, named.map((b) => `${b.name} at ${b.regions[0]}`).join('; '));
  assert(named.length > 0, 'close in, Chinese brigades draw as their own named tokens');
  await shot('tokens');
  const pick = named.sort((a, b) => b.total - a.total)[0];
  await page.mouse.click(pick.x, pick.y);
  await page.waitForTimeout(200);
  const card = await game(() => window.game.panelText());
  log('card:', card.replace(/\n+/g, ' | '));
  assert(card.includes(pick.name), 'the card names the formation');
  assert(/X/.test(card.split('\n').slice(0, 3).join(' ')), 'the card shows its size mark');
  assert(/armour|guns|air defence/.test(card), 'the card lists its kit');
  assert(/Carries \d+ days of food and \d+ days of fuel in battle/.test(card), 'the card says how many days of food and fuel the formation carries');
  await shot('card');
  const launcher = named.find((b) => /Brigade \(Base \d+/.test(b.name));
  assert(launcher, 'a missile brigade draws as its own token');
  await page.mouse.click(launcher.x, launcher.y);
  await page.waitForTimeout(200);
  const rounds = await game(() => window.game.panelText());
  log('missile brigade card:', rounds.replace(/\n+/g, ' | '));
  assert(/\d[\d.,]*k? missiles/.test(rounds), 'a missile brigade\'s card counts the missiles in its magazine');
  await shot('rounds');
  const wing = badges.filter((b) => b.owner === 'CHN' && b.arm === 'air' && b.forms === 1 && b.moving < 0).sort((a, b) => b.total - a.total)[0];
  assert(wing, 'close in, a Chinese air wing draws as its own token');
  assert(wing.total > 10 && wing.total < 2000, `a wing's token counts aircraft, not people (${wing.total})`);
  await page.mouse.click(wing.x, wing.y);
  await page.waitForTimeout(200);
  const air = await game(() => window.game.panelText());
  log('wing card:', air.replace(/\n+/g, ' | '));
  assert(/\d[\d.,]*k?\s+aircraft/.test(air), 'the wing card counts its aircraft');
  assert(/people/.test(air), 'the wing card gives its people apart');
  await shot('wing');
  const from = pick.regions[0];
  const to = await game((r) => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, id = g.regions.find((x) => x.name === r).id;
    const next = g.links.filter((l) => l.kind === 'land' && (l.a === id || l.b === id)).map((l) => (l.a === id ? l.b : l.a)).find((o) => s.holder[o] === s.holder[id] && g.regions[o].kind === 'land');
    return g.regions[next].name;
  }, from);
  const target = await game((n) => window.game.screenPoint(n), to);
  log(`dragging ${pick.name} from ${from} to ${to}`);
  await mouse.drag([pick.x, pick.y], target);
  await page.waitForTimeout(200);
  const intents = await game(() => window.game.sim.intents.filter((i) => i.origin === 'will').map((i) => ({ status: i.status, forms: i.forms.length })));
  log('orders:', JSON.stringify(intents));
  assert(intents.length === 1 && intents[0].forms === 1, 'the drag sends that one formation');
  await game(() => window.game.advance(6));
  const where = await game((n) => {
    const g = window.game.sim.world.geo, f = window.game.sim.world.state.forms;
    for (let i = 0; i < f.alive.length; i++) if (f.alive[i] && window.game.formationName(i) === n) return g.regions[f.region[i]].name;
    return '';
  }, pick.name);
  log(`${pick.name} is at ${where} after 6 days (advanced through the hook)`);
  assert.equal(where, to, 'the formation arrived under its own name');
  await game(() => window.game.zoomToPoint(118.6, 24.75, 300));
  await page.waitForTimeout(300);
  await shot('arrived');
};
