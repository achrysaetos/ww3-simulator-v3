# Quarantine: a rival's energy shipping inspected, short of war

A blockade order with `quarantine: true` (`orders.ts`) from a nation at peace with the coast's holder spreads its fleets over the coast's sea zones as a blockade does, sets its footing toward the holder to `quarantine` (`FOOTING.quarantine`, above pressure) and declares no war. Toward a nation it is already at war with it is a blockade, and the note says so. In each zone of the target's waters, sea control (`navalDenial` in `src/engine/laws/sea.ts`) weighs the quarantiner's ships against the target's own, its allies' and its partners' ships there plus `inspectFloor` (160 sailor-equivalents, guess): `inspected = inspecting / (inspecting + escorts + inspectFloor)`. Each lane reports `laneInspected` (`DayReport`), and the flow law turns back that share of crude, fuel, gas and coal bound for the target (`ENERGY` in `goods.ts`, `LIMIT.quarantine`); food and chips pass. The quarantiner's favour with the target's people settles as for a stopped trade (`cutHit`), half for its allies and partners. The footing falls back to the quarantiner's floor (China's is pressure) by a footing order.

- **Ring.** A fleet dropped on a foreign coast at peace, not a friend's, asks `Quarantine Taiwan's energy (not war)` or `Blockade Taiwan's coast (war with Taiwan)`. The tag reads `Quarantine or blockade Taiwan's coast · ...`. The drop says `Fleet sailing to quarantine Taiwan: quarantining from 11 sea zones, not war.`
- **Headline** (target): `China quarantines your energy shipping: its ships inspect the tankers bound for your ports and turn them back. Food and other goods pass. It is not war.` The quarantiner hears the same as a plain line.
- **Weekly line**, every 7th day of the quarantine, never a headline: `Quarantine, week 2: China turned back 99% of the tankers bound for you. Your LNG lasts under a day and your oil 109 days; your grid meets 100% of need.` The quarantiner reads `Quarantine of Taiwan, week 2: you turned back ...`.
- **Cordon** (`src/ui/cordon.ts`): a dashed pencil curve in the quarantiner's ink round the target's land, past each zone of its waters the quarantiner's ships stand in, with one italic line east of it: `China's quarantine · 99% of tankers turned back`. Drawn for a quarantine the player runs or suffers, or all when watching. It replaces the presence bracket for the same ships. `window.game.cordons()` returns owner, target, zones, whether it closes and its words.
- **Ships.** Merchant ships on the target's lanes thin by 65% of the inspected share (guess: tankers and bulk carriers are most of them) and queue at the first zone where the quarantiner stands (`src/ui/flows.ts`).
- **Footing line** in the quarantiner's card: `China quarantines your energy shipping since 1 Jan 2025: 82% of the tankers bound for you were turned back yesterday. It is not war.`
- **Lever.** The quarantiner's card of the target has `Lift the quarantine of Taiwan`, a footing order back to its floor. The fleets stay where they are until moved.
- **Why-chain.** A port's gas row asks `goodsCause`, which names `China's quarantine turns back 99% of the energy cargo bound for Kaohsiung; food and other goods pass. It inspects tankers in ..., where nobody escorts them.`

## How to get to it (user POV)

Play China. At the East Asia view drag the Eastern Theatre's fleet diamond onto Kaohsiung and press `Quarantine Taiwan's energy (not war)`. Run a week.

## Driving it with drive.cjs

- `recipes/quarantine.cjs` (play=CHN) drags, picks the ring item, runs 21 days and reads the chronicle (LNG days by week), the cordon and, up to 30 days more, the first dark city.
- `recipes/quarantined.cjs` (play=TWN) gives China's order through `window.game.sim.order`, reads the headline, the cordon and no bracket, the weekly line and China's Footing line, then plants 3,000 Taiwanese sailors in each cordon zone and asserts the turned-back share falls by more than half.

On 2026-10-29 (R3, seed 1): with the Eastern Theatre's fleets the cordon passed 11 zones and turned back 99%; LNG read 7 days in week 1 and under a day in week 2; Taipei went dark on day 44 with the grid at 68%. With the East Sea coast guard alone 82% were turned back in week 1, and 24% once Taiwan's escorts stood in the zones.

## Gotchas

- The cordon and the share are read from the quarantiner's ships where they stand, so a fleet still sailing draws no cordon for its zone yet.
- The grid holds near 100% for about two weeks after the LNG runs out while plants burn their own stocks and coal; the blackout mark needs a region under half its energy need.
- A player's footing is the player's: an AI target goes watchful at the intruders in its waters, but readiness and escorts in answer are R4.
