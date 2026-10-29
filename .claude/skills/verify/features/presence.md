# Presence: pressure in a nation's waters

A nation's forces at peace in a sea zone touching another nation's home coast intrude there (`intrudes` in `src/engine/laws/shared.ts`; in waters both nations' coasts touch, only while the intruder stands at pressure). The nation whose waters they are meets them with its wings on defend within 300 km and its fleets on patrol in or next to the zone: it pays US$0.3m a day per 1,000 intruding weight met, and the meeting formations settle lower in readiness (`presenceLaws` in `src/engine/laws/contest.ts`). China starts at pressure toward Taiwan, its floor (`LADDER_SEED` in `snapshot.ts`). A nation at pressure keeps a four-hull coast guard patrol in the rival's waters with no order from anyone, sailed to a fresh zone at each weekly review (`patrol` in `will/will.ts`, R2; tests/ladder.test.ts).

- **Footing line.** China's card (any Chinese district) reads `China presses you: none of its forces in your waters last week.` from day 0, and after a week of patrols `China presses you: 4 ships and 0 aircraft a day in your waters last week, as you reported.`
- **Weekly chronicle line**, each 7th day, never a headline, placed at a zone it pressed: `China's forces in your waters this week: 4 ships and no aircraft a day. You met all of them, at a cost of US$270k.` The presser hears `Taiwan met all of your forces in its waters this week: 4 ships and no aircraft a day.`
- **Bracket.** Not drawn for a nation that quarantines you: its cordon marks its ships (features/quarantine.md). Pencil corners in China's ink round the zones of your waters it stood in during the last 7 days (often two or three, since the patrol moves each week), two italic lines on the side away from your capital: `China · 4 ships, 0 aircraft a day` and `last week · you met all` (`src/ui/brackets.ts`). `window.game.brackets()` returns them, the zones under `regions`, beside any gathering bracket (features/intel.md).
- **Tokens.** A foreign force in your waters always draws its token, however small.
- **Wing card.** A formation meeting intruders shows `85%` over `ready, meeting China's patrols`.
- **AI target.** An AI nation that sees foreign forces in its waters goes watchful, why `pressure` (`react` in `will/will.ts`; tests/presence.test.ts). The player's footing is the player's.

## How to get to it (user POV)

Play Taiwan and run the clock. China's patrol sets out on day 1 and is in your waters by day 2 or 3 (seed 1).

## Driving it with drive.cjs

`node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/presence.cjs play=TWN`. It gives no order: it advances 15 days with `window.game.advance`, and reads the lines, the bracket, a wing card and China's card.

On 2026-10-29 (R2, seed 1) the lines read 3 then 4 ships a day at US$1.9m then US$2.7m; after R3 re-sourced the coast guard's crews (about 32 a hull, not 318) the same patrol costs US$193k then US$270k; the bracket on day 15 rang the zones off Tainan and Xiamen; the 6th Army Corps' wings read 85% ready.

## Gotchas

- The counts are ships and aircraft a day averaged over the week, so a patrol that arrived mid-week reads fewer.
- Which zones the patrol visits comes from the run's noise, so another seed rings other zones. Assert the bracket's zones contain the weekly line's place, not a named zone.
- On the day a patrol reaches a new zone its token and that zone's bracket corner appear the next day: presence is counted from the day's opening tally.
- The bracket rings the whole sea zone, which reaches the coast, so it sits partly over Taiwan's west coast at strait zoom.
