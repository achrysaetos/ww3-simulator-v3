# The margin

The map holds places and the margin holds words. One column at the right (`#margin`, 360 px; the bottom 45% of the screen below 640 px wide) holds everything the player reads, top to bottom. Nothing in the DOM sits over the map but the ring (`#ring`) and, at boot, the help card; the drag tag is drawn on the canvas.

- **Clock strip** (`#bar`, sticky at the margin's top). The date, the season word (`#season`), the next change of the crossing window (`#window`: `calm from 8 Apr` while the sea is rough, `calm until 2 May` while it is calm, from the same `seaState` and `LANDING_SEASON` the aim's weather obstacle reads), save and open; then the speed buttons, the nation picker and `N% back you`.
- **Aim** (`#aim`). The flag (`#flag`) beside `No aim` until the player drags it onto a district; then `Your aim`, `Take X` or `Protect X`, and one row per obstacle (number, words). `×` drops the aim. Hidden while watching.
- **Hand** (`#hand`). The nation's name (`button.nation`, which opens the nation card), then Treasury or National debt with the military budget's steps (`×0.5 ×1 ×2 ×3`) under it, Reservists (not yet called up), Missiles and Interceptors, each with its change over the last day (`+$0.3bn a day`, `−2,125 a day`, `steady`) once a day has run in this session. A treasury falling toward the lenders' limit (`debtTolerance` years of output) within three years adds the date it gets there. Rows a nation does not keep are left out. The treasury and reservists rows are picked up and dragged onto the map ([The hand](./hand.md)). Hidden while watching.
- **Offers** (`#offers`). A nation at war with the player that offers peace on current lines gets one line with `Accept peace`.
- **Battles** (`#battles`). One card (`.battle`) for the battle last picked, or else the largest; every other live battle is one line (`button.bline`: place, day, odds) that picks it. See [Battles](./battles.md).
- **Chronicle** (`#chronicle`). See [Chronicle](./chronicle.md).
- **Selected card** (`#panel`). The district, place, formation or nation card, last so the blocks above keep their places; the margin scrolls to it when it opens. The nation card (`Your nation`) holds the treasury and next election rows with their why-chains, the people and economy sentences, and the national levers: tax and relief as steps, arms works, protests, and the ban chips. District cards no longer carry them, nor build chips.

## Sub-features

- `margin-clear`: at the start nothing in the DOM intersects the open map.
- `margin-window`: the clock strip reads `calm from 8 Apr` on 1 January (China or Taiwan; the Yellow Sea for the Koreas).
- `margin-aim`: `No aim` beside the flag; a flag drag onto Jinhu fills the block with `Take Jinhu` and its obstacles.
- `margin-hand`: the hand counts the four things; a military budget step on the treasury row lowers the treasury's daily change (measured: steady to about `−$816m a day` for China at ×3 on 3 January).
- `margin-battles`: three battles show one card and two lines; a line makes its battle the card.

## How to get to it (user POV)

It is there from the first second. Drag the flag; click the nation's name in the hand for the nation card; click a battle line to read its card.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/margin.cjs` (`play=CHN`). It collects every visible element left of the margin, drags the flag onto Jinhu, steps a day, opens the nation card, presses the ×3 budget step, steps a day and compares the treasury's change, then plants China's troops on Jinhu, Nangan and Magong at war and reads the battles block.

## Gotchas

- The daily change is the UI's memory of the hand before the last day ran, so it is blank after boot, a nation switch or an opened save until a day passes. It counts everything that day, gifts and builds included.
- The zoom hooks (`zoomTo`, `zoomToPoint`) and the strait view centre on the open map left of the margin; a recipe choosing a token by screen position should keep to `x < viewport width - 360`.
