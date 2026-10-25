# The war in motion: moving formations, sorties, strike flashes and fronts

The engine steps whole days. Between days the map moves what the war is doing so that a player sees it happen (`src/ui/motion.ts`, `src/ui/fronts.ts`).

Motion runs on its own clock, which follows the game clock. It stands still while the game is paused, and it runs a little faster as the days run faster: 1.5 seconds of motion per real second at a day a second, about 2.6 at a week a second and 3.5 at a month a second. Formations on the move are tied to the day itself: each one moves over the day from where it was drawn to where the engine has put it.

The map adds detail as you zoom in. At the East Asia view only the fronts, the large columns and the raid marks show, and nearby raid marks merge. At the strait view, jets on the raids and supply particles show faintly. Close in, they show at full strength.

## Sub-features

- `motion-convoy`. A group with a `move`, `take` or `give` order travels along its path as a smaller chip in its nation's ink, with a short line in that ink behind it. Its forces leave the badge of the region where the engine counts them. Troops crossing water show the ship glyph with a white wake, so a landing reads as boats crossing. A column the player ordered always shows. Below scale 100, columns of one owner and arm within 90 px of each other share one chip, drawn at the biggest with its line. A foreign column shows only where the player watches its ground. Only the player's own orders draw an arrow: a thin dashed line from the column's current position, fading over 20 days from the order to 30% strength. Habits and foreign orders draw none; their columns show the move.
- `motion-paused`. While paused, every column, sortie, particle and front stays still.
- `motion-sortie`. A raid flies one to three jets in the striker's ink out to the target and back along a curve from where its planes come from on average, whether or not its arcs are drawn. One jet flies for a raid of fewer than 10 planes, two for fewer than 100, and three above that.
- `motion-flash`. Each strike the player can see flashes where it lands. A hit shows an orange burst with a red ring that widens. A strike with nothing left to hit shows a grey puff. The damage stays on the place's mark (see [Infrastructure](./strike-site.md)).
- `front-line`. A land border between two holders at war is drawn as a front: a dark red line over a soft band that slowly changes strength. The band is wider and changes faster where either side is fought over today. A new front segment fades in over about a second, and a segment that is no longer a front fades out. This makes a front that moves over the days visible. The dashed national border is not drawn where a front is.
- `contested`. Land fought over today, or held by a nation with troops at war with it standing on it, gets fine diagonal strokes in the attacker's ink. Sea zones are not hatched.
- `capture-wash`. A captured district washes in the taker's ink and fades over about 2.5 seconds.

## How to get to it (user POV)

Drag a formation to give it an order (see [Drag orders](./drag-order.md)) and press play. Drag an air wing onto an enemy site to strike it. Any land war draws its front.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/motion.cjs`. The recipe does these steps:

1. It drags China's Quanzhou army onto Taipei and confirms the war.
2. At a day a second, it reads `convoys()` until the same column is drawn at two different points.
3. It pauses and checks that the day and every column stay the same over 600 ms.
4. It drags an air wing onto the Taizhong Taichung plant and polls `flashes()` until a flash is drawn.
5. It switches to North Korea in the picker, drags its army nearest Suwon onto Suwon, and confirms the war.
6. It checks that `fronts().fronts` grows.
7. It adds two takes with `order` and steps the days with `advance` until a Korean region is listed in `fronts().contested`.

On 2026-10-25 the landing moved from (700, 450) to (703, 453) between two frames 100 ms apart, at sea as boats. Paused, it stayed at (778, 511). One strike flash was drawn. Three front segments appeared by day 12, and Wonju was contested on day 39.

## Gotchas

- `convoys()` gives the drawn position, which runs up to a day behind the engine: `here` and `next` are the engine's regions, and `pos` is the drawn path index plus the share of the hop.
- A column's chip comes from `badges()` with `moving` set to the order's id, and to -1 for a standing formation. Its `regions` is the region where the engine counts the forces, so dragging the chip issues a new order from that region.
- `fronts().contested` lists every contested region the player sees, and that can include another war's regions. Filter by holder.
- A flash lasts 1.6 seconds of motion, about one real second at a day a second. Poll for it rather than sampling once.
