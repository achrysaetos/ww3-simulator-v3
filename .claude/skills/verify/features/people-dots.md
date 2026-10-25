# People dots

The map draws each region's civilians as small warm dots, clustered where its towns and cities are. At the starting view one dot stands for about 250k people; zoomed in, each dot stands for fewer, down to 40k. The dots stay in place from frame to frame. The number drawn follows the region's civilians, so dots vanish where people die, flee or join the forces, and appear where refugees arrive (up to twice the region's starting people).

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
- Inside each region, about four dots in five cluster around its centre and the hand-placed cities in `src/ui/mockup-places.ts`; the rest spread over the countryside. In the Taiwan Strait a dot stands for as few as 10k people.
