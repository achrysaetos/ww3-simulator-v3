// play=CHN. Taiwan's Kinmen garrison is reinforced to about 29k (planted through the hook). Drag the
// Quanzhou army onto Jinhu: the battle card's Pull back says it re-embarks onto the ships off the
// beach; pressing it sails the troops home to Quanzhou with nobody left at sea. Then Kinmen is
// reinforced again and a second landing breaks: a toast says who went aboard to sail home and the
// order ends beaten off the beach. A third landing's ships are sent home once it is ashore: beaten,
// its troops surrender, and a toast names them.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const toasts = async () => (await page.locator('#toasts').innerText()).split('\n').filter(Boolean);
  const truth = (name) => game((n) => window.game.truth(n, 'CHN', 0), name);
  const stranded = () => game(() => {
    const g = window.game.sim.world.geo, f = window.game.sim.world.state.forms;
    let n = 0;
    for (let i = 0; i < f.alive.length; i++) {
      if (!f.alive[i] || f.arm[i] === 1 || g.regions[f.region[i]].kind !== 'sea') continue;
      const k = f.aboard[i];
      if (k < 0 || !f.alive[k] || f.region[k] !== f.region[i] || f.owner[k] !== f.owner[i]) n++;
    }
    return n;
  });
  const land = async (label, from = 'Quanzhou') => {
    await game((n) => window.game.zoomTo(n, 90), from);
    await page.waitForTimeout(150);
    const army = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes(from) && b.moving < 0);
    assert(army, `the ${from} army badge is in view`);
    const [x, y] = await game(() => window.game.screenPoint('Jinhu'));
    await page.mouse.move(army.x, army.y);
    await page.mouse.down();
    await page.mouse.move((army.x + x) / 2, (army.y + y) / 2, { steps: 6 });
    await page.mouse.move(x, y, { steps: 6 });
    await page.waitForTimeout(60);
    log(`${label} tag:`, await game(() => window.game.tag()));
    await page.mouse.up();
    if (await page.locator('#ring').isVisible()) await page.locator('#ring button.danger').click();
    log('toast:', (await toasts()).pop());
  };

  await game(() => window.game.plant('Jinhu', 'TWN', 0, 20000));
  await land('landing');
  await game(() => window.game.advance(2));
  await page.click('#bar button[data-speed="0"]');
  await page.waitForTimeout(300);
  const card = page.locator('#battles .battle', { hasText: 'Jinhu' }).first();
  assert(await card.isVisible(), 'the Jinhu battle card shows');
  log('card:', (await card.innerText()).replace(/\n+/g, ' | '));
  const pull = card.locator('button[data-pullback]');
  const title = await pull.getAttribute('title');
  log('Pull back title:', title);
  assert(!(await pull.isDisabled()) && /^Re-embark onto .+ and sail home$/.test(title), 'Pull back offers to re-embark onto the ships off the beach');
  await shot('card-before-pull-back');
  const before = { jinhu: await truth('Jinhu'), quanzhou: await truth('Quanzhou') };
  await pull.click();
  await page.waitForTimeout(150);
  const said = (await toasts()).pop();
  log('toast:', said);
  assert(/^Re-embarking at Jinhu onto .+, home to Quanzhou\.$/.test(said), 'the toast says who carries them and where');
  for (let d = 0; d < 3 && (await truth('Jinhu')) > 0; d++) {
    await game(() => window.game.advance(1));
    assert.strictEqual(await stranded(), 0, 'nobody stands at sea without a fleet');
  }
  const after = { jinhu: await truth('Jinhu'), quanzhou: await truth('Quanzhou') };
  log('Chinese troops before and after Pull back:', JSON.stringify(before), JSON.stringify(after));
  assert(after.jinhu < 1 && after.quanzhou > before.quanzhou + 0.5 * before.jinhu, 'they left the beach and are back at Quanzhou');
  await game(() => window.game.zoomTo('Jinhu', 120));
  await page.waitForTimeout(200);
  await shot('home-after-pull-back');

  // At most four toasts show at once, so every one is caught as it is added.
  await game(() => {
    window.toastsSeen = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) window.toastsSeen.push(n.textContent); }).observe(document.getElementById('toasts'), { childList: true });
  });
  await game(() => window.game.plant('Jinhu', 'TWN', 0, 40000));
  await land('second-landing');
  let seen = [];
  for (let d = 0; d < 10 && !seen.some((t) => /beaten off the beach/.test(t)); d++) {
    await game(() => window.game.advance(1));
    assert.strictEqual(await stranded(), 0, 'nobody stands at sea without a fleet');
    seen = await game(() => window.toastsSeen);
  }
  log('toasts:', seen.join(' || '));
  assert(seen.some((t) => /^Beaten at Jinhu, [\d.,]+k? of your troops went aboard .+ to sail home\.$/.test(t)), 'a toast says who went aboard');
  assert(seen.some((t) => /^The order to take Jinhu ended: beaten off the beach at Jinhu\.$/.test(t)), 'the order ends, beaten off the beach');
  await shot('beaten-off');

  // A third landing whose ships are sent home once the troops are ashore: beaten, they surrender.
  const homeward = () => game(() => window.game.sim.intents.filter((i) => i.origin === 'posture' && i.status === 'moving' && i.carry[0] > 0).length);
  await game(() => window.game.advance(1));
  const home = await game(() => { const sim = window.game.sim, it = sim.intents.filter((i) => i.origin === 'posture' && i.carry[0] > 0).pop(); return sim.world.geo.regions[it.path[it.path.length - 1]].name; });
  for (let d = 0; d < 8 && ((await homeward()) > 0 || (await truth(home)) < 1000); d++) await game(() => window.game.advance(1));
  log(`evacuees home at ${home}:`, Math.round(await truth(home)), 'day', await game(() => window.game.day()));
  await game(() => { window.toastsSeen = []; });
  await land('third-landing', home);
  for (let d = 0; d < 4 && (await truth('Jinhu')) < 1; d++) await game(() => window.game.advance(1));
  const zones = await game(() => {
    const sim = window.game.sim, f = sim.world.state.forms, it = sim.intents.filter((i) => i.verb === 'take' && i.origin === 'will' && i.status === 'moving').pop();
    return [...new Set(it.forms.filter((i) => f.arm[i] === 1).map((i) => sim.world.geo.regions[f.region[i]].name))];
  });
  log('the landing\'s fleets stand in', zones.join(', '), 'with', Math.round(await truth('Jinhu')), 'ashore; sent home (order shortcut, setup only)');
  for (const z of zones) await game((n) => window.game.order('move', n, 'Quanzhou', 'fleet'), z);
  seen = [];
  for (let d = 0; d < 10 && !seen.some((t) => /surrendered/.test(t)); d++) {
    await game(() => window.game.advance(1));
    assert.strictEqual(await stranded(), 0, 'nobody stands at sea without a fleet');
    seen = await game(() => window.toastsSeen);
  }
  log('toasts:', seen.join(' || '));
  assert(seen.some((t) => /^Your .+ surrendered at Jinhu: [\d.,]+k? taken prisoner by Taiwan, their kit abandoned\.$/.test(t)), 'a toast names who surrendered');
  await shot('surrendered');
};
