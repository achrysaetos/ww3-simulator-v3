# Intelligence and wars of choice

AI nations start wars on their own, rarely, with a motive (`press` in `src/engine/will/will.ts`, `opening` in `will/stakes.ts`). There are no dice. The rival sees it coming through the intelligence line.

- **Pressing a claim.** A nation whose constitution claims another's land (`CLAIMS` in `aims.ts`: China on Taiwan, the two Koreas on each other) sets an aim on a claimed front when its people back a war, it dropped no aim in the last year, the defenders it has seen there are outnumbered 1.5 to 1, and the opening reads at least 2: its sea and air weight within air range of the rival's capital over the rival's and each backer's, at the level it predicts each backer would fight. The US is predicted from its published war poll (48%, Reagan survey Nov 2024) within its margin and wander, against 45%; below it the US reads as limited.
- **Buildup.** On the next review it moves half the troops beside its staging ground there.
- **War or stand-down.** After 60 days, with the opening still at 2, 3 to 1 land odds as it sees them, the sea and the crossing window in its favour, it takes the aimed district. It drops the aim when the opening falls under 1.6, after 240 days, or when its people stop backing a war.
- **Intelligence line.** Every foreign nation's panel (a district of theirs) has an `Intelligence` line from `rivalSeen` in `knowledge.ts`: the rival's region within a landing's reach of your land where the troops and sailors you have seen are at least 1.5 times, and 5,000 more than, what you usually see there (your first close look, settling over 180 days toward what you see while you are not ready toward that rival), beyond 150 km of your shore only with 20,000 sailors or more, and more than you hold on your land across from it; your land across from it, how fresh the look is, and a confidence (high within 7 days with a watched look, moderate within 30, else low). With nothing seen it says `No gathering seen across from your land.` A nation's coast sees the shore across the water within 150 km. Both sides of a claim, any nation at a footing above calm, and their allies and partners keep their pictures day by day (`involved` in `knowledge.ts`).

- **Footing line.** Above the intelligence line, `Footing` says where the nation stands toward each nation it is not calm toward, and why (`standingLines` in `src/ui/panel.ts`): its footing since the day it changed, with the gathering it says it saw from its own picture; `presses its claim on you: its constitution claims your land` once you can see its forces gather; or the war it fights and its reasons (`stake` through its own eyes). Calm toward all, it says `Taiwan is calm toward every nation.` China stands at pressure toward Taiwan from the first day, its floor, so its line reads `China presses you: ...` with last week's count of its forces in your waters (features/presence.md).
- **Chronicle lines** (`src/engine/chronicle.ts`, from `report.words`): a warning (`United States warns China: it has seen 37k troops ... gather at Quanzhou, across from your Jinhu, up from the 18k it usually sees there.`), watchful (`is watching`), a stand-down (`United States stands down toward China.`), a claimant's stand-down with its reason (`China stands down its forces at Quanzhou: United States would fight with air strikes from its bases, so the sea and air near your land would not be its own.`; or it pressed 8 months without its moment to strike, or too few of its people back a war), and each war entry with its reasons. A claimant's stand-down is told only once you can see its forces gather, as the press line. Told when the speaker or the one spoken to is you, an ally or a partner. Headlines (`big`): what is said to you, an entry beside you, and a warning given over a gathering against your land (the US warning China over Jinhu, when you play Taiwan); the rest are lines.
- **Gathering bracket** (`src/ui/brackets.ts` `intelBrackets`). The same reader as the intelligence line (`rivalSeen` against your own land): pencil corners in the rival's ink round the place it gathers, with `China · 36k troops and 2,700 sailors on warships, up from 19k` and `seen today · within 10% · confidence high` on the side away from your land: the count is as close as the look that took it (30% from open sources, 20% from strikes, 10% by patrols and radar, 5% by a reconnaissance flight, features/levers.md), and the corners stand wider of the place the looser it is. One per rival; gone once the line says no gathering. `window.game.brackets()` returns it with the presence brackets (`regions` is the place, or the sea zones).
- **Footing word under a capital.** A rival's level toward you, as its Footing line reads it (`levelSeen`), when it is `watchful`, `ready`, `pressing` or `quarantine`: in its ink, in italics under its capital's name (`drawLabels` notes in `src/ui/paint.ts`). Calm, pressure (its own bracket) and war (its fronts) say nothing. A noted name is never dropped for want of space. `window.game.footings()` returns owner, capital, word and screen point.

## Sub-features

- `no-sign`: on seed 10 at the start China shows no gathering and stands only at its floor, pressure on Taiwan.
- `aim-seen`: on seed 10 China presses on Wuqiu from day 106 and gathers at Quanzhou; on day 118 Taiwan reads the gathering with high confidence and China's footing line says it presses its claim.
- `warn-surge`: on day 122 the United States warns China, naming the gathering across from Jinhu, and its fleet and wings set out from its home at the east edge.
- `bracket`: on day 118 one bracket in China's ink rings Quanzhou, its words the intelligence line's count, normal, age and confidence; Beijing reads `pressing` at the region view (k 26); the US warning on day 122 is the headline.
- `stand-down`: China stands down on day 162 (R2; 155 before China's coast guard patrols), its line naming Quanzhou and why, and the United States on day 171, nine days later, told in a chronicle line; the recipe waits up to 21 days after China's stand-down for it, then no gathering shows and China is back at its floor.

## How to get to it (user POV)

Press any district of another nation. The line sits under the stance and the favour line.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/intel.cjs 'play=TWN&seed=10'`. For a footing with its gathering, `recipes/footing.cjs` (play=CHN) drags the Eastern Theatre's army onto Quanzhou and reads Taiwan's warning and panel.

On 2026-10-29 (W9) the run gave the days above. On 2026-10-29 (L6) China stood down on day 176 and the US on day 185; the bracket on day 118 read 36k troops and 2,700 sailors, up from 19k. `recipes/footing.cjs` also asserts `ready` under Taipei.

## Gotchas

- In the untouched world on seed 1 (the default) China never presses. Seeds 10, 11, 12, 14, 15 and 18 press and are deterred (decisions.tsv, homes-w3). Every line stays in the chronicle.
