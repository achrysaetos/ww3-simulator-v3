# Blockade

Dragging a fleet diamond onto a foreign coast spreads the fleet over every sea zone touching that nation's coast within 500 km. Shipping to that nation through zones the fleet holds is denied. Against a nation at peace, the ring asks first, because a blockade starts a war. The nation's export access and imports fall within days, its output follows, and its stocks start to drain.

## Sub-features

- `blockade-ring` asks through the ring with `Blockade <nation>'s coast (war with <nation>)` against a nation at peace.
- `blockade-spread` gives one fleet order per sea zone, and the toast names how many zones.
- `blockade-effect` closes the target's lanes. They show as red lines, and its export access falls.

## How to get to it (user POV)

- Drag one of your fleet diamonds onto a coastal region of another nation.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Blockade.** Drag the fleets nearest Quanzhou, Shanghai and Guangzhou onto Kaohsiung, and confirm the first ring. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/blockade.cjs`. The toasts read `Fleet sailing to blockade Taiwan: blockading from 11 sea zones`.
- **Effect.** Run at a week a second for 3 s. Taiwan's export access falls below 0.6. It reached about 0.08 by day 9 on 2026-10-24.
- **Proof.** The `ring` and `blockaded` screenshots, and the access values in `log.txt`.

## Gotchas

- Dragging an army disc onto the same coast offers `Take` instead. Check the badge shape before you drag.
- Taiwan usually offers peace at once, because China holds none of its land.
