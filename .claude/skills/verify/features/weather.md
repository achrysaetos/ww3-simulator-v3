# Weather at sea

The season table in `src/engine/season.ts` sets what share of a calm day's landings and sea lift each sea allows. `src/ui/weather.ts` draws it on the water, under the land.

- **Monsoon.** Straight streaks laid along the northeasterly, drifting southwest.
- **Typhoon season.** Short curled arcs.
- **Early-summer rains.** Short grey dashes, a fog.
- **Calm, or at or above the crossing window (85% of a calm day).** Nothing.

The density is the season's lost share: every cell is drawn at 30% of a calm day or worse, none at 85%. Cells sit on a world grid that follows the zoom in powers of two, so streaks hold still while the map pans and drift with the motion clock.

## Sub-features

- `january`: the strait is streaked; the date bar says heavy seas.
- `april`: the strait is clear; the date bar says crossing window.
- `august`: curled arcs; the date bar says typhoon season.

## How to get to it (user POV)

Look at any sea. Run the clock through the year.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/weather.cjs play=CHN`. `window.game.weather()` returns the streaks drawn in the last frame.

On 2026-10-25 the strait view drew 954 streaks on 1 January, 0 on 15 April and 613 on 13 August.

## Gotchas

- Typhoon season is drawn as a season, not as single storms: the engine has no storm tracks.
