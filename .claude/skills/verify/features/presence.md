# Presence: pressure in a nation's waters

A nation's forces at peace in a sea zone touching another nation's home coast intrude there (`intrudes` in `src/engine/laws/shared.ts`; in waters both nations' coasts touch, only while the intruder stands at pressure). The nation whose waters they are meets them with its wings on defend within 300 km and its fleets on patrol in or next to the zone: it pays US$0.3m a day per 1,000 intruding weight met, and the meeting formations settle lower in readiness (`presenceLaws` in `src/engine/laws/contest.ts`). China starts at pressure toward Taiwan, its floor (`LADDER_SEED` in `snapshot.ts`).

- **Footing line.** China's card (any Chinese district) reads `China presses you: none of its forces in your waters last week.` from day 0, and after a week of patrols `China presses you: 6 ships and 0 aircraft a day in your waters last week, as you reported.`
- **Weekly chronicle line**, each 7th day, never a headline, placed at a zone it pressed: `China's forces in your waters this week: 6 ships and no aircraft a day. You met all of them, at a cost of US$4.2m.` The presser hears `Taiwan met all of your forces in its waters this week: 6 ships and no aircraft a day.`
- **Bracket.** Pencil corners in China's ink round the zones of your waters it stood in during the last 7 days, two italic lines on the side away from your capital: `China · 6 ships, 0 aircraft a day` and `last week · you met all` (`src/ui/brackets.ts`). `window.game.brackets()` returns them.
- **Tokens.** A foreign force in your waters always draws its token, however small.
- **Wing card.** A formation meeting intruders shows `85%` over `ready, meeting China's patrols`.
- **AI target.** An AI nation that sees foreign forces in its waters goes watchful, why `pressure` (`react` in `will/will.ts`; tests/presence.test.ts). The player's footing is the player's.

## How to get to it (user POV)

Play Taiwan. In R1 no AI sends patrols yet (R2), so the recipe sails one: 2,000 people of China's East Sea coast guard bureau to the Taiwan Strait off Magong.

## Driving it with drive.cjs

`node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/presence.cjs play=TWN`. It orders the patrol through `window.game.sim.order`, advances 15 days with `window.game.advance`, and reads the lines, the bracket, a wing card and China's card.

On 2026-10-29 (R1) the patrol arrived on day 3; the lines read 4 then 6 ships a day at US$3.0m then US$4.2m; Zhongli's wings read 85% ready.

## Gotchas

- The counts are ships and aircraft a day averaged over the week, so a patrol that arrived mid-week reads fewer.
- The bracket rings the whole sea zone, which reaches the coast, so it sits partly over Taiwan's west coast at strait zoom.
