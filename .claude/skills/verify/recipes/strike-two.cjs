// play=CHN. At war over Taiwan with the clock running, drag one air wing onto the Yong-An LNG terminal
// at scale 150, then the same wing onto the Mailiao refinery. Each drop is said on the tag; the second says the
// wing left the first target, and what is said stays on the tag. Then half the wing goes back to
// the terminal (key 5 while dragging, clock paused) and both strikes fly. Each strike names the wings of
// the dragged badge only, so Zhangpingxian's army aviation brigade, a token of its own, stays home.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  // Setup by shortcut: the blockade's drags are proven in landing.cjs.
  await game(() => {
    const g = window.game.sim.world.geo, id = (n) => g.regions.find((r) => r.name === n).id;
    for (const p of ['Quanzhou', 'Shanghai', 'Guangzhou']) window.game.sim.order({ owner: window.game.sim.player, origin: 'will', act: { verb: 'blockade', forms: window.game.sim.pick(window.game.sim.player, id(p), 'fleet'), coast: id('Kaohsiung') } });
    window.game.advance(5);
  });
  await page.locator('button[data-speed="7"]').click();
  const strikeOn = async (name, key, wait = 3000) => {
    await game(() => window.game.zoomToPoint(120.0, 23.4, 150));
    await page.waitForTimeout(150);
    const target = (await game(() => window.game.places())).find((p) => p.name === name);
    assert(target, `${name} is drawn at scale 150`);
    // A wing worn below what this zoom draws has no badge: pressing its air base picks it up.
    const wing = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'air' && b.regions.includes('Quanzhou'))
      ?? (await game(() => window.game.places())).find((p) => p.kind === 'airbase' && p.region === 'Quanzhou');
    assert(wing, 'the Quanzhou air wing or its air base is in view');
    await page.mouse.move(wing.x, wing.y);
    await page.mouse.down();
    await page.mouse.move((wing.x + target.x) / 2, (wing.y + target.y) / 2, { steps: 6 });
    await page.mouse.move(target.x, target.y, { steps: 6 });
    if (key) await page.keyboard.press(key);
    await page.waitForTimeout(60);
    const tag = await game(() => window.game.tag());
    log(`${name} tag:`, tag);
    await shot(`tag-${name.replace(/\W/g, '')}`);
    await page.mouse.up();
    const now = (await game(() => window.game.heard().join('\n'))).split('\n');
    await page.waitForTimeout(wait);
    const later = (await game(() => window.game.heard().join('\n'))).split('\n');
    log('told at once:', now.join(' | '));
    log(`told ${wait} ms later:`, later.join(' | '));
    return { tag, told: now.find((t) => t.startsWith(`Air wings striking ${name}`)), later };
  };
  const strikes = () => game(() => window.game.sim.intents.filter((i) => i.verb === 'strike' && i.origin === 'will' && i.status === 'striking').map((i) => ({ site: i.site, planes: Math.round(i.carry[2]), wings: i.forms.map((k) => window.game.formationName(k)) })));

  const lng = await strikeOn('Yong-An LNG terminal');
  assert(/^Strike Yong-An LNG terminal · all [\d.,]+k? air crews$/.test(lng.tag), 'the tag names the terminal');
  assert.strictEqual(lng.told, 'Air wings striking Yong-An LNG terminal every day.', 'the strike on the terminal is told');
  assert(lng.later.includes(lng.told), 'the order told is still showing 3 s later');
  const first = await strikes();
  log('strikes', JSON.stringify(first));
  const base = await game(() => {
    const sim = window.game.sim, f = sim.world.state.forms, r = window.game.regionId('Zhangpingxian');
    return [...Array(f.alive.length).keys()].filter((i) => f.alive[i] && f.owner[i] === sim.player && f.arm[i] === 2 && f.region[i] === r).map((i) => window.game.formationName(i));
  });
  log('wings at Zhangpingxian:', base.join(', '));
  const flown = first.flatMap((s) => s.wings);
  assert(first.every((s) => s.wings.length) && base.length > 1 && base.some((n) => !flown.includes(n)), 'each strike names its wings, and a base holding two strikes with the dragged one only');

  const refinery = await strikeOn('Mailiao Refinery', null, 1000);
  assert.strictEqual(refinery.told, 'Air wings striking Mailiao Refinery every day: redirected from Yong-An LNG terminal.', 'the second strike says the wing left the terminal');
  const after = await strikes();
  log('strikes', JSON.stringify(after));
  const sites = await game(() => window.game.places().filter((p) => ['Yong-An LNG terminal', 'Mailiao Refinery'].includes(p.name)).map((p) => [p.name, p.siteId]));
  const id = Object.fromEntries(sites);
  assert(after.every((s) => s.site === id['Mailiao Refinery']), 'only the refinery is struck now');

  // Paused, so the wing's losses in the war do not shrink it out of view.
  await page.locator('button[data-speed="0"]').click();
  const half = await strikeOn('Yong-An LNG terminal', '5', 0);
  assert(/^Strike Yong-An LNG terminal · 50%, [\d.,]+k? air crews$/.test(half.tag), 'key 5 sends half the wing');
  assert.strictEqual(half.told, 'Air wings striking Yong-An LNG terminal every day.', 'a half wing redirects nothing');
  const both = await strikes();
  log('strikes', JSON.stringify(both));
  assert(both.some((s) => s.site === id['Mailiao Refinery']) && both.some((s) => s.site === id['Yong-An LNG terminal']), 'both strikes fly');
  await game(() => window.game.advance(10));
  await game(() => window.game.zoomToPoint(120.0, 23.4, 150));
  await page.waitForTimeout(150);
  const struck = await game(() => window.game.places().filter((p) => ['Yong-An LNG terminal', 'Mailiao Refinery'].includes(p.name)).map((p) => [p.name, p.condition]));
  log('conditions', JSON.stringify(struck));
  assert(struck.length === 2 && struck.every(([, c]) => c < 1), 'both strikes took effect: China sees both sites damaged');
  await shot('after');
};
