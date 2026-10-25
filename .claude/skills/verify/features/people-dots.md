# People dots

The map draws each region's civilians as small warm dots, scattered where the WorldPop population grid (`data-build/out/popgrid.json`, people per 0.1 degree cell) says people live. Zoomed out to the whole map one dot stands for about 250k people; zoomed in, each dot stands for fewer, down to 40k, which the strait view at the start already reaches. The dots stay in place from frame to frame. The number drawn follows the region's civilians, so dots vanish where people die, flee or join the forces, and appear where refugees arrive (up to twice the region's starting people).

## Sub-features

- Density: dense coasts (the Pearl River delta, northern Taiwan, Seoul) read darker than interiors.
- Zoom: zooming in shows more, finer dots for the same people.
- Change: the count follows `peopleIn(state, region)`, which excludes people in uniform.

## How to get to it (user POV)

Open the map. The dots are always on, under the force badges.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/people-dots.cjs`. It screenshots the starting view and a zoom on Taiwan. Compare the screenshots by eye: dots must be visible on land, denser on populous coasts, and finer when zoomed.

## Gotchas

- Dots are drawn before badges, so a big badge hides the dots under it.
- Each region's dots are drawn from the population cells inside it, split four ways at the coast so they stay ashore, then checked against the region's outline. A region too small to hold a cell spreads its dots evenly over its outline. In the Taiwan Strait a dot stands for as few as 10k people.
- Dots are placed once at boot from a seeded generator per region, so every load draws the same dots.
