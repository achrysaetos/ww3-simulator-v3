# Peace

At war, the panel of any region the enemy holds says where you stand and offers one button. If neither side has offered, the button is `Offer peace on current lines`. If the enemy has offered, it is `Accept peace`. Peace needs both sides, and it ends the war where the lines stand, with each side keeping what it holds. AI nations offer or accept peace when the war can gain them nothing, or when they have lost a quarter of their people to enemy rule or their mood has collapsed. When an AI nation offers peace to you, a toast says so and the clock slows.

## Sub-features

- `peace-offer` records your offer, and the panel then says you have offered.
- `peace-accept` ends the war when you accept their offer. Takes between the two sides are cancelled.
- `peace-ai` makes AI nations offer or accept by habit, never on your behalf.
- `peace-toast` announces an AI's offer to you once.

## How to get to it (user POV)

- At war, click any region the enemy holds and use the button under the panel.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Start a war.** Drag China's badge nearest Taipei onto Taipei and confirm the ring. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/peace.cjs`. The log shows `war: true`.
- **Answer.** After 60 days, click Kaohsiung. The panel reads `You are at war with Taiwan.` or `Taiwan offers peace on current lines.`.
- **Click the button.** If Taiwan had offered, the war ends (`war: false`). Otherwise `chinaOffers: true` and the toast reads `Offered Taiwan peace on current lines.`.
- **Proof.** The stance objects and panel text in `log.txt`, and the screenshots `panel-at-war` and `after-peace-click`.

## Gotchas

- A nation that holds your land, or has lost land to you, does not accept peace until it is losing badly. An unanswered offer is often the correct result.
- Allies who joined the war each need their own peace.
