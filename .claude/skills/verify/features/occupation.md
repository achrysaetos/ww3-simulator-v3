# Screens and unrest

Ground an army leaves is not left bare, and ground it takes is not held for free. A move that would take its side below a screen's strength on held ground next to the enemy leaves a screen behind. Under an occupier, the people who resist cost it: a garrison too small for them loses people, the district gives it no output, and supply drawn through it is cut. None of this is a battle.

## Sub-features

- `screen-tag`. While dragging troops off held ground next to enemy ground or enemy push, the tag ends `· leaves a screen in Wonju (2,042)`, or `· leaves screens in X and Y (3k)` when the group stands in several such places. It reads `plan()` (`screens`, from `screenFor` in `src/engine/orders.ts`).
- `screen-left`. When the move sets out, the largest formation leaving splits off a screen by a reaction under its order: `max(screenFloor 500, screenPerKm 20 x depthKm)` troops, at most `screenShare` (a tenth) of those leaving, all guesses. It is named `Screen of <formation>` and stands on hold. Troops of an ally staying there (the US at Suwon) count as holding the district, so no screen is left. A screen that moves on leaves none of its own. Back beside its formation it rejoins it.
- `panel-unrest`. A district the player's nation occupies shows `Unrest  250k resisters; your garrison of 1,802 is short of the 5,007 it needs`, or `holds them down`. Resisters are the people times the share loyal to their own nation times the share backing its war. The garrison needed is `garrisonPer` (20 per 1,000 who resist, after Quinlivan 1995, recalled) times the resisters.
- `unrest-cost`. Short of that, the garrison loses `resistLoss` (0.5%, guess) of its people a day times its shortfall (law `resistance`), the district's output for its occupier falls by the shortfall share (`workFactor`), and formations refilling from it get that share less. No battle record is made.
- `home-push`. An occupied district with none of its occupier's troops left goes back to its own nation by push at `coveredKmPerDay` (3 km a day), so Kaesong (102 km deep) returns in 34 days. The capture has no order.

## How to get to it (user POV)

Play South Korea, drag the army along the border onto Changdo and confirm the war; the tag names the screen, and Wonju keeps a small token once the advance has gone. Play China, drag the Fuzhou army onto Keelung and confirm the war; once Keelung falls, click its ground for the unrest line.

## Driving it with drive.cjs

`node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/screens.cjs play=KOR` and `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/unrest.cjs play=CHN`.

On 2026-10-29 the Changdo drag tag read `leaves a screen in Wonju (2,042)`; the last of the 121k waiting on Wonju's roads left on day 9, leaving `Screen of II/III Corps Artillery`, 2,042 troops on hold. Keelung fell on 5 January to 1,802 Chinese troops and read `250k resisters; your garrison of 1,802 is short of the 5,007 it needs`, output 18% of capacity (measured from the recipes' logs).

## Gotchas

- At peace no screen is planned: the rule needs an enemy at war. Start the war with a first drag before reading a screen on the tag.
- Below scale about 250 a district's formations share a badge; zoom to 300 to click a screen's own token.
- `tests/occupation.test.ts` proves the engine side with scripted orders: the screen, the ground staying taken, an abandoned Kaesong going back by the push rule with no battle, and a thin Seoul garrison bleeding with output under a tenth.
