# The chronicle and the headline

Every moment the player's nation knows of is written as one line in `State.chronicle` (`src/engine/chronicle.ts`), on the day it happens: in the step (`tellDay`, from the day's words, ties, battles, beats, order ends, politics, builds, surrenders, evacuations, captures and the month's arms delivery) and at each order (`tellTies`, so the war an order starts is written at once). Only what the nation knows is written: words heard by it, its allies or partners; its own battles, orders, builds and evacuations; captures it made or suffered or can see. A saved game keeps the lines. Choosing another nation clears them.

- **Face.** The margin, under the battles and above the selected card (`#chronicle` in `#margin`). The newest momentous line written in the last 3 game days is the headline (`.headline`), inked in once. Under it, the three newest lines (`.line`), each dated. `button.more` (`N more`, then `Fewer`) shows every line.
- **Momentous.** A war begun or ended with the player, a nation entering a war against or beside it, a warning toward it, a peace offer to it, the player's own battles beginning, captures it made or suffered, and governments falling (the player's, or an enemy's). A momentous line slows a clock faster than a day a second to a day a second.
- **Why.** A line keeps the why-chain of the number behind it as it stood that day (a battle's or beat's lead formation, the evacuated troops, the capital's backing for politics, the treasury for the month). Clicking a line opens it under the line and brings its place to the middle of the map.
- **Acts.** What an order or a panel button did (`Taking Jinhu: war with Taiwan.`, `Cannot take Taichung: ...`) is not a chronicle line. It stays on the drag tag where the pointer let go for 3 seconds (`game.said()`).

## Sub-features

- `war-headline`: the order that starts a war writes `War with <nation>.` and it shows as the headline at once.
- `three-lines`: three lines under the headline, the rest behind `N more`.
- `line-why`: a click opens the line's why-chain.
- `said-on-tag`: the drop's result held on the tag.

## How to get to it (user POV)

Play any nation and let the clock run, or drag forces onto a neighbour. The lines gather under the date.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/chronicle.cjs play=CHN`. It plants 30k Taiwanese troops on Jinhu (setup), drags the Quanzhou army onto Jinhu, confirms the ring, reads `game.said()` and the headline, advances until the troops go aboard, asserts war, landing, beaten and evacuation in order, three visible lines and `N more`, expands, clicks the evacuation line and asserts its why-chain names the battle in Jinhu. It asserts no `#toasts` or `.toast` exists. Screenshots `said-on-tag`, `war-headline`, `three-lines`, `evacuation-why`.

## Gotchas

- The headline lasts game days, not seconds: paused, it stays.
- `advance` through the hook writes many days in one call, so the headline after it is the newest momentous line of the last 3 days.
- North Korea's footing words toward Taiwan reach a China player as an ally's news; they are rare.
