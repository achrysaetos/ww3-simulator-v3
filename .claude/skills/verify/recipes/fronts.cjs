// Run with play=KOR. South Korea attacks north on three axes; the recipe steps the war a day at a
// time and photographs the front inside Changdo as the push crosses it. It asserts that a push is
// drawn inside a district, that its share grows from day to day while the attack goes forward and
// that the district is not taken on the first day. Then it reopens the map watching (play=-1), has
// North Korea go to war with the South, and lets both wills run it for 180 days: at least three
// Korean districts change hands, photographed as the line moves.
const assert = require('assert');
module.exports = async ({ page, game, shot, log }) => {
  const settle = () => page.waitForTimeout(1400);
  const read = () => game(() => ({ day: window.game.day(), fronts: window.game.fronts() }));

  await game(() => {
    window.game.order('take', 'Wonju', 'Changdo', 'army');
    window.game.order('take', 'Suwon', 'Haeju', 'army');
    window.game.order('take', 'Seoul', 'Kaesong', 'army');
  });
  await game(() => window.game.zoomTo('Changdo', 150));
  await settle();
  const before = await read();
  log('before the push', JSON.stringify(before));
  await shot('border-front');

  const shares = [];
  for (let d = 0; d < 14; d++) {
    await game(() => window.game.advance(1));
    await settle();
    const now = await read();
    const changdo = now.fronts.pushes.find((x) => x.region === 'Changdo' && x.by === 'KOR');
    shares.push(changdo ? changdo.share : 0);
    log(`day ${now.day}`, JSON.stringify(now.fronts.pushes));
    if (changdo && [1, 3, 6].includes(shares.filter((x) => x > 0).length)) await shot(`push-day-${now.day}`);
  }
  log('Changdo crossed, day by day', shares.map((x) => x.toFixed(2)).join(' '));
  const pushed = shares.filter((x) => x > 0);
  assert(pushed.length >= 3, 'the push into Changdo is drawn for several days');
  assert(pushed[2] > pushed[0], 'the front moves forward day by day');
  assert(pushed[0] < 1, 'Changdo is not taken on the first day of the push');
  await game(() => window.game.zoomTo('Changdo', 420));
  await settle();
  await shot('push-close');
  await game(() => window.game.zoomToPoint(127.3, 38.2, 60));
  await settle();
  await shot('korea-wide');

  await page.goto(page.url().replace('play=KOR', 'play=-1'));
  await page.locator('#help-go').click();
  await game(() => {
    const w = window.game.world(), s = w.state, O = w.geo.owners.length;
    const a = w.geo.owners.findIndex((o) => o.iso === 'PRK'), b = w.geo.owners.findIndex((o) => o.iso === 'KOR');
    s.started[a * O + b] = 1;
    s.front[a * O + b] = s.front[b * O + a] = s.day;
    s.stance[a * O + b] = s.stance[b * O + a] = 1;
    s.commit[a * O + b] = s.commit[b * O + a] = 2;
    window.game.zoomToPoint(127.3, 38.6, 45);
  });
  const holders = () => game(() => {
    const w = window.game.world(), out = {};
    for (const r of w.geo.regions) if (r.kind === 'land' && ['KOR', 'PRK'].includes(window.game.raw.regions[r.id].owner)) out[r.name] = w.geo.owners[w.state.holder[r.id]].iso;
    return out;
  });
  const start = await holders(), changed = new Set();
  for (let d = 30; d <= 180; d += 30) {
    await game(() => window.game.advance(30));
    await settle();
    const now = await holders();
    for (const [name, iso] of Object.entries(now)) if (iso !== start[name]) changed.add(name);
    log(`both wills, day ${d}: changed hands ${[...changed].join(', ') || 'none'}`);
    await shot(`both-wills-day-${d}`);
  }
  assert(changed.size >= 3, `at least three Korean districts change hands in 180 days with both wills (got ${changed.size})`);
};
