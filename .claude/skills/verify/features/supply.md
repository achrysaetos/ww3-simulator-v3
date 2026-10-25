# Supply

Forces draw food and fuel where they stand on friendly ground, from the friendly district behind them on enemy ground, and at sea from a friendly port on the coast (`sourceOf` in `src/engine/laws/supply.ts`). What reaches that district arrives through the supply network, so blockades, wrecked ports and cut roads reach the army.

- **Card.** The player's army and fleet cards say `Draws on the stores here: 31 days of fuel, 245 days of food.` or `Draws on Fuzhou behind it: ...`, days at today's use in that district (`goodDays`, as the district panel counts them), red or amber when low. A force with no friendly ground behind it reads `Cut off: no friendly ground behind it to draw food and fuel from.`
- **Lines.** Supply particles run back from the player's fronts along its own network (`src/ui/flows.ts`); a front getting under half its needs draws a thin line in the colour of trouble.
- **Moment.** Troops of 100 or more out of battle dropping under half their needs are told once: `Your troops at X are out of supply: food and fuel are not getting through.` The clock slows. In battle the battle's own `out of supply` beat tells it.
- **Levers.** Existing orders: strike ports and depots, blockade a coast, hold a sea zone, take the ground behind a front.

## Sub-features

- `home-supplies`: a Chinese army at Quanzhou reads its days of fuel and food.
- `cut-off`: Chinese troops planted in Taichung read cut off, and their battle says out of supply.

## How to get to it (user POV)

Press any of your army or fleet tokens.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/supply.cjs play=CHN`. It presses the largest Chinese army token near Fuzhou, then sets war with Taiwan, plants 40k Chinese troops in Taichung (`window.game.plant`, setup only), advances 2 days and presses their token.

On 2026-10-25 the 73rd Group Army at Quanzhou drew on 31 days of fuel and 245 of food; the force in Taichung was 25% supplied.

## Gotchas

- Air wings have no supplies line: they are fed at their bases, which the base district's panel shows.
