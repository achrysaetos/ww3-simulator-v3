# Flows: supply to the fronts and traffic stopped at a blockade

Supplies on the move show as small, faint particles that move on the motion clock, so they stop while the game is paused (`src/ui/flows.ts`). Cargo at sea is not drawn as particles: the merchant ships on the lanes are the traffic (see [Places, rail and shipping](./places.md)), so the sea carries no lane web.

- **Supply.** Particles in a nation's ink run along the roads from the rear to its forces at a front. This happens only where the player follows that nation: its own and its allies' supply, or every nation's when watching. A force is at a front when it stands on enemy ground or next to a holder it is at war with. A supply line runs three legs back through the force's own supply network. Each leg carries the troops at the front, times the share of their food and fuel they got (`report().supplied`), and each leg back carries 0.6 of the one in front of it. A pocket cut off from home has no line back. Peacetime shows no supply lines, because no force is at a front. Supply shows only from the strait view inward.
- **Blockade.** Where a fleet at war with a lane's port holder stands in one of the lane's sea zones, the lane's traffic stops at that zone. Merchant ships that would sail past it wait in a still line on the approach, with no wake. The line is longer the more of the lane is denied, and the longest line is six ships per approach. No red line runs from the fleet to the port: the fleet and the waiting ships say it. A lane closed only by damage shows a short red stub into its port.

## Sub-features

- `flows-ships` sails merchant ships on the lanes with no track drawn under them.
- `flows-stop` stops the ships at a blockading fleet and lines up waiting ships before it.
- `flows-supply` draws supply particles from the rear to the front.

## How to get to it (user POV)

Open the map. Ships sail the lanes when the clock runs. Blockade a coast (see [Blockade](./blockade.md)) to watch them stop. Start a land war to see supply lines.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/flows.cjs`. The recipe does these steps:

1. It reads `ships()`, `flows()` and `lines()` at a wide view around Taiwan, and asserts no lane route is drawn.
2. At the whole East Asia view it drags the Eastern Theatre and Southern Theatre fleets onto Kaohsiung and confirms the war.
3. It runs a week a second for 3 seconds and reads them again: ships into Taiwan thin to under half.
4. It zooms in on a stop and reads `ships().waiting`.

## Gotchas

- `flows().stops` lists one point per stopped lane, and many lanes stop at the same fleet.
- `ships().total` counts only sailing ships, and waiting ships are in `ships().waiting`.
