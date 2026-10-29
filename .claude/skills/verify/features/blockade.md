# Blockade

Dragging a fleet diamond onto a foreign coast spreads the fleet over every sea zone touching that nation's coast within 500 km. In each zone, the share of shipping denied is the hostile navy's strength over itself plus escorts plus a floor (1,500), so a small fleet denies little. Against a nation at peace, the ring asks first, because a blockade starts a war and the target's allies join. The nation's sea lanes close, its access to imports falls within days, its output follows, and its stocks start to drain. The defender's AI may sail its fleets against the blockade and strike the blockading ships.

## Sub-features

- `blockade-ring` asks through the ring with `Blockade <nation>'s coast (war with <nation>)` against a nation at peace.
- `blockade-spread` gives one fleet order per sea zone, and the line names how many zones.
- `blockade-effect` closes the target's lanes. The blockade reads as the ring of fleets on the coast: the merchant ships on the lanes thin out, the rest wait in a line before each fleet, the cargo stops there (see [Flows](./flows.md)), and export access falls. No red line runs from a fleet to the port.

## How to get to it (user POV)

- Drag one of your fleet diamonds onto a coastal region of another nation.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Blockade.** At the whole East Asia view (scale 28), drag the Eastern Theatre and Southern Theatre fleets onto Kaohsiung, and confirm the first ring. China's fleets lie at Shanghai, Ningbo, Zhanjiang and Sanya, so the strait view shows none. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/blockade.cjs`. The what is said read `Fleet sailing to blockade Taiwan: blockading from 11 sea zones`, and the first adds `, war with Taiwan`.
- **Effect.** Run at a week a second for 3 s. Taiwan's export access falls below 0.6. It reached about 0.2 by day 21 on 2026-10-25.
- **Ships.** At a wide view around Taiwan, `ships().byNation.TWN` (the ships still sailing) falls by more than 30%. It went from 13 to 3 on 2026-10-25. The rest wait in a line before the fleets, which `recipes/flows.cjs` checks with `ships().waiting`.
- **Proof.** The `ring`, `blockaded` and `ships-thinned` screenshots, and the access and ship counts in `log.txt`.

## Gotchas

- Dragging an army disc onto the same coast offers `Take` instead. Check the badge shape before you drag.
- Taiwan usually offers peace at its first weekly review, because China holds none of its land. The offer slows the clock to a day a second, so a timed run at a week a second may cover fewer days.
- `exportAccess` in the report is the openness of the nation's import lanes, despite its name.
- Already at war, the drag sails at once with no ring.
- A refusal reads on the tag `Cannot blockade: not a foreign coast.` or `Cannot blockade: no sea the fleet can reach along that coast.`
- A lane closed by damage rather than a fleet shows a short red stub, 22 px, into its port, darker the more closed. Stubs show only for lanes the player watches (within reach of its land or forces) and only once a lane is less than 95% open. `window.game.lines().lanes` counts them.
- Output falls by the nation's export share of the lost access, not one for one. The number of sea zones depends on the region dropped on.
