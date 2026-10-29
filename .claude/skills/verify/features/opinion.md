# Opinion

Beliefs are counts of people (`beliefs.ts`, `laws/change.ts`). This feature gives them faces and two levers.

- **Strip.** `#backs` beside the nation picker: `42% back you`, red below the protest line.
- **Voices.** A district panel of a deep nation that the player has looked at shows up to two voices (`src/ui/voices.ts`): the biggest pull on backing for the government and on the war today (`report.opinionLimit`), in a person's words with its number (`They take 40% of everything we make now.`). The speaker is one of the district's people: a pensioner or student in proportion to the age groups, otherwise a worker named for the district's sites (dock, refinery, power station), a farmer where it is sparse, or an office worker. A district whose views only drift back to the polls has no voices.
- **Relief.** `SETTING.relief`, steps of none, 1%, 2% and 3% of output a year paid to households. It covers dear living and lost work in proportion up to `reliefFull` (3%) and adds up to `reliefGain` (5 points) of backing. It cannot cover hunger or power cuts. Its cost is a spend reaction on the treasury.
- **Crackdown.** `SETTING.crackdown`, a button. While on, protests cost no work and the street cannot topple the government (generals and elections still can), but `crackdownCost` (10 points) fewer back it. A fallen government ends it.

## Sub-features

- `backs-strip`: the strip reads `N% back you`.
- `voices-tax`: at a 40% tax, Taipei's voice names the tax and its rate.
- `relief`: the top relief step reads 3% and is told as `Relief 3.0% of output from now on.`; with tax back down and relief paid, backing rises.
- `crackdown`: the button turns the setting on and off.

## How to get to it (user POV)

Press any district of your own nation. Voices sit under the rows; the levers sit in the nation card, opened from the nation's name in the hand.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/opinion.cjs play=TWN`.

On 2026-10-25 Taiwan at a 40% tax fell from 48% to 29% backing in 20 days; with tax at 14% and relief at 3% it was back at 42% after 40 more.

## Gotchas

- On the first day nothing pulls on views, so no district has voices yet.
- The voice changes speaker once a month, not daily.
