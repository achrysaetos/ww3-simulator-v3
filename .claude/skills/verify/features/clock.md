# Clock

Time runs on one clock. The bar's buttons set it to paused, a day a second, a week a second or a month a second, and space toggles between paused and a week a second. The clock slows itself to a day a second, only if it runs faster, on a capture involving the player (every capture in `Watch the world`), a new peace offer to the player, a nation going to war or making peace with it, a player order that ends impossible, the player's own elections, and an enemy's government losing an election or falling. Trade stopping, and captures elsewhere that the player only sees, line without slowing it. The verb ring pauses it, and nothing resumes it when the ring closes.

## Sub-features

- `clock-speed` makes each speed button advance the date at its rate.
- `clock-pause` makes pause stop the date.
- `clock-space` toggles the clock with the space key.
- `clock-slow-on-capture` drops the clock to a day a second on a capture involving the player, with a `<Region> taken by X from Y.` line. A paused clock stays paused.
- `clock-slow-on-offer` does the same when a nation offers the player peace.
- `clock-ring-pause` pauses the clock while the verb ring shows (driven by `recipes/drag-order.cjs`).

## How to get to it (user POV)

- Click the bar's buttons. Press space with focus on the page.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Run fast.** Click `button[data-speed="30"]` and wait 2 s. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/clock.cjs`. `#date` moves from `1 Jan 2025` to about 2 March, and the day count is 40 or more.
- **Pause.** Click `button[data-speed="0"]`. The day count does not change over 0.7 s.
- **Proof.** The date change and day counts in `log.txt`, and the `paused` screenshot.

## Gotchas

- Each frame counts at most 0.25 s and steps at most 5 days, and the excess is dropped, so a slow machine runs a month a second slower than 30 days a second.
- `button[data-speed="1"]` is a day a second. Space pauses from any speed, and from paused goes to a week a second.
- In `Watch the world` the offer, war, peace and trade chronicle lines do not fire; captures and elections still do.
