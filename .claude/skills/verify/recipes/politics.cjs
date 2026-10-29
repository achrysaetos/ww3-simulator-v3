// Play Japan: its panel shows the July 2025 election; fast-forward past it and read what is told and the next date.
const assert = require('assert');
module.exports = async ({ page, game, shot, log, mouse }) => {
  await page.selectOption('#who', { label: 'Play Japan' });
  await game(() => window.game.zoomTo('Tokyo', 45));
  await page.waitForTimeout(100);
  await mouse.click(await game(() => window.game.groundPoint('Tokyo')));
  const before = await game(() => window.game.panelText());
  log('panel:', before.replace(/\n/g, ' | '));
  assert(/Next election\s+20 Jul 2025/.test(before), 'Japan\'s panel shows its next election');
  await shot('before');
  await game(() => window.game.advance(201));
  const told = await game(() => window.game.heard().join('\n'));
  log('told:', told.replace(/\n/g, ' | '));
  assert(/Your government won the election\./.test(told), 'the election is held on its date and the settled public keeps the government');
  const after = await game(() => window.game.panelText());
  log('after:', after.replace(/\n/g, ' | '));
  assert(/Next election\s+20 Jul 2028/.test(after), 'the next election comes a term later');
  await shot('after');
};
