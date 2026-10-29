# The hand

The hand (`#hand`, in the margin under the aim) counts what the nation spends: the treasury, its reservists, missiles and interceptors. The treasury and the reservists are levers as well as counts. The player presses one, carries it onto the map and lets go, and the count falls as the world spends it. Missiles and interceptors are spent by the formations that hold them (air wings, rocket brigades and batteries; see [Air strikes](./strike.md)), so their rows stay counts.

- **Treasury onto another nation.** A gift of `giftShare` (0.25% of the giver's output, guess) through the `aid` order. The tag reads `Give Japan $46.8bn from your treasury`; the money leaves at once and the told line says how its people took it.
- **Treasury onto your own district.** A building through the `build` order. Keys 1 to 7 pick the kind while dragging (power plant, refinery, LNG terminal, port, air base, factory, arms works), and the last pick is kept. The tag reads `Build a factory at Quanzhou · $1.0bn, about 18 months · keys 1 to 7 pick what`, and the treasury pays a day's share at a time. See [Building](./build.md).
- **Reservists onto your own town.** A battalion through the `raise` order: `BATTALION` (600, guess) reservists of the nation's pool, called up in that district over `raiseDays` (30, guess) at `reservistCostUsd` each ($20,000, guess). The tag reads `Raise a battalion of 600 reservists at Quanzhou · 30 days · $12.0m from the treasury`. A token of its own at the town reads `Forming 0 of 600`, `Forming 200 of 600` ten days on, and is always named. Its card names the `Quanzhou Reserve Battalion` with `200 of 600 · reservists reported, all by 30 Jan 2025`. Once formed it is an ordinary formation named for its town. Refused on ground that is not your own home land, while a battalion already forms there, or with fewer reservists left than it needs.
- **Budget steps.** Under the treasury row, `×0.5 ×1 ×2 ×3` of the peacetime military budget, the one in force marked. A press is a `change` order and is told as `Military budget ×3.0 from now on.` Tax and relief are steps in the nation card the same way.

There is no slider anywhere and no build chip in a district card.

AI nations raise through the same order: at war, at each review, a nation that sees at least `INVADERS` (100) enemy troops on its home land raises one battalion in the district of its own beside the most of them (`raise` row of the will's agenda). At peace nobody raises.

## Sub-features

- `hand-gift`: the treasury dropped on Fukuoka gives Japan money; the treasury falls by the gift at once.
- `hand-build`: the treasury dropped on Quanzhou with key 6 builds a factory.
- `hand-raise`: the reservists dropped on Quanzhou raise a battalion; `Forming N of 600` grows 20 a day and the hand's reservists fall as much; after 30 days the battalion stands with its 600.
- `hand-refused`: the reservists over Taichung read `Cannot raise a battalion here: battalions are raised in your own towns`.
- `hand-steps`: the ×3 step spends the treasury faster the next day and is marked.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/hand.cjs` (`play=CHN`). It drags each hand row with the real mouse, pressing keys on the way, reads `window.game.tag()` and `window.game.hand()` (the hand's counts), fast-forwards with `advance` once the drop is proven, and reads `labels()` and `badges()` for the forming token and the battalion.

## Gotchas

- Press a key after the pointer is over the district and nudge it a pixel; the tag is redrawn on the next frame.
- After forming, a 600-person battalion is under the strait view's size bar for a token of its own; zoom to 240 or more to see it alone.
- Under a raised budget the call-up tops up every formation at home, the battalion too once formed, so it can hold a little over 600.
