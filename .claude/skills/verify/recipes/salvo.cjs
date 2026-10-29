// play=CHN. Drag the 614 Brigade (a DF-17 missile brigade at Sanming) onto Hsinchu Air Base: the tag
// says it fires its own missiles, the ring asks for the war, and no aircraft fly. Three days on the
// brigade carries fewer missiles, the hand's count falls, craters sit on the base and stay, its card
// shows it wrecked as seen, and the brigade's token reads its mission. Then Taiwan's own rocket force
// fires on a Chinese air base by the same order, and the cards of that base and of China's wing there
// say its wings fly fewer sorties.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => window.game.zoomToPoint(119.5, 26.5, 250));
  await page.waitForTimeout(200);
  const brigade = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.name.startsWith('614 Brigade'));
  const base = (await game(() => window.game.places())).find((p) => p.name === 'Hsinchu Air Base');
  assert(brigade && base && base.siteId >= 0, 'the 614 Brigade and Hsinchu Air Base are in view');
  const hand = async () => (await page.locator('#hand .hrow', { hasText: 'Missiles' }).innerText()).replace(/\n+/g, ' ');
  // The brigade's card counts the missiles it carries.
  const carried = async (b) => {
    await mouse.click([b.x, b.y]);
    await page.waitForTimeout(150);
    const m = /Carries .*?([\d,]+) missiles/.exec(await game(() => window.game.panelText()));
    return m ? Number(m[1].replace(/,/g, '')) : NaN;
  };
  const before = await carried(brigade);
  log('hand:', await hand(), '· the brigade carries', before);
  assert(before > 0, 'the brigade\'s card counts its missiles');

  await page.mouse.move(brigade.x, brigade.y);
  await page.mouse.down();
  await page.mouse.move((brigade.x + base.x) / 2, (brigade.y + base.y) / 2, { steps: 6 });
  await page.mouse.move(base.x, base.y, { steps: 6 });
  const tag = await game(() => window.game.tag());
  log('tag:', tag);
  assert(/^Fire on Hsinchu Air Base · \d+ missiles a day · means war$/.test(tag), 'the tag says the brigade fires its own missiles, in missiles a day');
  await shot('drag-tag');
  await page.mouse.up();
  const ring = await page.locator('#ring').innerText();
  assert(ring.includes('Fire on Hsinchu Air Base (war with Taiwan)'), 'the ring asks for the war');
  await page.locator('#ring button.danger').click();
  const told = (await game(() => window.game.heard().join('\n'))).split('\n').pop();
  log('told:', told);
  assert(told.startsWith('Rocket forces firing on Hsinchu Air Base every day'), 'what is told names the salvo');

  await game(() => window.game.advance(3));
  await game(() => window.game.zoomToPoint(119.5, 26.5, 250));
  await page.waitForTimeout(200);
  const after = await carried((await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.name.startsWith('614 Brigade')));
  await shot('brigade-card');
  const salvo = await game(() => window.game.sim.report().strikes.filter((x) => x.owner === window.game.sim.player).map((x) => ({ planes: x.planes, lost: x.byFighters + x.byLaunchers, caught: x.caught })));
  log('hand:', await hand(), '· the brigade carries', after, '· today\'s salvo', JSON.stringify(salvo));
  assert(after < before, 'the brigade\'s missiles fell');
  assert(salvo.length === 1 && salvo[0].planes === 0 && salvo[0].lost === 0, 'the salvo flies no aircraft and loses none');
  const mission = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.name.startsWith('614 Brigade'));
  log('token mission:', mission && mission.mission);
  assert(mission && mission.mission === 'firing on Hsinchu Air Base', 'the brigade\'s token says what it fires on');

  await game(() => window.game.zoomToPoint(120.93, 24.82, 300));
  await page.waitForTimeout(250);
  const craters = (await game(() => window.game.marks())).filter((m) => m.kind === 'crater' && m.site === 'Hsinchu Air Base');
  log('craters:', JSON.stringify(craters));
  assert.strictEqual(craters.length, 1, 'Hsinchu Air Base carries craters');
  await shot('craters');
  const at = (await game(() => window.game.places())).find((p) => p.name === 'Hsinchu Air Base');
  await mouse.click([at.x, at.y]);
  await page.waitForTimeout(200);
  const card = await game(() => window.game.panelText());
  const cond = /Condition\s*\n?\s*about (\d+)%, seen today by its strikes/.exec(card);
  log('base card:', cond && cond[0].replace(/\n/g, ' '));
  assert(cond && Number(cond[1]) < 60, 'the base\'s card shows it wrecked, as China\'s strikes saw it');
  await shot('base-card');

  await game(() => window.game.advance(10));
  const kept = (await game(() => window.game.marks())).filter((m) => m.kind === 'crater' && m.site === 'Hsinchu Air Base');
  assert.strictEqual(kept.length, 1, 'the craters stay ten days on, until the base is repaired');

  // Taiwan's rocket force fires on a Chinese air base where a wing stands, by the same order the player gives.
  const fired = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, f = s.forms, twn = g.owners.findIndex((o) => o.iso === 'TWN');
    const group = [...f.alive.keys()].find((i) => f.alive[i] && window.game.formationName(i).startsWith('Strategic Strike Group'));
    const wing = [...f.alive.keys()].filter((i) => f.alive[i] && f.owner[i] === sim.player && f.arm[i] === 2 && g.sites.some((x) => x.kind === 'airbase' && x.index >= 0 && x.region === f.region[i]))
      .sort((a, b) => Math.hypot(g.regions[f.region[a]].lon - 120.9, g.regions[f.region[a]].lat - 24.8) - Math.hypot(g.regions[f.region[b]].lon - 120.9, g.regions[f.region[b]].lat - 24.8))[0];
    const r = f.region[wing], site = g.sites.find((x) => x.kind === 'airbase' && x.index >= 0 && x.region === r);
    const res = sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: [{ slot: group, gen: f.gen[group] }], to: r, site: site.id } });
    return { ok: res.ok, reason: res.reason, region: g.regions[r].name, site: site.name };
  });
  log('Taiwan fires on', JSON.stringify(fired));
  assert(fired.ok, 'Taiwan\'s strike group takes the same order');
  await game(() => window.game.advance(2));
  await game((name) => window.game.zoomTo(name, 300), fired.region);
  await page.waitForTimeout(250);
  const own = (await game(() => window.game.places())).find((p) => p.name === fired.site);
  await mouse.click([own.x, own.y]);
  await page.waitForTimeout(200);
  const fly = /Air wings there fly (\d+)% of their sorties now/.exec(await game(() => window.game.panelText()));
  log('own base card:', fly && fly[0]);
  assert(fly && Number(fly[1]) < 100, 'the struck base\'s card says its wings fly fewer sorties');
  const wing = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'air' && b.regions.includes(fired.region));
  assert(wing, 'China\'s wing at the struck base is in view');
  await mouse.click([wing.x, wing.y]);
  await page.waitForTimeout(200);
  const wingCard = await game(() => window.game.panelText());
  const line = new RegExp(`(\\d+)%\\s*\\n?\\s*sorties, ${fired.region}'s runways cratered`).exec(wingCard);
  log('wing card:', line && line[0].replace(/\n/g, ' '));
  assert(line && Number(line[1]) < 100, 'the wing\'s card tells its cratered runways');
  await shot('wing-card');
};
