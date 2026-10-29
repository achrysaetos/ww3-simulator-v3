# Trade between nations

Each nation modelled whole sells its goods abroad in the shares UN Comtrade reports for 2023 (`trade` in `data-build/out/world.json`; Taiwan and North Korea are read from what others say they bought). Trade stops between nations at war, and where either nation has stopped trading with the other. A nation's exports then lose the share those nations bought, on top of anything closed sea lanes deny, and its output falls by its exports' share of output times that loss. Stopping trade hurts both sides: neither buys from the other.

## Sub-features

- `trade-war` cuts trade between nations at war, with no order.
- `trade-stop` adds `Stop trading with <nation>` under the panel of any region of a foreign nation at peace or allied. The tag reads `Stopped trading with <nation>: <nation> bought N% of your exports, and you bought M% of its.` The button then reads `Resume trade with <nation>`. A nation that stopped trading with you shows `<nation> no longer trades with you.`
- `trade-ai` has a nation stop trading with anyone at war with one of its partners, and its allies do the same. In practice the USA, Japan and South Korea stop trading with China within a week or two of a Chinese war on Taiwan, and trade again once that war ends.
- `trade-told` writes `<nation> stopped trading with you.` and `<nation> trades with you again.` to the player, and `<nation> is at war with you.`, `Peace with <nation>.` and, for allies drawn into a war the player starts, `<nation> is at war with you too.` A nation that enters a war already under way (the United States for Taiwan, Japan letting US bases be used) writes `<nation> enters the war against you.`, with `, with air strikes from its bases` when it holds back; `<nation> now fights you in full.` when it commits further; and, to the nation it fights for, `<nation> enters the war beside you, as your ally.`
- `trade-why` adds, under the export limit in a why-chain, the share of exports bought by nations that no longer trade with this one.

## How to get to it (user POV)

- Click any region of another nation and press the trade button under its panel.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Stop and resume.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/trade.cjs`. It plays Japan, clicks Shanghai, stops trading with China and checks the line, advances a day with `advance`, and reads `sim.report().marketsLost` for Japan (about 0.18). It then resumes and checks the loss is 0. Last it plays China, takes Taipei and steps 14 days, collecting chronicle lines until one reads `United States stopped trading with you.`
- **Entering a war.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/entry.cjs`. It plays China from boot, takes Taipei and steps 10 days. It checks the writes `United States enters the war against you.` and `Japan enters the war against you, with air strikes from its bases.`, that the commitments match (USA full, Japan limited), and that South Korea stays out.
- **AI sanctions.** `npx vitest run tests/war.test.ts -t trade` proves the war cut and the partner-and-ally embargo, including its end.
- **Proof.** The `stopped` screenshot shows the resume button, and `log.txt` has the markets lost.

## Gotchas

- Only the five nations modelled whole lose output from lost trade. A thin nation, such as the USA, loses nothing it can feel.
- The year gate checks that no trade stops in an untouched year.
- Stopping trade cuts export markets on both sides. Goods imports come from the world market at the world price and do not change.
- A nation reviews whether to enter once a week, on a day set by its index. A landing beaten back between two US reviews never brings the US in. The trade recipe's attack starts on day 2 and is one such landing. So the entry recipe plays China from boot.
- The AI sanctions only a nation that started a war on one of its partners (or an ally's partner), never the victim.
- Resuming reads `Trading again with <nation>: <note>.` A repeated click reads `Cannot change trade with <nation>: already trading.` or `already stopped`.
- At war, the panel shows the peace button instead of the trade button.
