# Building

A nation can build on ground it holds: a power plant, a refinery, an LNG terminal (only where a sea lane lands), a port (only on a coast), an air base, a factory or arms works. Each takes its build time, its cost from the treasury a day's share at a time, and coal (for steel and cement), fuel, chips and workers from the district. A district builds one of each kind at a time.

- A finished power plant, refinery, LNG terminal, port or air base is an engine site like the snapshot's (`geo.sites`, with a condition), so it can be struck and repaired. A built power plant or refinery shares the load of its grid or nation; a built LNG terminal lands about 4 Mt of gas a year more through the lanes into its district; a built port adds landing capacity.
- A factory adds capacity, and arms works add equipment and munitions, when finished.
- An enemy air wing dropped on a site being built sets the work back, and the crews stand down the next day.
- Nations on their habits build under the same rules: power plants and refineries where they lost them, an LNG terminal when gas runs short, arms works at full war.

## Sub-features

- `build-drag`: the treasury row of the hand (`#hand [data-hand="treasury"]`) dragged onto a district of your own highlights it, draws the chosen kind's mark under the pointer and shows `Build a power plant at Taichung · $1.0bn, about 3 years · keys 1 to 7 pick what`. While dragging, keys 1 to 7 pick a power plant, refinery, LNG terminal, port, air base, factory or arms works (`BUILD_KINDS` order); the last pick is kept for the next drag. Where that kind cannot go, nothing is highlighted and the grey tag says why, such as `Cannot build a port here: there is no coast here · keys 1 to 7 pick what`. Over another nation the same drag is a gift (see [The hand](./hand.md)).
- `build-here`: letting go builds there. The tag reads `Building an LNG terminal at New Taipei: $0.4bn from the treasury over about 12 months.` District panels carry no build chips.
- `build-map`: a site under construction is drawn as its kind's mark, pale, ringed clockwise from the top in its colour by how far the work has come. It shows from scale 40. A finished one is drawn like any other site.
- `build-panel`: pressing a site under construction opens its panel with a `Being built` row (`32% · opens about Jan 2026`). The district panel lists `Building an LNG terminal` with the same value. Clicking either row opens the why-chain, which names who is building what, the build time and cost with their labels, and a strike if one set it back.
- `build-done`: the line `The LNG terminal at New Taipei is finished.` is told once, on the day it finishes.

## How to get to it (user POV)

- Drag the treasury from the hand onto a district of yours, pressing 1 to 7 on the way to pick what.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. Run with `play=TWN`.

- **Build by drag.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/build.cjs play=TWN`. It drags the treasury onto New Taipei with key 3 (screenshot `drag-terminal`) and checks the tag, what is told and `state.building`. It drags it again over Fuzhou (screenshot `drag-over-china`, the tag offers a gift) and onto Taichung with key 1 (screenshot `drag-tag`), lets go there, and checks that nothing was built at Fuzhou.
- **Progress, panel and why.** It fast-forwards 120 days with `advance` (the user path is already proven), finds `New Taipei LNG terminal` in `places()` with `progress` near a third, presses it, reads `Being built 32% · opens about …` in the site panel and the district rows, and clicks the row to read `Taiwan is building an LNG terminal at New Taipei` once.
- **Finished.** It fast-forwards 250 more days and checks the place's progress is 1, its condition whole, and the finishing line.
- **Proof.** Screenshots `drag-terminal`, `drag-over-china`, `drag-tag`, `terminal-rising`, `terminal-panel` and `terminal-built`; `log.txt` has the chip titles, what is said, the place's progress and the why-chain.

Engine proofs, outside the browser: `npx vitest run tests/build.test.ts` (a terminal ends a gas shortage only once built, a strike sets the work back and its why names the strike, a factory adds capacity only when finished, a port adds landing capacity, refusals); `npx vitest run tests/plans.test.ts` (nations on their habits).

## Gotchas

- Press the key after the pointer is over the district and move it a pixel: the tag is redrawn on the next frame.
- A struck site under construction loses work, not condition, so its `condition` stays 1 until it is finished.
- Each district has one place for each kind of site, near its centre, so a second power plant in the same district is refused once the first stands.
