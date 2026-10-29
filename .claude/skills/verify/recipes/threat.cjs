// play=KOR. South Korean troops stand at Kimchaek, set up as if landed unseen; dragging them onto Paekam
// takes it, which is war. Within one review North Korea threatens South Korea with nuclear weapons: the
// headline says so, the running clock drops to a day a second, a stamp stands on Pyongyang, and North
// Korea's card gives war support for South Korea and the United States with the points the threat holds
// them down. Nothing is struck by it.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await page.click('#bar button[data-speed="0"]');
  await game(() => window.game.plant('Kimchaek', 'KOR', 0, 60000));
  await game(() => window.game.zoomTo('Kimchaek', 45));
  await page.waitForTimeout(300);
  const army = (await game(() => window.game.badges())).find((b) => b.owner === 'KOR' && b.arm === 'army' && b.regions.includes('Kimchaek'));
  assert(army, 'a South Korean army token stands at Kimchaek');
  await mouse.drag([army.x, army.y], await game(() => window.game.screenPoint('Paekam')));
  const ring = (await page.locator('#ring').innerText()).split('\n').filter(Boolean);
  log('ring:', ring.join(' | '));
  await page.locator('#ring button.danger').first().click();
  const war = await game(() => { const s = window.game.sim.world.state, g = window.game.sim.world.geo, O = g.owners.length, k = g.owners.findIndex((o) => o.iso === 'KOR'), n = g.owners.findIndex((o) => o.iso === 'PRK'); return s.stance[k * O + n]; });
  assert.strictEqual(war, 1, 'the take is war with North Korea (STANCE.war)');

  await page.click('#bar button[data-speed="7"]');
  let line = null, speed = null;
  for (let i = 0; i < 160 && !line; i++) {
    await page.waitForTimeout(100);
    [line, speed] = await game(() => {
      const found = window.game.chronicle().find((l) => /threatens you with nuclear weapons/.test(l.text));
      const on = document.querySelector('#bar button.on[data-speed]')?.getAttribute('data-speed');
      if (found) window.game.setSpeed(0);
      return [found ?? null, on];
    });
  }
  log('threat line:', line && `${line.day} ${line.big} ${line.text}`);
  assert(line, 'North Korea threatens');
  assert(line.day <= 9, 'within one review of the troops ashore');
  assert(line.big, 'the threat is a headline');
  assert.strictEqual(line.text, 'North Korea threatens you with nuclear weapons: its 50 warheads stand behind its demand that your troops leave its land. People in South Korea and the United States back the war less while it stands.');
  log('clock speed when the threat was heard:', speed);
  assert.strictEqual(speed, '1', 'the clock slows to a day a second');
  await page.waitForTimeout(1500);
  const headline = await page.locator('.headline').first().innerText();
  log('headline:', headline);
  assert(/North Korea threatens you with nuclear weapons/.test(headline), 'the headline carries the threat');
  await shot('threat-headline');

  await game(() => window.game.advance(20));
  await game(() => window.game.zoomTo('Pyongyang', 30));
  await page.waitForTimeout(400);
  const marks = await game(() => window.game.marks());
  const stamp = marks.find((m) => m.kind === 'stamp' && /^Nuclear threat/.test(m.text));
  log('stamp:', stamp && `${stamp.region} ${stamp.text.replace('\n', ' / ')}`);
  assert(stamp && stamp.region === 'Pyongyang', 'a stamp stands on Pyongyang');
  assert(/against you$/.test(stamp.text), 'the stamp names who is threatened');
  assert(!marks.some((m) => m.kind === 'crater' || m.kind === 'plume'), 'nothing is struck by the threat');
  await shot('pyongyang-stamp');

  await game(() => window.game.select('Pyongyang'));
  await page.waitForTimeout(300);
  const panel = await game(() => window.game.panelText());
  const polls = /North Korea threatens you with nuclear weapons since [^.]+, with 50 warheads \(sourced\)\. War support: yours (\d+)%, (\d+) points down for it; United States (\d+)%, (\d+) points down for it\./.exec(panel);
  log('poll line:', polls && polls[0]);
  assert(polls, 'North Korea\'s card gives the threat and the war support it bites on');
  assert(Number(polls[2]) >= 2 && Number(polls[4]) >= 2, 'the threat holds both publics down by points');
  await shot('poll-line');
};
