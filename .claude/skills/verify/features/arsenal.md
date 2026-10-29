# The arsenal

Heavy equipment is counted by kind (armour, artillery, air defence) and fights by kind (`src/engine/kit.ts`). Each deep nation's kinds carry the main types it fields, best first (`src/engine/arsenal.ts`, sourced from the Wikipedia equipment lists, which cite IISS The Military Balance 2024). The types are faces only.

- **Card.** An army's card lists each kind with its silhouette, its count and its types in italics (`Type 99A, Type 96B, Type 15`).
- **Lever.** The nation's panel has an `Arms works make` line: `Most needed` and one silhouette chip per kind. Pressing one issues `{ verb: 'produce', kind }` (`src/engine/orders.ts`) and sets `State.makes`. War money beyond the peacetime budget, after reservists, recruits and the munitions surge, buys that kind (`makeKit` in `laws/convert.ts`), recorded in `report.made`.
- **Moment.** On the first of each month a chronicle line says what the arms works made: `This month your arms works made 1k tanks (Type 99A).` With war money spent and nothing made, it says the money went first to troops and munitions. At the peacetime budget nothing extra is made and nothing is said.

## Sub-features

- `kit-names`: an army's card names its kit by type.
- `makes-chip`: pressing the tank chip marks it on and sets the world's `makes` to armour.
- `delivered`: with the budget at ×2 and tanks chosen, a month later the line counts tanks by name.

## How to get to it (user POV)

Press any army token to see its card. Press any district of your own nation to open its panel; the arms works line sits in the nation card; the military budget is the row of steps under the hand's treasury.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/arsenal.cjs play=CHN`. It presses the largest Chinese army token near Fuzhou, reads the card, opens Beijing, presses `button.makechip[data-make="0"]`, presses the hand's ×2 budget step, advances 31 days through the hook and reads `game.heard()`.

On 2026-10-25 China at ×2 made about 1k tanks in January (measured, from its arms works capacity and the tank cost guess in kit.ts).

## Gotchas

- Taiwan at ×2 makes no heavy equipment for months: its war money goes to calling up reservists first. Use China for a quick delivery.
- The line comes only when a month turns, so advance past the 1st.
