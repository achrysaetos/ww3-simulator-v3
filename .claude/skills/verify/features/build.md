# Building

A nation can build on ground it holds: a power plant, a refinery, an LNG terminal (only where a sea lane lands), a port (only on a coast), an air base, a factory or arms works. Each takes its build time, its cost from the treasury a day's share at a time, and coal (for steel and cement), fuel, chips and workers from the district. A district builds one of each kind at a time.

- A finished power plant, refinery, LNG terminal, port or air base is an engine site like the snapshot's (`geo.sites`, with a condition), so it can be struck and repaired. A built power plant or refinery shares the load of its grid or nation; a built LNG terminal lands about 4 Mt of gas a year more through the lanes into its district; a built port adds landing capacity.
- A factory adds capacity, and arms works add equipment and munitions, when finished.
- An enemy air wing dropped on a site being built sets the work back, and the crews stand down the next day.
- Nations on their habits build under the same rules: power plants and refineries where they lost them, an LNG terminal when gas runs short, arms works at full war.

## Sub-features

- `build-line`: the district panel of your own ground ends with a `Build` line of chips, one for each kind you can build there now. A chip's title gives its cost and time, such as `LNG terminal · $0.4bn, about 12 months`.
- `build-here`: pressing a chip builds in that district. The toast reads `Building an LNG terminal at New Taipei: $0.4bn from the treasury over about 12 months.`
- `build-drag`: dragging a chip out of the panel onto the map highlights the district under it and shows `Build a power plant at Taichung · $1.0bn, about 3 years` beside the pointer. Over ground where it cannot go, nothing is highlighted and the grey tag says why, such as `Cannot build here: you can only build on ground you hold`. Letting go builds there or does nothing.
- `build-map`: a site under construction is drawn as its kind's mark, pale, ringed clockwise from the top in its colour by how far the work has come. It shows from scale 40. A finished one is drawn like any other site.
- `build-panel`: pressing a site under construction opens its panel with a `Being built` row (`32% · opens about Jan 2026`). The district panel lists `Building an LNG terminal` with the same value. Clicking either row opens the why-chain, which names who is building what, the build time and cost with their labels, and a strike if one set it back.
- `build-done`: the toast `The LNG terminal at New Taipei is finished.` is told once, on the day it finishes.

## How to get to it (user POV)

- Click your own district to open its panel and press a chip on the `Build` line, or drag the chip onto another district of yours.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. Run with `play=TWN`.

- **Build here and by drag.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/build.cjs play=TWN`. It zooms to New Taipei, clicks its ground, reads the chips' titles, and presses the LNG terminal chip with the real mouse, then checks the toast and `state.building`. It drags the power plant chip over Fuzhou (screenshot `drag-refused`) and then onto Taichung (screenshot `drag-tag`), lets go there, and checks the toast and that nothing was built at Fuzhou.
- **Progress, panel and why.** It fast-forwards 120 days with `advance` (the user path is already proven), finds `New Taipei LNG terminal` in `places()` with `progress` near a third, presses it, reads `Being built 32% · opens about …` in the site panel and the district rows, and clicks the row to read `Taiwan is building an LNG terminal at New Taipei` once.
- **Finished.** It fast-forwards 250 more days and checks the place's progress is 1, its condition whole, and the finishing toast.
- **Proof.** Screenshots `build-line`, `drag-refused`, `drag-tag`, `terminal-rising`, `terminal-panel` and `terminal-built`; `log.txt` has the chip titles, toasts, the place's progress and the why-chain.

Engine proofs, outside the browser: `npx vitest run tests/build.test.ts` (a terminal ends a gas shortage only once built, a strike sets the work back and its why names the strike, a factory adds capacity only when finished, a port adds landing capacity, refusals); `npx vitest run tests/plans.test.ts` (nations on their habits); `npx tsx tools/accept.ts construction`.

## Gotchas

- The `Build` line is at the bottom of a long panel; scroll the chip into view before reading its box.
- Chips are images; `panelText()` shows only the word `Build`. Read their `title`s.
- A struck site under construction loses work, not condition, so its `condition` stays 1 until it is finished.
- Each district has one place for each kind of site, near its centre, so a second power plant in the same district is refused once the first stands.
