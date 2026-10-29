# A city close in

Built-up land, named sites with a hover line, dark sites and dark cities (`src/ui/city.ts`, the hover line `placeLine` in `src/ui/panel.ts`, wired in `renderBase` and `renderOverlay` in `src/ui/main.ts`).

## Sub-features

- `built-up`. From scale 220 the population grid's built-up land fades in, full at 320: land at 1,500 people a km² or more (the Degree of Urbanisation's urban centre floor, sourced) in a flat taupe, at 6,000 or more (guess) a darker core. Density is interpolated between the 10 km cells in log space, so edges are curves. Clipped to land. Under 220, nothing (the strait view is about 136).
- `blackout-built-up`. A district whose city carries a blackout mark (under half its energy needs met, as the player's nation knows it, `marks.ts`) has its built-up land drawn graphite, clipped to the district.
- `dark-site`. A damaged site's chip is covered in graphite by the share lost, under a red rim, so a wrecked one has gone dark (was pale grey).
- `fabs`. goods.json's chip fabs (TSMC's science parks, Samsung, SK hynix, Kioxia, SMIC and others) are places of kind `fab`, from scale 121 for a 38% fab. They are not engine sites and cannot be struck; they go idle when their district's grid fails.
- `hover-line`. Hovering a place (not under a token) shows one pill below it: name, what it is, and whether it works and why as the player's nation knows it. `Houshi power station · 4.2 GW of coal · working`, `... · wrecked, 0% left, struck 1 Jan`, `... · condition unseen` for a foreign site no look has caught, `... · idle for want of coal` for an own plant short of fuel, `Taichung · 2.9m people · lights out`, a city's people leaving from L8's flight mark, `Hsinchu Science Park · chip fabs making about 38% of the nation's chips (guess) · working`.

## How to get to it (user POV)

Play China, zoom close in over Xiamen (scroll until the built-up land shows), and hover Houshi power station. Strike it with Taiwan's wings (or drag your wing onto a Taiwanese plant) and watch the chip go dark and the line change. Zoom out: the layer folds away.

## Driving it with drive.cjs

`node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/city.cjs` (play=CHN). It reads `window.game.city()` (`share` 0 to 1, `dark` district names, `ms` the layer's draw time), `window.game.card()` (the hover line as last drawn) and samples canvas pixels at `window.game.screenPointAt(lon, lat)`.

On 2026-10-29: built-up Jimei sampled 205 against 231 for open land west of Zhangzhou; frame work at k 800 p50 4.4 ms still; panning, the whole frame p50 77.6 ms (headless, the base redrawn every frame, the same at k 136 without the layer) and the layer itself p50 0.2 ms, p95 0.6 ms. The first look at a new area makes its tiles once, up to 26 ms (measured).

## Gotchas

- Xiamen does not go dark when Houshi is wrecked: mainland China is one grid in the engine (4.2 of 1,328 GW), and even Fujian alone has 27.4 GW in the snapshot, so Houshi is 15% of it (measured). The recipe asserts Xiamen stays lit.
- The hover line yields to a token: a place under a formation's token shows the token's name instead.
- `city().ms` is the time of the last base render's layer, which runs when the view or the day changes, not every frame.
