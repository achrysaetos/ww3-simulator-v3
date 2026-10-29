// Run with play=TWN. Every token of the player's carries its posture as a mark on its top right
// corner. At peace they all hold, stay in port or defend. China lands 3,000 troops at empty Keelung;
// one click on the mark of the army token next to it switches it to counter, and next day its
// counter-attack goes in as a posture order (one hop, so it is ashore in a day). More Chinese troops
// land, one click on a fighter wing's mark puts it on support, and it strikes the battle at Keelung;
// another click takes it back to defend and the strike ends.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  const settle = () => page.waitForTimeout(700);
  const own = () => game(() => window.game.badges().filter((b) => b.owner === 'TWN' && b.forms > 0));
  const toasts = () => page.locator('#toasts').innerText();

  await game(() => window.game.zoomTo('Keelung', 260));
  await settle();
  const peace = await own();
  log('own tokens at peace', JSON.stringify(peace.map((b) => [b.name, b.arm, b.posture])));
  assert(peace.length > 3, 'several of Taiwan\'s tokens are on screen');
  assert(peace.every((b) => ['hold', 'port', 'defend'].includes(b.posture)), 'at peace every token is on its default posture');
  await shot('peace-postures');

  await game(() => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length;
    const iso = (c) => g.owners.findIndex((o) => o.iso === c), chn = iso('CHN'), twn = iso('TWN');
    s.stance[chn * O + twn] = s.stance[twn * O + chn] = 1;
    s.commit[chn * O + twn] = s.commit[twn * O + chn] = 2;
    window.game.plant('Keelung', 'CHN', 0, 3000);
  });
  await game(() => window.game.advance(1));
  await settle();
  const before = await game(() => window.game.sim.intents.filter((i) => i.owner === window.game.sim.player).length);
  assert.strictEqual(before, 0, 'on default postures Taiwan gives no orders of its own at war');

  const army = (await own()).find((b) => b.arm === 'army' && b.regions.includes('New Taipei') && b.mark);
  assert(army, 'an army token stands in New Taipei, next to Keelung');
  await mouse.click(army.mark);
  await settle();
  const switched = (await own()).find((b) => b.name === army.name && b.arm === 'army');
  log('after one click on', army.name, switched.posture, '| toast:', (await toasts()).split('\n').pop());
  assert.strictEqual(switched.posture, 'counter', 'one click on the mark switches the token to counter');
  assert((await toasts()).includes('on counter'), 'a toast says what counter does');
  await shot('counter-set');

  await game(() => window.game.advance(1));
  await settle();
  const counter = await game(() => {
    const sim = window.game.sim, g = sim.world.geo;
    return sim.intents.filter((i) => i.owner === sim.player).map((i) => ({ origin: i.origin, verb: i.verb, from: g.regions[i.path[0]].name, to: g.regions[i.path[i.path.length - 1]].name, status: i.status }));
  });
  log('Taiwan\'s orders', JSON.stringify(counter));
  assert(counter.some((i) => i.origin === 'posture' && i.to === 'Keelung'), 'the counter posture gives an order on Keelung');
  assert(counter.every((i) => i.origin === 'posture'), 'every order of Taiwan\'s came from a posture');
  await shot('counter-order');

  // More Chinese troops come ashore, so the fight at Keelung goes on.
  await game(() => window.game.plant('Keelung', 'CHN', 0, 12000));
  await game(() => window.game.advance(1));
  await game(() => window.game.zoomTo('Taipei', 420));
  await settle();
  await shot('marks-close');
  await game(() => window.game.zoomTo('Keelung', 260));
  await settle();
  const wing = (await own()).find((b) => b.arm === 'air' && /Tactical Fighter Wing/.test(b.name) && b.mark);
  assert(wing, 'an air wing token is on screen');
  await mouse.click(wing.mark);
  await settle();
  assert.strictEqual((await own()).find((b) => b.name === wing.name && b.arm === 'air').posture, 'support', 'one click puts the wing on support');
  await game(() => window.game.advance(1));
  await settle();
  const strikes = await game(() => window.game.sim.intents.filter((i) => i.owner === window.game.sim.player && i.verb === 'strike' && i.status === 'striking').map((i) => ({ origin: i.origin, to: window.game.sim.world.geo.regions[i.path[1]].name })));
  log('wing on support', wing.name, JSON.stringify(strikes), 'raids', JSON.stringify(await game(() => window.game.raids())));
  await shot('support-strike');

  await mouse.click((await own()).find((b) => b.name === wing.name && b.arm === 'air').mark);
  await settle();
  const left = await game(() => window.game.sim.intents.filter((i) => i.owner === window.game.sim.player && i.verb === 'strike' && i.status === 'striking').length);
  log('strikes left after the wing goes back to defend', left);
  assert(strikes.some((x) => x.origin === 'posture' && x.to === 'Keelung'), 'the wing on support strikes the battle at Keelung, as a posture order');
  assert.strictEqual(left, 0, 'back on defend, the wing strikes nothing');
  await shot('defend-again');
};
