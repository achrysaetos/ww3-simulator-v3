# The lens: the battle drawn close in

One round inset in the map's bottom-left corner (`src/ui/lens.ts`, drawn by `renderLens` in `src/ui/main.ts`). It draws the battle the margin's battle card shows (the one last picked, or else the player's largest, `cardBattle` in `src/ui/panel.ts`) close in, so a landing is watched rather than read.

## Sub-features

- `lens-open`. While the player's side fights a battle, the lens stands at the bottom-left, 208 px across, with the district's name on its rim. It frames the battle's district at 70% of its width, at most 2,600 px a degree (guesses).
- `lens-layers`. Inside: land in its holder's tint, the inked coast and relief, built-up land (city.md), district rules, people dots, the front pushed into the district with the hatch behind it (the same `Fronts` object as the map, so the same share), the pencil road with the beach ticked, places, and the tokens of both sides as the player knows them, at 80% of their map size. No names, no wash.
- `lens-pick`. Picking another battle's line in the margin, or clicking a fought district on the map, moves the card and the lens to that battle.
- `lens-fly`. Clicking the lens flies the view over 0.9 s to the district at the lens's scale. A drag that starts on the lens does nothing, so no token hidden under it is picked up.
- `lens-aside`. The lens steps aside while the map already shows the district at three quarters of the lens's scale or closer with the district in view, and stands again when zoomed back out.
- `lens-close`. The lens goes when the battle ends. Watching the world (`play=-1`), there is none.
- `footing-name`. A rival's footing word (L6) also stands under its nation's name (CHINA, TAIWAN) at k 60 and over when its capital is not labelled in view.

## How to get to it (user POV)

Play China, drag the Quanzhou army onto Jinhu, confirm the war and press play. Once the troops are ashore the lens opens at the bottom-left showing Kinmen; click it to fly there.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/lens.cjs` (play=CHN). It orders the Quanzhou army onto Jinhu through `window.game.order`, steps a day at a time until the front shows, and compares `window.game.lens().pushes` with `window.game.fronts()` for Jinhu in the same frame. It clicks the lens, reads `window.game.view()`, zooms back out and steps until the battle ends.

On 2026-10-29 the lens opened on day 2, the front showed on day 5 at 0.20 of Jinhu, the click flew the view from k 136 to k 746, and Jinhu was taken on day 9, closing the lens (measured, lens.cjs log).

## Gotchas

- `lens()` and `fronts()` are read from the last frame; read them in one `game()` call to compare shares.
- The lens is canvas, not DOM: `margin.cjs`'s nothing-over-the-map check does not see it, and it carries no labels for `calm.cjs`'s budget.
