# Peace

At war, the panel of any region the enemy holds says where you stand. If neither side has offered, it offers `Offer peace on current lines`. If the enemy has offered, it offers `Accept peace`. Once you have offered, it reads `You have offered X peace on current lines.` with no button. Peace needs both sides, and it ends the war where the lines stand, with each side keeping what it holds. AI nations offer or accept peace when the war can gain them nothing, when they have lost a quarter of their people to enemy rule or fewer than 35% of their people back the war, when their government has fallen over the war, or when no land has changed hands between the two for longer than their patience: 120 days, or 360 while they hold enemy land, have land to win back or their blockade bites (a stalemate ends in talks). When an AI nation offers peace to you, a chronicle line reads `<nation> offers peace on current lines.` and the clock slows, and the margin's offers block (`#offers`) carries the same line with `Accept peace` while the offer stands. Peace made raises `Peace with <nation>.` A government that has just fallen offers every enemy peace at once, outside the weekly review (see [Politics](./politics.md)).

## Sub-features

- `peace-offer` records your offer, and the panel then says you have offered.
- `peace-accept` ends the war when you accept their offer. Takes and strikes between the two sides are cancelled; moves and gifts go on.
- `peace-ai` makes AI nations offer or accept by habit, never on your behalf.
- `peace-line` announces each new AI offer to you and slows the clock if it runs faster than a day a second.

## How to get to it (user POV)

- At war, click any region the enemy holds and use the button under the panel. An offer made to you is answered from the margin's `Accept peace`.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Start a war.** Drag China's badge nearest Taipei onto Taipei and confirm the ring. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/peace.cjs`. The log shows `war: true`.
- **Answer.** After 60 days, click Kaohsiung. The panel reads `You are at war with Taiwan.` or `Taiwan offers peace on current lines.`.
- **Click the button.** If Taiwan had offered, the war ends (`war: false`). Otherwise `chinaOffers: true` and the tag reads `Offered Taiwan peace on current lines.`.
- **Proof.** The stance objects and panel text in `log.txt`, and the screenshots `panel-at-war` and `after-peace-click`.

## Gotchas

- A nation that holds your land, has lost land to you, or has your forces standing on its home ground does not accept peace until it is losing badly. AI nations answer only at their weekly review. An unanswered offer is often the correct result.
- If China has taken Kaohsiung by day 60, its panel shows China's own controls. Click a region Taiwan still holds.
- Allies who joined the war each need their own peace.
