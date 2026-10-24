# Politics

A deep nation's government can change hands. Japan, South Korea and Taiwan hold elections on their real schedules (Japan 20 July 2025, South Korea 3 March 2027, Taiwan mid-January 2028). A government loses one when national mood is well below its settled level, and an election is put off for a year while enemies hold part of the nation. Any government, China's and North Korea's included, falls once its people have stayed turned against it (national mood under a quarter) for about three months. A new government gets a lift in mood and about six months' grace, and offers peace to every enemy. For the player's nation it only offers: where an enemy's offer already stands, it leaves the choice to accept with the player. Ordinary swings between parties are not modelled, so at peace every election keeps the government.

## Sub-features

- **Next election row.** Your own region's panel shows `Next election <date>` for a nation that holds elections.
- **Turned public row.** While the public is turned against the government, the panel shows `Government  the public has turned against it` in red.
- **Toasts.** Every election, loss, postponement and fall raises a toast. Those about your nation, and any government falling, slow the clock to a day a second.
- **New government's offer.** A fallen government's successor offers peace to every enemy the next day.

## How to get to it (user POV)

Play Japan, South Korea or Taiwan and click any of your regions. Let the clock run to the election date.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Election held.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/politics.cjs`. It plays Japan, clicks Tokyo and checks `Next election 20 Jul 2025`, fast-forwards 201 days with `advance`, checks the toast `Your government won the election.`, and checks the panel now reads `Next election 20 Jul 2028`.
- **Proof.** The run's screenshots `before` and `after`, and the panel text and toasts in `log.txt`.

## Gotchas

- A fall needs months of a miserable public, which takes a long war or a long blockade. The engine tests drive it with a lowered `collapseMood`; the browser recipe does not.
- The toasts list keeps only the latest few. Read them straight after `advance`.
- Other toasts: `<nation> held its election; the government stays.`, `<nation>'s government lost the election.`, `<nation>'s election is put off while enemies hold its land.`, `<nation>'s government fell: its people turned against it.` At war, a loss or fall adds `The new government offers peace to its enemies.` (`every enemy` for yours). Any loss, not only a fall, slows the clock.
- The panel rows show only on the player's own regions.
