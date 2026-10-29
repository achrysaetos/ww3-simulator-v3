# Nation picker

The bar's `select#who` sets which nation the player inhabits. Fog, the panel's detail and which badges can be dragged all follow that choice. "Watch the world" removes fog and makes nothing draggable.

## Sub-features

- `picker-switch` makes another nation the player. Its regions show full detail and its forces become draggable.
- `picker-watch` with `Watch the world` shows every force exactly and every region in full, with no tint, nation controls or diplomacy, a chronicle line for every capture and every election, and none for peace offers, war or trade.
- `picker-url` starts as a nation from the URL, as in `?play=TWN`.

## How to get to it (user POV)

- Choose an option in the bar's nation picker, or open the page with `?play=ISO`.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Run.** `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/nation-picker.cjs`.
- **Switch.** It selects `Play Taiwan` and clicks Taipei. The panel shows `N% back the government`; the nation's name in the hand opens Taiwan's nation card with the tax slider.
- **Watch.** It selects `Watch the world`, clicks Taipei, and the panel shows `N% back the government` with no nation controls or diplomacy line, and no aim or hand in the margin. A drag from a Chinese badge gives no order.
- **Proof.** Panel text and the intent count in `log.txt`, and a screenshot after each switch.

## Gotchas

- `game.badges()` totals for foreign forces are what the player's nation believes, with `age` the days since that look; in `Watch the world` they are exact. Log `game.truth(name, iso)` beside them to show the difference.
- The nation you leave goes on by habit, and the one you pick stops offering peace and aid by itself.
- An unknown `?play=` code watches the world; a thin nation's code makes it the player with no matching picker option.
- With no `?play=` the page plays China.
