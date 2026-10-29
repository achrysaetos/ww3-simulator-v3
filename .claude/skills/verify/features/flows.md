# Flows: cargo on the lanes and supply to the fronts

Goods on the move show as small, faint particles that move on the motion clock, so they stop while the game is paused (`src/ui/flows.ts`). The more goods move, the closer together the particles are.

- **Cargo.** Particles run along the sea tracks toward the port. Lanes that share a stretch of track are drawn as one stretch. Its density is the sum, over its lanes, of each lane's ships per world unit times that lane's share of normal cargo. Because of this a busy trunk is denser than a branch. The engine reports imports per nation and how open each lane is, but not cargo per lane. So an import lane's share is its nation's food and energy imports measured against the first day it imported, times the share of the lane left open. A coastal lane's share is how open it is. A lane that a blockade or a wrecked port closes thins and then empties.
- **Supply.** Particles in a nation's ink run along the roads from the rear to its forces at a front. This happens only where the player follows that nation: its own and its allies' supply, or every nation's when watching. A force is at a front when it stands on enemy ground or next to a holder it is at war with. A supply line runs three legs back through the force's own supply network. Each leg carries the troops at the front, times the share of their food and fuel they got (`report().supplied`), and each leg back carries 0.6 of the one in front of it. A pocket cut off from home has no line back. Peacetime shows no supply lines, because no force is at a front. Supply shows only from the strait view inward.
- **Blockade.** Where a fleet at war with a lane's port holder stands in one of the lane's sea zones, the cargo stops at that zone. Merchant ships that would sail past it wait in a still line on the approach, with no wake. The line is longer the more of the lane is denied, and the longest line is six ships per approach. No red line runs from the fleet to the port: the fleet, the waiting ships and the stopped cargo say it. A lane closed only by damage shows a short red stub into its port.

## Sub-features

- `flows-cargo` draws cargo particles on the lanes, packed by traffic.
- `flows-cut` thins and empties the cargo on a lane that is denied or whose port is wrecked.
- `flows-stop` stops the cargo at a blockading fleet and lines up waiting ships before it.
- `flows-supply` draws supply particles from the rear to the front.

## How to get to it (user POV)

Open the map. Cargo moves on the lanes when the clock runs. Blockade a coast (see [Blockade](./blockade.md)) to watch it stop. Start a land war to see supply lines.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/flows.cjs`. The recipe does these steps:

1. It reads `flows()` at a wide view around Taiwan.
2. At the whole East Asia view it drags the Eastern Theatre and Southern Theatre fleets onto Kaohsiung and confirms the war.
3. It runs a week a second for 3 seconds and reads `flows()` again.
4. It zooms in on a stop and reads `ships().waiting`.

On 2026-10-25, cargo into Taiwan fell from 611 to 171, and 48 lanes had a stop. Near the stop, 15 ships were waiting and 4 were sailing.

## Gotchas

- `flows().byNation` counts a particle once for each lane on its stretch that still carries cargo, so a shared trunk counts for every lane on it. Compare one nation's count before and after a change. Do not read it as a count of particles.
- `flows().stops` lists one point per stopped lane, and many lanes stop at the same fleet.
- `ships().total` counts only sailing ships, and waiting ships are in `ships().waiting`.
