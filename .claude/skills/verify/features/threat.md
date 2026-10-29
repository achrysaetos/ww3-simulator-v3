# Nuclear threat: the top rung, felt through will

A nuclear power's threat is the footing's top rung (`FOOTING.threat`, 5), set by a footing order with `WHY.nuclear` toward a nation at peace or at war with it; only a nation with warheads may take it (`Geography.warheads`, sourced in `snapshot.ts` `WARHEADS`). While it stands, `dreadOf` (`src/engine/laws/change.ts`) pulls the war-support target of the threatened nation, its allies and partners and every nation at war with the threatener down by `dread` (0.10, guess), half where one of them threatens back; the why-chain names `LIMIT.threat`. Every people's favour toward the threatener settles as for a war. Nothing is struck.

- **AI rule** (`threaten` in `src/engine/will/will.ts`): at its review a nuclear power threatens each enemy with 100 or more troops on its home land, and withdraws 30 days after the last stood there (`State.invaded`).
- **Headline**, for every nation: `North Korea threatens you with nuclear weapons: its 50 warheads stand behind its demand that your troops leave its land. People in South Korea and United States back the war less while it stands.` It slows a running clock to a day a second. The withdrawal reads `North Korea withdraws its nuclear threat against you.`
- **Stamp** on the threatener's capital while it stands, at every zoom: `Nuclear threat 4 Jan / against you`.
- **Footing line** in the threatener's card: `North Korea threatens you with nuclear weapons since 4 Jan 2025, with 50 warheads (sourced). War support: yours 65%, 4 points down for it; United States 52%, 4 points down for it.` The points are the pull settled at each nation's pace over the days the threat has stood.
- **Lever.** A player's nation with warheads has a `Nuclear weapons` line in its nation card with a `600 warheads` chip; dragged onto another nation's land the tag reads `Threaten Taiwan with nuclear use · its people and its backers back the war less · every people thinks less of you · no bomb falls` and the ring asks. Dragged onto it again: `Withdraw your nuclear threat against Taiwan`.

## How to get to it (user POV)

Play South Korea. Take North Korean land and run the clock; within a week North Korea threatens. Or play China, open your nation card and drag the warheads chip onto Taipei.

## Driving it with drive.cjs

- `recipes/threat.cjs` (play=KOR) and `recipes/threaten.cjs` (play=CHN).

On 2026-10-29 (R6, seed 1): with 60k troops at Kimchaek, North Korea threatened on day 4; 21 days later its card read South Korea 65%, 4 points down, and the United States 52%, 4 points down.

## Gotchas

- The stamp and the card date the threat by the day the order was given; the chronicle dates its line by the day it was told, one day later.
- At war the rung word under the capital stays the war's (`full`, `limited`); the stamp carries the threat.
