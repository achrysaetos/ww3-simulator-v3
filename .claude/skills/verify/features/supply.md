# Supply

Each formation carries its own food and fuel (`storeDays`, 10 days, a guess), eats and burns from them, and refills them where it stands on friendly ground, from the friendly district behind them on enemy ground, and at sea from a friendly port on the coast (`sourceOf` in `src/engine/laws/supply.ts`). What reaches that district arrives through the supply network, so blockades, wrecked ports and cut roads reach the army once its stores run down. A formation cut off lives on its stores, then on what it can forage.

- **Card.** Every one of the player's formation cards says `Carries 10 days of food and 10 days of fuel in battle, 192 missiles. Refills from the district it stands in.` (or `from Fuzhou behind it`): days of its own stores at today's eating and at a fighting pace, and the rounds in its magazines when it holds any. Red under 3 days, amber under 6. A force with no friendly ground behind it reads `Cut off: no friendly ground behind it to refill from.`
- **Lines.** Supply particles run back from the player's fronts along its own network (`src/ui/flows.ts`); a front getting under half its needs draws a thin line in the colour of trouble.
- **Moment.** Troops of 100 or more out of battle dropping under half their needs are told once: `Your troops at X are out of supply: their own stores are spent and food and fuel are not getting through.` The clock slows. In battle the battle's own `out of supply` beat tells it.
- **Levers.** Existing orders: strike ports and depots, blockade a coast, hold a sea zone, take the ground behind a front.

## Sub-features

- `home-supplies`: a Chinese army near Fuzhou reads the days of food and fuel it carries.
- `cut-off`: Chinese troops planted in Taichung read cut off with their stores, and nine days later their food is gone and their battle says out of supply.

## How to get to it (user POV)

Press any of your army or fleet tokens.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/supply.cjs play=CHN`. It presses the largest Chinese army token near Fuzhou, then sets war with Taiwan, plants 40k Chinese troops in Taichung (`window.game.plant`, setup only), advances 2 days and presses their token, then advances 9 more and presses it again.

On 2026-10-28 the 91st Medium Combined Arms Brigade at Dehuaxian carried 10 days of food and of fuel; the force in Taichung carried 8 days on day 2 and under a day on day 11, 25% supplied.

## Gotchas

- Air wings carry stores too, and their card shows their missiles.
