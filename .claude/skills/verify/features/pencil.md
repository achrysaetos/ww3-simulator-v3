# The commander's pencil

The player's own live orders draw as a pencil road on the atlas (`src/ui/pencil.ts`). Orders a posture gave draw in lighter pencil and write nothing. Habits and other nations' orders are never drawn: the player sees those through intel brackets and the tokens that move.

- **Road.** From the order's rearmost wave (or a group on its way, from where it is now) along the rest of its path, in two graphite strokes with an arrowhead at the end. A single sea zone between two shores is crossed straight, since its centre can lie far out to sea.
- **Beach.** Three ticks across the road about where it meets the beach, while troops are still to cross.
- **Arrival.** Once per place sent to, an upright pencilled box above the place reads the plan's arrival from `intent.eta`: `Ashore 2 Jan` for a landing on the place itself, `Arrives …` otherwise, with `last wave 3 Jan` under it when the waves land apart, `lands at <beach>` when the beach is another district, and `N days late` once the plan's last day has passed with waves still to cross.
- **Knot.** Where the troops wait (`intent.stall`), a loop over the tokens and the stall words beside it: `Waiting on lift at Quanzhou: it carries 8.0k a day; 5.8k wait`.
- **End.** When the order ends, the road goes and a rubber stamp stands at the place for `STAMP_FULL_DAYS` (30, guess): `Taken`, `Ashore`, `Handed over`, `Beaten off`, `Beaten back`, `Ended` or `Called off`, with the day and a line on why (`3 days late`, or the reason it ended). A plain move that arrives gets no stamp. An order that ended in a battle is told by the battle's own stamp (scars.md) a day later. Orders given before the game was opened end unstamped.
- **Over the tokens.** Every stamp, arrival and knot is set over the tokens at the first of a few spots that no token and no earlier words cover (`layoutWords` in marks.ts). Formation names avoid them.
- **Zoom.** The road draws at every scale; its words from scale 45, as stamps do.

## Hook

`window.game.pencil()` returns `{ routes, written, words }`: each road (`intent`, `to`, `posture`, `beach`, `points`), the words the pencil writes by place (`kind` `arrival` or `knot`, `region`, `text`), and every stamp, arrival and knot laid on the map last frame with its screen `box`. `badges()` carries each token's `kit` and screen `box`.

## Driving it with drive.cjs

`node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/pencil.cjs` (play=CHN). It drags the Quanzhou army onto Jinhu and confirms the war, checks the road, the beach and the arrival against `intent.eta`, advances a day for the knot, reloads as Taiwan to check China's orders draw nothing, then lands on Jinhu again by `order` and runs it to its end, and checks the 614 Brigade's launcher silhouette.

## Gotchas

- `intent.eta` is the plan when the order was given. It is never revised, so a late landing's arrival box keeps the planned day while the knot says why it is late.
- The knot sits at the waiting district's centre, usually under its token, so its loop is drawn at the head of its words.
