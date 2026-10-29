# Intelligence and wars of choice

AI nations start wars on their own, rarely, with a motive (`press` in `src/engine/will/will.ts`, `opening` in `will/stakes.ts`). There are no dice. The rival sees it coming through the intelligence line.

- **Pressing a claim.** A nation whose constitution claims another's land (`CLAIMS` in `aims.ts`: China on Taiwan, the two Koreas on each other) sets an aim on a claimed front when its people back a war, it dropped no aim in the last year, the defenders it has seen there are outnumbered 1.5 to 1, and the opening reads at least 2: its sea and air weight within air range of the rival's capital over the rival's and each backer's, at the level it predicts each backer would fight. The US is predicted from its published war poll (48%, Reagan survey Nov 2024) within its margin and wander, against 45%; below it the US reads as limited.
- **Buildup.** On the next review it moves half the troops beside its staging ground there.
- **War or stand-down.** After 60 days, with the opening still at 2, 3 to 1 land odds as it sees them, the sea and the crossing window in its favour, it takes the aimed district. It drops the aim when the opening falls under 1.6, after 240 days, or when its people stop backing a war.
- **Intelligence line.** Every foreign nation's panel (a district of theirs) has an `Intelligence` line from `rivalSeen` in `knowledge.ts`: the rival's region within a landing's reach of your land where the troops and sailors you have seen are at least 1.5 times, and 5,000 more than, what you usually see there (your first close look, settling over 180 days toward what you see while you are not ready toward that rival), beyond 150 km of your shore only with 20,000 sailors or more, and more than you hold on your land across from it; your land across from it, how fresh the look is, and a confidence (high within 7 days with a watched look, moderate within 30, else low). With nothing seen it says `No gathering seen across from your land.` A nation's coast sees the shore across the water within 150 km. Both sides of a claim, any nation at a footing above calm, and their allies and partners keep their pictures day by day (`involved` in `knowledge.ts`).

## Sub-features

- `no-sign`: in the untouched world on seed 1 China reads the US in full and the line shows no gathering.
- `aim-seen`: with the US partnership cut, China presses on Wuqiu, gathers at Quanzhou, and Taiwan reads the gathering with high confidence.

## How to get to it (user POV)

Press any district of another nation. The line sits under the stance and the favour line.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/intel.cjs play=TWN`.

On 2026-10-28, see the W5 report for the latest reading.

## Gotchas

- Cutting a partnership is setup only (it writes `geo.partners`); there is no order that does it.
- In the untouched world on seed 1 (the default) China never presses. Seeds 3, 4, 5, 7 and 8 see a press within two years (decisions.tsv, will-w5).
