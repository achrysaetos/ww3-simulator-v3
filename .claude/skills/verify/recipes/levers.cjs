// play=TWN. Four levers, each from the ring. A look: 120k Chinese troops gather unseen at
// Zhangpingxian, beyond what Taiwan watches; a wing dragged there offers "Look over Zhangpingxian (not
// war)", and the next day a bracket in China's ink rings it, counted within 5%, still at peace. An
// evacuation: the flag dragged onto Taichung offers "Evacuate Taichung", a stream of people walks out
// and the district's card counts those gone. A rest: a worn army dragged onto Nantou offers "Rest at
// Nantou", its card's readiness climbs, and it marches back to Taichung once ready. An attack at sea: a
// fleet dragged onto China's coast guard in Taiwan's waters offers "Attack China's ships (war with
// China)", which is war.
const assert = require('assert');

async function dragTo(page, game, from, to) {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 6 });
  await page.mouse.move(to[0], to[1], { steps: 6 });
  await page.waitForTimeout(60);
  const tag = await game(() => window.game.tag());
  await page.mouse.up();
  await page.waitForTimeout(100);
  return tag;
}

const ring = async (page) => (await page.locator('#ring').innerText()).split('\n').filter(Boolean);
const pick = (page, label) => page.locator('#ring button', { hasText: label }).first().click();
const stance = (game) => game(() => { const g = window.game.sim.world.geo, s = window.game.sim.world.state, O = g.owners.length; return s.stance[window.game.sim.player * O + g.owners.findIndex((o) => o.iso === 'CHN')]; });

module.exports = async ({ page, game, shot, log }) => {
  await page.click('#bar button[data-speed="0"]');

  // A look over a gathering open sources missed.
  await game(() => window.game.plant('Zhangpingxian', 'CHN', 0, 120000));
  await game(() => window.game.advance(2));
  assert(!(await game(() => window.game.brackets())).some((b) => b.regions.includes('Zhangpingxian')), 'no bracket where Taiwan has not looked');
  await game(() => window.game.zoomTo('Jinhu', 42));
  await page.waitForTimeout(250);
  const target = await game(() => window.game.groundPoint('Zhangpingxian'));
  const wing = (await game(() => window.game.badges())).filter((b) => b.owner === 'TWN' && b.arm === 'air' && b.moving < 0)
    .sort((a, b) => Math.hypot(a.x - target[0], a.y - target[1]) - Math.hypot(b.x - target[0], b.y - target[1]))[0];
  assert(wing, 'a Taiwanese wing is in view');
  const lookTag = await dragTo(page, game, [wing.x, wing.y], target);
  log(`${wing.name} onto Zhangpingxian: "${lookTag}"; ring: ${(await ring(page)).join(' | ')}`);
  assert(/^Look over or strike Zhangpingxian · all [\d.,]+k? aircraft · (last seen \d+ days ago|seen today), counts within 30%/.test(lookTag), 'the tag says what the look would improve on');
  assert.deepStrictEqual((await ring(page)).slice(0, 2), ['Look over Zhangpingxian (not war)', 'Strike Zhangpingxian (war with China)'], 'the ring leads with the look');
  await shot('look-ring');
  await pick(page, 'Look over');
  log('told:', (await game(() => window.game.heard())).pop());
  await game(() => window.game.advance(1));
  await game(() => window.game.zoomTo('Zhangpingxian', 60));
  await page.waitForTimeout(300);
  const bracket = (await game(() => window.game.brackets())).find((b) => b.regions.includes('Zhangpingxian'));
  log('bracket:', JSON.stringify(bracket));
  assert(bracket && bracket.owner === 'CHN', 'a bracket in China\'s ink now rings the gathering');
  assert(/^seen today · within 5% · confidence high$/.test(bracket.lines[1]), 'counted within 5%, seen today');
  const told = (await game(() => window.game.chronicle())).find((l) => /^A reconnaissance flight over Zhangpingxian counted about [\d.,]+k troops of China/.test(l.text));
  log('chronicle:', told && told.text);
  assert(told, 'the chronicle tells what the flight counted');
  assert.strictEqual(await stance(game), 0, 'a look is no war');
  await shot('look-bracket');

  // An evacuation, with the flag.
  await game(() => window.game.zoomTo('Taichung', 120));
  await page.waitForTimeout(250);
  const flag = await page.locator('#flag').boundingBox();
  const taichung = await game(() => window.game.groundPoint('Taichung'));
  const evacTag = await dragTo(page, game, [flag.x + flag.width / 2, flag.y + flag.height / 2], taichung);
  log(`flag onto Taichung: "${evacTag}"; ring: ${(await ring(page)).join(' | ')}`);
  assert(/^Aim to protect or evacuate Taichung$/.test(evacTag), 'the flag on your own district offers the evacuation');
  assert(/^Evacuate Taichung \([\d.,]+[km]? people\)$/i.test((await ring(page))[1]), 'the ring counts its people');
  await pick(page, 'Evacuate Taichung');
  log('told:', (await game(() => window.game.heard())).pop());
  await game(() => window.game.advance(3));
  await game(() => window.game.zoomTo('Taichung', 220));
  await page.waitForTimeout(400);
  const stream = (await game(() => window.game.marks())).filter((m) => m.kind === 'flight' && m.region === 'Taichung');
  log('stream:', JSON.stringify(stream.map((m) => m.text)));
  assert(stream.length && stream.some((m) => /about [\d.,]+ a day leaving/.test(m.text)), 'people stream out of Taichung');
  await shot('evacuate-stream');
  await game(() => window.game.advance(12));
  await game(() => window.game.select('Taichung'));
  await page.waitForTimeout(200);
  const card = await game(() => window.game.panelText());
  log('Taichung card:', card.replace(/\n/g, ' | ').slice(0, 300));
  assert(/Evacuating\s*[\d.,]+[km]? gone of [\d.,]+m/.test(card), 'the card counts those gone');
  await shot('evacuate-card');
  await page.click('#panel button.close');

  // A rest for a worn army.
  const worn = await game(() => {
    const sim = window.game.sim, s = sim.world.state, f = s.forms, r = window.game.regionId('Taichung');
    const slots = [];
    for (let i = 0; i < f.alive.length; i++) if (f.alive[i] && f.owner[i] === sim.player && f.region[i] === r && f.arm[i] === 0) { f.readiness[i] = 0.3; slots.push(i); }
    window.wornSlots = slots;
    return slots.length;
  });
  assert(worn > 0, 'Taiwan has an army at Taichung, worn down to 30% ready as if from a battle');
  await game(() => window.game.zoomTo('Taichung', 300));
  await page.waitForTimeout(300);
  const tokens = (await game(() => window.game.badges())).filter((b) => b.owner === 'TWN' && b.arm === 'army' && b.regions.includes('Taichung'));
  log('army tokens at Taichung:', JSON.stringify(tokens.map((b) => [b.name, b.regions, b.forms])));
  const army = tokens.find((b) => b.forms > 0);
  assert(army, 'its token stands at Taichung');
  const restTag = await dragTo(page, game, [army.x, army.y], await game(() => window.game.groundPoint('Nantou')));
  log(`${army.name} onto Nantou: "${restTag}"; ring: ${(await ring(page)).join(' | ')}`);
  assert(/^Move to or rest at Nantou · 30% ready/.test(restTag), 'the tag says how worn it is');
  await pick(page, 'Rest at Nantou');
  log('told:', (await game(() => window.game.heard())).pop());
  const readiness = () => game(() => {
    const f = window.game.sim.world.state.forms, at = (n) => window.game.regionId(n);
    window.restSlot ??= window.wornSlots.find((i) => f.region[i] === at('Nantou') || window.game.sim.intents.some((it) => it.rest && it.forms.includes(i)));
    const i = window.restSlot;
    return { ready: Math.round(f.readiness[i] * 100) / 100, at: window.game.sim.world.geo.regions[f.region[i]].name };
  });
  await game(() => window.game.advance(4));
  const early = await readiness();
  const resting = (await game(() => window.game.badges())).find((b) => b.owner === 'TWN' && b.arm === 'army' && b.regions.includes('Nantou') && b.forms > 0);
  if (resting) await page.mouse.click(resting.x, resting.y);
  await page.waitForTimeout(200);
  const restCard = await game(() => window.game.panelText());
  log('after 4 days:', JSON.stringify(early), '| card:', restCard.replace(/\n/g, ' | ').slice(0, 260));
  assert(early.at === 'Nantou' && early.ready > 0.45, 'resting at Nantou, readiness climbing from 30%');
  assert(/ready, resting until 80%, then back to Taichung/.test(restCard), 'the card says it rests and where it goes back to');
  await shot('rest-card');
  let back = null;
  for (let d = 0; d < 20 && !back; d++) {
    await game(() => window.game.advance(1));
    const now = await readiness();
    if (now.at === 'Taichung') back = { day: d + 5, ...now };
  }
  log('back at Taichung:', JSON.stringify(back));
  assert(back, 'rested, it marches back to Taichung');

  // An attack on ships at sea, at peace.
  const zone = await game(() => {
    const sim = window.game.sim, g = sim.world.geo, s = sim.world.state, O = g.owners.length, chn = g.owners.findIndex((o) => o.iso === 'CHN');
    let best = null, most = 0;
    for (const r of g.regions) {
      if (r.kind !== 'sea') continue;
      let n = 0;
      for (let i = 0; i < s.forms.alive.length; i++) if (s.forms.alive[i] && s.forms.owner[i] === chn && s.forms.region[i] === r.id && s.forms.arm[i] === 1) n++;
      if (n > most && window.game.look(r.name).age <= 1) { most = n; best = r.name; }
    }
    void O;
    return best;
  });
  assert(zone, 'Taiwan sees Chinese ships at sea in its waters');
  await game((n) => window.game.zoomTo(n, 60), zone);
  await page.waitForTimeout(300);
  const at = await game((n) => window.game.screenPoint(n), zone);
  const fleet = (await game(() => window.game.badges())).filter((b) => b.owner === 'TWN' && b.arm === 'fleet' && b.moving < 0 && b.forms > 0)
    .sort((a, b) => Math.hypot(a.x - at[0], a.y - at[1]) - Math.hypot(b.x - at[0], b.y - at[1]))[0];
  assert(fleet, 'a Taiwanese fleet is in view');
  const seaTag = await dragTo(page, game, [fleet.x, fleet.y], at);
  log(`${fleet.name} onto ${zone}: "${seaTag}"; ring: ${(await ring(page)).join(' | ')}`);
  assert(new RegExp(`^Move to ${zone} or attack China's ships`).test(seaTag), 'the tag offers the attack');
  assert((await ring(page)).includes('Attack China\'s ships (war with China)'), 'the ring\'s danger item names the war');
  await shot('attack-ring');
  await page.locator('#ring button.danger').first().click();
  log('told:', (await game(() => window.game.heard())).pop());
  assert.strictEqual(await stance(game), 1, 'the attack is war with China');
};
