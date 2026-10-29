# Beliefs

Each region's people hold three beliefs, each a share of them, about their home nation whoever holds the region. They are `N% back the government`, `N% back the war` (at peace `N% would back a war to defend <nation>`) and `N% see themselves as <people>`. Each starts at a real poll's share: TPOF, INDSR and NCCU for Taiwan, NHK for Japan, Gallup Korea and the Korea National Defense University for South Korea. China's and North Korea's are labelled guesses. Backing for the war rallies when a nation goes to war, then falls with the log of its casualties per million (less for a nation defending its own land), with hunger and with land lost. It rises a little with land won and in bombed regions. Backing for the government follows the same rally and falls with hunger, fuel and power shortages, dear food, fuel and gas (up to a doubling of living costs), lost work, taxes, printed money, a lost capital and a war its people have turned against. A people defending against a war it did not start lays most hardship at the attacker's door: only a quarter of it (`blameAttacked`, guess) counts against its own government, so a blockade alone rarely brings protests. Shares move at a pace set by the nation's press freedom, about 40 days in Taiwan and 130 in China. Below 25% backing the government, protests and strikes cut output. Below 40% backing the war, call-ups slow, and below 30% soldiers desert to their capital as civilians.

## Sub-features

- **Belief rows.** Your own region's panel lists the beliefs as sentences, each with `rising`, `falling` or `steady`. A row turns amber or red as its share nears or passes the line where people act. The identity row shows under an occupier and in Taiwan, where polls find a rival identity.
- **Why-chains.** Clicking a belief row opens its why-chain: the share, the biggest pull on it today (a poll it drifts back to, a rally, casualties, hunger, a price that rose, protests), and the chain from there.
- **Nation summary.** The `Your nation` section opens with one sentence on the whole nation's shares and adds what they cost: protests, desertion, slow call-ups, and how many days the government has left once people or generals have turned on it.
- **Chronicle.** `Protests and strikes spread in <nation>: only N% back the government.` and `Protests die down in <nation>: N% back the government again.`

## How to get to it (user POV)

Play Taiwan and click Taipei. Let a war or a blockade run for months.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Peace and war.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/beliefs.cjs`. It plays Taiwan, clicks Taipei and checks `48% back the government`, `68% would back a war to defend Taiwan`, `62% see themselves as Taiwanese, not Chinese` and the nation sentence. It clicks the backing row and checks that the why-chain names the Taiwanese Public Opinion Foundation. It then has China blockade Taiwan and sail its fleets to every sea zone around it through `game.sim.order` (a shortcut), sets `sim.params.blameAttacked` to 1 so Taiwan's people blame their own government for the hardship (a setup write, since a besieged public otherwise keeps its government), and fast-forwards with `advance` until the protests line, checks the red `falling` row, the protests line and the why-chain, and fast-forwards again until `Your government fell`.
- **Proof.** The screenshots `peace`, `protests` and `fallen`, and the panel text, chronicle lines and day in `log.txt`.

## Gotchas

- Rows show only on your own regions and in `Watch the world`; a foreign region's beliefs are fog.
- Engine checks for the rest: `npx vitest run tests/politics.test.ts` (casualties, the rally, the siege, protests, coups, desertion, call-ups) and `npx tsx tools/opinion.ts <scenario>` to watch every nation's shares through a scenario.
