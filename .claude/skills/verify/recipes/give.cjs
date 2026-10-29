// Play Japan, drag its air wing nearest Okinawa onto Taipei, choose Give in the ring, and watch the planes change hands.
// Then play China and drop an army on its ally North Korea, where the ring asks: move there, or give them away.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  // Japan sees Taiwan's forces only as rough counts from open sources, so the proof reads Taipei's panel in the fog-free view.
  const taipei = async () => {
    await page.selectOption('#who', { label: 'Watch the world' });
    await game(() => window.game.select('Taipei'));
    const text = await game(() => window.game.panelText());
    await page.selectOption('#who', { label: 'Play Japan' });
    return text;
  };
  const air = (text) => Number((/Taiwan forces[\s\S]*?([\d.,]+k?) air/.exec(text) ?? [])[1]?.replace(/,/g, '').replace(/k$/, 'e3') ?? NaN);

  const before = await taipei();
  await game(() => window.game.zoomTo('Naha', 12));
  await page.waitForTimeout(100);
  const target = await game(() => window.game.screenPoint('Taipei'));
  const from = await game(() => window.game.screenPoint('Naha'));
  const wing = (await game(() => window.game.badges())).filter((b) => b.owner === 'JPN' && b.arm === 'air')
    .sort((a, b) => Math.hypot(a.x - from[0], a.y - from[1]) - Math.hypot(b.x - from[0], b.y - from[1]))[0];
  assert(wing, 'Japan has an air wing badge in view');
  log('wing', wing);
  await mouse.drag([wing.x, wing.y], target);
  const ring = await page.locator('#ring').innerText();
  log('ring:', ring.replace(/\n/g, ' | '));
  assert(/Give these forces to Taiwan/.test(ring), 'dragging onto a nation at peace offers a gift');
  await shot('ring');
  await page.locator('#ring button', { hasText: 'Give these forces' }).click();
  const told = (await game(() => window.game.heard().join('\n'))).split('\n').pop();
  log('told:', told);
  assert(/Sending a gift to Taipei/.test(told), 'the gift is confirmed on the tag');
  await game(() => window.game.advance(3));
  const after = await taipei();
  log('Taipei panel before:', before.replace(/\n/g, ' | '));
  log('Taipei panel after:', after.replace(/\n/g, ' | '));
  assert(air(after) > air(before), 'Taiwan holds more planes in Taipei once the gift lands');
  assert(!/Japan forces/.test(after), 'no Japanese forces remain in Taipei');
  assert(/at peace with Taiwan/.test(await game(() => window.game.panelText())), 'Japan stays at peace with Taiwan');
  await shot('after-gift');

  await page.selectOption('#who', { label: 'Play China' });
  await game(() => window.game.zoomTo('Sinuiju', 30));
  await page.waitForTimeout(100);
  const sinuiju = await game(() => window.game.screenPoint('Sinuiju'));
  const army = (await game(() => window.game.badges())).filter((b) => b.owner === 'CHN' && b.arm === 'army')
    .sort((a, b) => Math.hypot(a.x - sinuiju[0], a.y - sinuiju[1]) - Math.hypot(b.x - sinuiju[0], b.y - sinuiju[1]))[0];
  await mouse.drag([army.x, army.y], sinuiju);
  const allyRing = await page.locator('#ring').innerText();
  log('ally ring:', allyRing.replace(/\n/g, ' | '));
  assert(/Move to Sinuiju/.test(allyRing) && /Give these forces to North Korea/.test(allyRing), 'an ally\'s ground asks: move there or give');
  await shot('ally-ring');
  await page.locator('#ring button', { hasText: 'Cancel' }).click();
};
