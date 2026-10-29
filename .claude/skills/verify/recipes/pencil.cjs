// The commander's pencil (play=CHN). Drag the Quanzhou army onto Jinhu (Kinmen) and confirm the war: a
// pencil road runs to Jinhu with the beach ticked and its arrival stamped as the plan gave it
// (intent.eta). A day on, more troops wait than the lift carries: a knot at Quanzhou carries the stall
// words. When the order ends, its road goes and a stamp at Jinhu reads how it ended, set where no
// token covers it, and a click on it opens its chronicle line. Taiwan's own orders are never drawn. The 614 Brigade, a missile brigade, wears a
// launcher, not a tank.
const assert = require('assert');
const date = (day) => new Date(Date.UTC(2025, 0, 1 + day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
module.exports = async ({ page, game, shot, log }) => {
  const view = async (name, k) => {
    await game(([n, z]) => window.game.zoomTo(n, z), [name, k]);
    await page.mouse.move(5, 895);
    await page.waitForTimeout(250);
  };
  const pencil = () => game(() => window.game.pencil());

  await view('Quanzhou', 136);
  const army = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.arm === 'army' && b.regions.includes('Quanzhou') && b.moving < 0);
  assert(army, 'the Quanzhou army is in view');
  const atQuanzhou = await game(() => window.game.sim.pick(window.game.sim.player, window.game.regionId('Quanzhou'), 'army', 1).map((r) => r.slot).sort((a, b) => a - b));
  const [jx, jy] = await game(() => window.game.screenPoint('Jinhu'));
  await page.mouse.move(army.x, army.y);
  await page.mouse.down();
  await page.mouse.move((army.x + jx) / 2, (army.y + jy) / 2, { steps: 6 });
  await page.mouse.move(jx, jy, { steps: 6 });
  await page.waitForTimeout(60);
  log('tag:', await game(() => window.game.tag()));
  await shot('drag');
  await page.mouse.up();
  await page.locator('#ring button.danger').click();
  await page.mouse.move(5, 895);
  await page.waitForTimeout(250);

  const order = await game(() => { const it = window.game.sim.intents.filter((i) => i.verb === 'take' && i.origin === 'will' && i.status === 'moving').pop(); return { id: it.id, first: it.eta.first, last: it.eta.last }; });
  const dragged = await game((i) => { const s = window.game.sim.world.state; return window.game.sim.intents.find((x) => x.id === i).forms.filter((f) => s.forms.arm[f] === 0).sort((a, b) => a - b); }, order.id);
  assert.deepStrictEqual(dragged, atQuanzhou, 'the drag sends every army formation at Quanzhou, as an order for Quanzhou does, the ones too small to draw too');
  const drawn = await pencil();
  log('ordered:', JSON.stringify(order), JSON.stringify(drawn));
  assert.deepStrictEqual(drawn.routes.map((r) => [r.to, r.posture, r.beach]), [['Jinhu', false, true]], 'one pencil road to Jinhu, the beach ticked');
  const arrival = `Ashore ${date(order.first)}${order.last > order.first ? `\nlast wave ${date(order.last)}` : ''}`;
  assert.deepStrictEqual(drawn.written.filter((w) => w.kind === 'arrival'), [{ kind: 'arrival', region: 'Jinhu', text: arrival }], `the arrival is stamped as the plan gave it: ${arrival.replace('\n', ' / ')}`);
  assert(drawn.words.some((w) => w.kind === 'arrival' && w.text === arrival), 'the arrival stamp is set on the map');
  await shot('route');
  await view('Jinhu', 300);
  await shot('route-close');

  await game(() => window.game.advance(1));
  await view('Quanzhou', 136);
  const waiting = await pencil();
  const knot = waiting.written.find((w) => w.kind === 'knot');
  log('a day on:', JSON.stringify(waiting.written));
  assert(knot && /^Waiting on lift at Quanzhou: it carries [\d.,]+k? a day; [\d.,]+k? wait$/.test(knot.text), 'a knot at Quanzhou says the troops wait on lift');
  assert(waiting.words.some((w) => w.kind === 'knot' && w.text.replace(/\n/g, ' ') === knot.text), 'the stall words are written beside the knot');
  await shot('knot');
  await view('Jinhu', 300);
  await shot('knot-close');

  await page.goto(page.url().replace(/play=[A-Z-0-9]+/, 'play=TWN'));
  await page.waitForFunction(() => window.game && window.game.sim);
  await page.locator('#help-go').click();
  await game(() => { window.game.order('take', 'Quanzhou', 'Jinhu'); window.game.advance(2); });
  await view('Quanzhou', 136);
  const theirs = await game(() => ({ intents: window.game.sim.intents.filter((i) => i.status === 'moving').length, drawn: window.game.pencil() }));
  log('playing Taiwan, China\'s live orders', theirs.intents, 'roads drawn', theirs.drawn.routes.length);
  assert(theirs.intents > 0 && theirs.drawn.routes.length === 0, 'another nation\'s orders draw no pencil');
  await page.goto(page.url().replace(/play=[A-Z-0-9]+/, 'play=CHN'));
  await page.waitForFunction(() => window.game && window.game.sim);
  await page.locator('#help-go').click();

  await game(() => window.game.order('take', 'Quanzhou', 'Jinhu'));
  const id = await game(() => window.game.sim.intents.filter((i) => i.verb === 'take' && i.status === 'moving').pop().id);
  for (let d = 0; d < 60 && (await game((i) => window.game.sim.intents.find((x) => x.id === i).status, id)) === 'moving'; d++) await game(() => window.game.advance(1));
  const ended = await game((i) => { const it = window.game.sim.intents.find((x) => x.id === i); return { status: it.status, reason: it.reason, day: window.game.day() }; }, id);
  await game(() => window.game.advance(2));
  await view('Jinhu', 160);
  const after = await pencil();
  const stamps = (await game(() => window.game.marks())).filter((m) => m.region === 'Jinhu' && (m.kind === 'stamp' || m.kind === 'order'));
  log('ended:', JSON.stringify(ended), 'stamps at Jinhu:', JSON.stringify(stamps.map((m) => m.text)));
  assert.strictEqual(after.routes.length, 0, 'the ended order draws no road');
  const head = ended.status === 'arrived' ? 'Taken' : /^beaten off/.test(ended.reason) ? 'Beaten off' : 'Ended';
  assert(stamps.length === 1 && stamps[0].text.startsWith(head), `one stamp at Jinhu reads how the order ended: ${head}`);
  const tokens = (await game(() => window.game.badges())).map((b) => b.box);
  const laid = after.words.filter((w) => w.kind === 'stamp');
  log('stamps laid:', JSON.stringify(laid.map((w) => [w.text.split('\n')[0], w.box])));
  assert(laid.length > 0 && laid.every((w) => !tokens.some((t) => overlaps(t, w.box))), 'every stamp sits clear of the tokens');
  await shot('ended');
  const stamp = laid.find((w) => w.text.startsWith(head));
  await page.mouse.click((stamp.box.x0 + stamp.box.x1) / 2, (stamp.box.y0 + stamp.box.y1) / 2);
  await page.waitForTimeout(150);
  const opened = page.locator('#chronicle .open');
  const openText = (await opened.count()) ? await opened.first().innerText() : '';
  log('clicking the stamp opens:', openText);
  assert((head === 'Taken' ? /^\d+ \w+ Jinhu taken/ : /Jinhu/).test(openText), 'clicking the stamp opens the chronicle line told of Jinhu that day');
  assert(await opened.first().isVisible(), 'the opened line is in view in the margin');
  await shot('stamp-opens-line');

  await game(() => window.game.zoomToPoint(117.6, 26.3, 260));
  await page.mouse.move(5, 895);
  await page.waitForTimeout(250);
  const rocket = (await game(() => window.game.badges())).find((b) => b.owner === 'CHN' && b.name.startsWith('614 Brigade'));
  log('614 Brigade token:', rocket && rocket.kit);
  assert(rocket && rocket.kit === 'rocket', 'the missile brigade wears a launcher');
  await shot('rocket');
};
