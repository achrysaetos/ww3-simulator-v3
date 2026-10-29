// play=KOR. North Korea's army crosses into Suwon (planted through the hook; drag-order.cjs drives a
// take). The clock drops to a day a second, and a battle card opens under the aim strip: where, which
// day, each side's troops and a bar of strength, the odds in words, the last moment. Commit reserve
// sends the troops of the quiet districts next to it; Pull back falls back to the safest district.
// When it ends, a formation that fought carries a history line on its card.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await game(() => {
    const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length;
    const iso = (c) => g.owners.findIndex((o) => o.iso === c), kor = iso('KOR'), prk = iso('PRK');
    s.stance[kor * O + prk] = s.stance[prk * O + kor] = 1;
    window.game.plant('Suwon', 'PRK', 0, 250000);
  });
  await page.click('#bar button[data-speed="7"]');
  await game(() => window.game.advance(1));
  await page.waitForTimeout(300);
  assert(await page.locator('#battles').isVisible(), 'a battle card opens');
  const card = await page.locator('#battles .battle').first().innerText();
  log('card:', card.replace(/\n+/g, ' | '));
  assert(/Suwon/.test(card) && /Battle · day/i.test(card), 'it names the place and the day');
  assert(/Odds (even|\d+ to \d+ (in your favour|against you)|more than 5 to 1)/.test(card), 'the odds are said in words');
  assert(await page.locator('#battles .kitrow span[title="tanks"] svg.kit').count() >= 1, 'the card shows the tanks in the fight as silhouettes with counts');
  assert(/South Korea [\d.,]+k?/.test(card) && /[\d.,]+k? North Korea/.test(card), 'each side\'s troops are counted');
  const speed = await page.locator('#bar button.on[data-speed]').getAttribute('data-speed');
  log('speed after the battle began:', speed);
  assert.equal(speed, '1', 'the clock slows to a day a second');
  await page.locator('#battles button.v').first().click();
  await page.waitForTimeout(200);
  const centre = await game(() => window.game.screenPoint('Suwon'));
  log('Suwon on screen at', centre.map(Math.round).join(','));
  assert(centre[0] > 300 && centre[0] < 800 && centre[1] > 250 && centre[1] < 650, 'pressing the name brings the battle to the middle of the open map');
  await shot('battle-card');

  const commit = page.locator('#battles button[data-commit]').first();
  assert(!(await commit.isDisabled()), 'reserves are at hand');
  await page.click('#bar button[data-speed="0"]');
  const [, n, per] = /Commit reserve · ([\d.,]+)(k|m)?/.exec(await commit.innerText());
  const promised = Number(n.replace(/,/g, '')) * (per === 'k' ? 1e3 : per === 'm' ? 1e6 : 1);
  await commit.click();
  await page.waitForTimeout(150);
  const orders = await game(() => window.game.sim.intents.filter((i) => i.origin === 'will' && i.status === 'moving').map((i) => ({ from: window.game.sim.world.geo.regions[i.path[0]].name, troops: i.carry[0], to: window.game.sim.world.geo.regions[i.path[i.path.length - 1]].name })));
  const sent = orders.reduce((a, o) => a + o.troops, 0);
  log('reserves sent:', JSON.stringify(orders), 'total', Math.round(sent), 'promised', promised);
  assert(orders.length >= 1 && orders.every((o) => o.to === 'Suwon' && o.from !== 'Suwon'), 'commit reserve sends troops from the districts next to it');
  assert(Math.abs(sent - promised) <= 0.05 * promised + 500, 'it sends the reserve the button counts');
  await page.click('#bar button[data-speed="1"]');
  const troops = () => game(() => window.game.truth('Suwon', 'KOR'));
  const before = await troops();
  await game(() => window.game.advance(3));
  const after = await troops();
  log(`South Korean troops in Suwon: ${Math.round(before)} -> ${Math.round(after)} after 3 days`);
  assert(after > before * 0.95, 'the reserves arrive and make up the losses');
  await shot('reserves');

  let ended = null;
  for (let d = 0; d < 120 && !ended; d += 5) {
    await game(() => window.game.advance(5));
    ended = await game(() => { const b = window.game.sim.world.state.battles.find((x) => window.game.sim.world.geo.regions[x.region].name === 'Suwon'); return b && b.ended >= 0 ? { outcome: b.outcome, days: b.ended - b.started, beats: b.beats.map((x) => x.kind) } : null; });
  }
  log('battle:', JSON.stringify(ended));
  assert(ended, 'the battle ends');
  const vet = await game(() => {
    const s = window.game.sim.world.state, f = s.forms;
    const b = s.battles.find((x) => window.game.sim.world.geo.regions[x.region].name === 'Suwon');
    for (let k = 0; k < b.forms.length; k += 2) { const i = b.forms[k]; if (f.alive[i] && f.gen[i] === b.forms[k + 1] && f.owner[i] === window.game.sim.player && f.arm[i] === 0) return { name: window.game.formationName(i), region: window.game.sim.world.geo.regions[f.region[i]].name }; }
    return null;
  });
  log('a South Korean formation that fought:', JSON.stringify(vet));
  assert(vet, 'a South Korean formation lived through it');
  await game((r) => window.game.zoomTo(r, 300), vet.region);
  await page.waitForTimeout(300);
  const token = (await game(() => window.game.badges())).find((b) => b.owner === 'KOR' && b.name === vet.name) ?? (await game(() => window.game.badges())).find((b) => b.owner === 'KOR' && b.regions.includes(vet.region) && b.arm === 'army');
  await page.mouse.click(token.x, token.y);
  await page.waitForTimeout(200);
  if (token.name !== vet.name) await page.locator(`#panel .row[data-form]`, { hasText: vet.name }).first().click();
  await page.waitForTimeout(200);
  const unit = await game(() => window.game.panelText());
  log('card:', unit.replace(/\n+/g, ' | '));
  assert(/days in battle/.test(unit), 'the card counts its days in battle');
  assert(/(Held|Lost|Took|Beaten off at) Suwon/.test(unit), 'the card carries the battle as a history line');
  await shot('history');
};
