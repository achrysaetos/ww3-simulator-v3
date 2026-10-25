// Screenshot the people dots at the starting view and zoomed on Taiwan, for a visual check.
module.exports = async ({ page, game, shot, log }) => {
  await shot('national');
  await game(() => window.game.zoomTo('Taichung', 60));
  await page.waitForTimeout(150);
  await shot('taiwan');
};
