# Politics

A deep nation's government can change hands. Japan, South Korea and Taiwan hold elections on their real schedules (Japan 20 July 2025, South Korea 3 March 2027, Taiwan mid-January 2028). A government loses one when backing for it has fallen ten points below where the polls put it at the start, and an election is put off for a year while enemies hold part of the nation. Any government, China's and North Korea's included, falls once fewer than 15% have backed it for about three months; where no elections are held (China, North Korea) the generals remove a government whose war fewer than 30% back, after the same three months. A government falls once a crisis: the next can fall only after the public has come back near its polls or the war has ended. A new government wins over a tenth of its people, gets about six months' grace, stands down the strikes, puts taxes and the military budget back to peacetime, and offers peace to every enemy. Until that crisis ends, an AI nation whose government fell enters no war, attacks and strikes nothing, and only holds its ground while it sues. What moves those shares is in [Beliefs](./beliefs.md). For the player's nation it only offers: where an enemy's offer already stands, it leaves the choice to accept with the player. Ordinary swings between parties are not modelled, so at peace every election keeps the government.

## Sub-features

- **Next election row.** Your nation card (the nation's name in the hand) shows `Next election <date>` for a nation that holds elections.
- **Turned public line.** While the public (or the generals) are turned against the government, the `Your nation` section says how many more days it can last.
- **Chronicle.** Every election, loss, postponement and fall writes a chronicle line. Those about your nation, and an enemy's government losing or falling, slow the clock to a day a second.
- **New government's offer.** A fallen government's successor offers peace to every enemy the next day.

## How to get to it (user POV)

Play Japan, South Korea or Taiwan and click your nation's name in the margin's hand. Let the clock run to the election date.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Election held.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/politics.cjs`. It plays Japan, opens the nation card and checks `Next election 20 Jul 2025`, fast-forwards 201 days with `advance`, checks the line `Your government won the election.`, and checks the card now reads `Next election 20 Jul 2028`.
- **Proof.** The run's screenshots `before` and `after`, and the panel text and chronicle lines in `log.txt`.

## Gotchas

- A fall needs months of a miserable public, which takes a long war or a long blockade. The engine tests drive it with a raised `collapseLine`; the browser recipe does not.
- The chronicle keeps every line; read `game.chronicle()` after `advance`.
- Other lines: `<nation> held its election; the government stays.`, `<nation>'s government lost the election.`, `<nation>'s election is put off while enemies hold its land.`, `<nation>'s government fell: its people turned against it.`, `<nation>'s generals removed the government over a war its people no longer back.` At war, a loss or fall adds `The new government offers peace to its enemies.` (`every enemy` for yours).
- The row shows only in the player's own nation card.
