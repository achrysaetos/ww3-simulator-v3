# Fronts: ground held by degrees

Ground changes hands by degrees, not in one flip. The engine keeps, for each land district and each owner, how many km that owner has pushed across the district while at war with its holder (`State.push`, written by `controlLaws` in `src/engine/laws/contest.ts`). A district is as deep as the square root of its area (`depthKm`): Keelung about 12 km, Seoul 25 km, Changdo 68 km, Kaesong 102 km. It changes hands when the push reaches that depth. The map draws the front where the push has got to (`src/ui/fronts.ts`).

## Sub-features

- `push-line`. A side that has pushed into a district has its front drawn inside it: a dark red line over a soft glow, the same ink as a front on a border. The line runs across the whole district, at the pushed share of the way from the edge the push came from to the far edge. It comes from the longest border with ground the pusher's side holds, or from the coast it landed on when it holds none.
- `push-band`. The ground behind the line, back to the edge it came from, is hatched in the pusher's ink.
- `push-ease`. When the engine's push changes, the drawn line eases to its new place over about a second of real time, paused or not. A push that ends fades back toward its edge.
- `left-behind`. The border the push came from stays a front but is drawn at a third of its strength, so the line inside the district reads as where the fighting is.
- `capture-wash`. When the push crosses the district, it changes hands and washes in the taker's ink (see [Motion](./motion.md)).

## The rule behind it (engine)

In each land district where troops at war with its holder stand, the strongest such side pushes. It goes 12.5 km a day where nobody holds the district (defenders under 300 strength, or under 8% of the attackers), 3 km a day at even odds up to 25 km a day at 3 to 1, and the defender wins ground back at up to 3 km a day where it is the stronger. A side that leaves a district loses 3 km of push there a day. An occupied district with none of its occupier's troops left goes back to its own nation's people at 3 km a day, with no battle (see [Screens and unrest](./occupation.md)). Peace clears every push between the two. So an empty Keelung falls the day after troops land, and a defended Changdo takes a week or more.

## How to get to it (user POV)

Play South Korea, drag the army at Wonju onto Changdo, confirm the war and press play. The front leaves the border and moves north across Changdo over the days.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/fronts.cjs play=KOR`. The recipe gives three takes through the order shortcut (Wonju onto Changdo, Suwon onto Haeju, Seoul onto Kaesong), steps the war with `advance(1)` 14 times, waits for the line to settle after each day, and reads `fronts().pushes`. It photographs the push on its first, third and sixth day, close in on Changdo, and the whole peninsula.

On 2026-10-28 the push into Changdo first showed on day 7 and crossed 0.17, 0.38, 0.49, 0.57, 0.64, 0.71, 0.75 and 0.76 of the district on days 7 to 14 (measured from `fronts().pushes`). Kaesong held: the attack on it broke on day 7.

## Gotchas

- `fronts()` is read from the last frame. Wait about a second and a half after `advance` for the line to settle before reading `share`; `km` is the engine's value at once.
- A push shows to the player where the player's nation holds the district or is the pusher, or where it watches the ground (patrols and radar); elsewhere it is not drawn.
- The first day's push shows before the battle card for that district opens: the push is set once the day's moves have landed, and the battle is fought the next day.
