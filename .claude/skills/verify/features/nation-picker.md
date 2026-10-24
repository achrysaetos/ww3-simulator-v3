# Nation picker

The bar's `select#who` sets which nation the player inhabits. Fog, the panel's detail and which badges can be dragged all follow that choice. "Watch the world" removes fog and makes nothing draggable.

## Sub-features

- `picker-switch` makes another nation the player. Its regions show full detail and its forces become draggable.
- `picker-watch` with `Watch the world` shows every force exactly and every region in full.
- `picker-url` starts as a nation from the URL, as in `?play=TWN`.

## How to get to it (user POV)

- Choose an option in the bar's nation picker, or open the page with `?play=ISO`.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Switch.** Run a recipe that calls `page.selectOption('#who', { label: 'Play Taiwan' })` and then clicks Taipei. The panel shows `Public mood` for Taipei.
- **Watch.** Select `Watch the world` and read `game.badges()`. Every owner's badges appear, with exact totals.
- **Proof.** The panel text and badges in `log.txt`, with a screenshot after each switch.

## Gotchas

- There is no shipped recipe for this yet. Write one in `recipes/` when you first verify it.
