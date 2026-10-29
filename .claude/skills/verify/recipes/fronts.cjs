// Run with play=KOR. South Korea attacks north on three axes; the recipe steps the war a day at a
// time and photographs the front inside Changdo as the push crosses it. It asserts that a push is
// drawn inside a district, that its share grows from day to day while the attack goes forward and
// that the district is not taken on the first day.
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
};
