# Season

The date bar carries a few muted words on the season at sea beside the date: `heavy seas`, `typhoon season`, `summer rains` or `crossing window`. It reads the Taiwan Strait, or the Yellow Sea when the player is South or North Korea. Hovering it shows the sea and the share of a calm day's beach landings and sea lift the season allows (`src/engine/season.ts`). The engine applies the same share to beach landings and to troops embarking by sea, and a landing's why-chain names the weather.

## Sub-features

- `season-bar` shows the season word and its hover hint.

## How to get to it (user POV)

- Look at the bar beside the date. Hover the words for the share.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Winter.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/season.cjs`. On 1 January `#season` reads `heavy seas`, titled `Taiwan Strait: beach landings and sea lift at 30% of a calm day`.
- **Spring.** The recipe fast-forwards 104 days with `advance` and runs the clock a moment to redraw. In mid-April it reads `crossing window`.
- **Proof.** Both texts and titles in `log.txt`, and the `january` and `april` screenshots.

## Gotchas

- The bar redraws with the map, so after `advance` run the clock briefly before reading it.
