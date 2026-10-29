// Losses go home, people leave (play=CHN). China lands the Quanzhou army on a Kinmen reinforced to 30k
// and Taiwan's wings strike Quanzhou. Once the landing is beaten off, Quanzhou carries a black ribbon,
// "Quanzhou mourns N", with N the people the brigades from there lost; Jinhu mourns its defenders, as
// China knows them from the fight. While the strikes go on, a file of dots walks out of the district with
// "about N a day leaving Xiamen" at its source. A landing brigade's card reads "home Quanzhou · N lost".
// The strait view stays within the label budget.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const marks = () => game(() => window.game.marks());
  const view = async (lon, lat, k) => {
    await game(([a, b, c]) => window.game.zoomToPoint(a, b, c), [lon, lat, k]);
    await page.mouse.move(5, 895);
    await page.waitForTimeout(400);
  };

  await view(118.4, 24.6, 200);
  const peace = (await marks()).filter((m) => m.kind === 'mourning' || m.kind === 'flight');
  assert.deepStrictEqual(peace, [], 'peace mourns nobody and nobody flees');

  await game(() => window.game.plant('Jinhu', 'TWN', 0, 30000));
  const orders = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state;
    const chn = g.owners.findIndex((o) => o.iso === 'CHN'), twn = g.owners.findIndex((o) => o.iso === 'TWN');
    const region = (name) => g.regions.find((x) => x.name === name).id;
    const landing = sim.order({ owner: chn, origin: 'will', act: { verb: 'take', forms: sim.pick(chn, region('Quanzhou'), 'landing'), to: region('Jinhu') } });
    const from = g.regions.filter((r) => s.holder[r.id] === twn && sim.pick(twn, r.id, 'air').length);
    const raids = from.map((r) => sim.order({ owner: twn, origin: 'will', act: { verb: 'fly', forms: sim.pick(twn, r.id, 'air'), to: region('Quanzhou') } }).ok);
    return { landing: landing.ok, raids: raids.filter(Boolean).length };
  });
  log('orders', JSON.stringify(orders));
  assert(orders.landing && orders.raids > 0, 'China lands on Kinmen and Taiwan strikes Quanzhou');

  const ended = () => game(() => { const s = window.game.sim, g = s.world.geo, r = g.regions.find((x) => x.name === 'Jinhu').id; const b = s.world.state.battles.filter((x) => x.region === r && x.ended >= 0).pop(); return b ? { lost: b.lost.map(Math.round), sides: b.sides.map((o) => g.owners[o].iso) } : null; });
  for (let d = 0; d < 40 && !(await ended()); d++) await game(() => window.game.advance(1));
  const battle = await ended();
  log('Jinhu battle', JSON.stringify(battle));
  assert(battle, 'the landing was fought out');
  const chinaLost = battle.lost[battle.sides.indexOf('CHN')];

  await view(118.45, 24.6, 220);
  const now = await marks();
  log('marks:', JSON.stringify(now.filter((m) => m.kind === 'mourning' || m.kind === 'flight').map((m) => `${m.kind}@${m.region}: ${m.text}`)));
  const quanzhou = now.find((m) => m.kind === 'mourning' && m.region === 'Quanzhou');
  assert(quanzhou && /^Quanzhou mourns [\d,]+k?$/.test(quanzhou.text), 'Quanzhou carries its mourning tally');
  const n = Number(quanzhou.text.match(/([\d,]+)(k?)$/)[1].replace(/,/g, '')) * (quanzhou.text.endsWith('k') ? 1000 : 1);
  assert(n >= chinaLost * 0.95, `the tally (${n}) counts at least the battle's Chinese losses (${chinaLost})`);
  assert(now.some((m) => m.kind === 'mourning' && m.region === 'Jinhu'), 'Jinhu mourns its defenders, as China knows them');
  const stream = now.filter((m) => m.kind === 'flight' && m.region === 'Quanzhou');
  assert(stream.length >= 1 && /^about [\d,]+ a day leaving Xiamen$/.test(stream[0].text), 'people walk out of Quanzhou, counted at Xiamen');
  const labels = await game(() => window.game.labels());
  log('labels', labels.names.length, 'of', labels.budget);
  assert(labels.names.length <= labels.budget, 'the strait view keeps its label budget');
  await shot('quanzhou-mourns-xiamen-leaves');

  await view(118.6, 24.85, 320);
  await shot('xiamen-stream-close');

  const badge = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'army' && /Marine|73rd GA Artillery/.test(b.name));
  log('landing tokens:', JSON.stringify(badge.map((b) => `${b.name} at ${b.regions.join('/')}`)));
  let card = '';
  for (const b of badge) {
    await page.mouse.click(b.x, b.y);
    await page.waitForTimeout(200);
    card = await game(() => window.game.panelText());
    if (/home Quanzhou · [\d,.]+k? lost/.test(card)) break;
  }
  log('card:', card.replace(/\n+/g, ' | '));
  assert(/home Quanzhou · [\d,.]+k? lost/.test(card), 'a landing brigade\'s card reads its home and its losses');
  await shot('card-home-lost');
};
