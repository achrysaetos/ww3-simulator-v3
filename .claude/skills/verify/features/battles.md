# Battles

Battles are recorded from the engine's battle report each day (`src/engine/battles.ts` `trackBattles`, run after captures and reconcile in `step.ts`). The maths stay in `battleLaws` (`laws/contest.ts`). A battle has a region, attacker and defender (the defender holds the ground), a day-by-day strength log, beats, the formations that fought (slot and generation pairs) and an outcome: `taken` or `held` for the attackers. Each day a formation fights it gains a day in `forms.seasoned`; up to 30 days it adds up to 25% strength (`veteranBonus`, `veteranDays`, guesses). New recruits dilute it. A beaten side's formations fall back whole, under their names.

- **Card.** One card in the margin (`#battles .battle`), for the battle the player last picked or else the largest it fights on either side: `Battle · day N`, the place (a button that centres the map on it), a bar of the two sides' strength in their inks, each side's troops there (sailors at sea), on land each side's tanks, guns and air defence there as silhouettes with counts (`.kitrow`), `Odds 3 to 2 in your favour` (or `even`, `more than 5 to 1 ...`), the last beat in italics. Every other live battle is one line under it (`button.bline`: `Magong · day 2 · 3 to 2 against you`), and pressing a line makes that battle the card.
- **Beats.** Breakthrough (a side's strength halves in a day while outmatched), rout (a side falls back), last stand (a week at three to one against), out of supply (lead owner meets under half its needs). Each names the largest living formation of that side, with its nation unless it is the player's. Each is told once.
- **Clock.** A new battle of the player's drops the clock to a day a second.
- **Calls.** `Commit reserve · 50k` sends the player's troops from every quiet district next to it (own ground, troops there, bordering no enemy ground or forces but this battle), as move or take orders. `Pull back` sends everything of the player's there, whatever order it is on, by the way a beaten side would go (`wayOut` in `laws/contest.ts`): to a friendly district next door free of enemies, or, from enemy ground with none, home on the player's fleet off the beach (its title then reads `Re-embark onto <fleet> and sail home`, and the tag `Re-embarking at X onto <fleet>, home to <port>.`). A force can always leave a fight that way, so it sets off at once. Disabled with `No way off the field` when a beaten side there would surrender.
- **Beaten.** A side that breaks falls back, goes aboard its fleet off the beach (line `Beaten at X, N of your troops went aboard <fleet> to sail home.`; next morning an evacuation sails them to the port the landing left), or surrenders (line `Your <formations> surrendered at X: N taken prisoner by <nation>, their kit abandoned.`). A landing beaten off its beach ends (`The order to take X ended: beaten off the beach at X.`). Driven by `recipes/beaten-landing.cjs` (play=CHN). Each is disabled, with a title saying why, when it cannot be done.
- **History.** A single formation's card shows `days in battle` and a `Battles` list: `Took`, `Beaten off at`, `Lost`, `Held` or `Fighting at` the place, with the date.

## Sub-features

- `battle-card`: a battle of the player's shows its card with place, day, troops and odds in words; the clock is at a day a second.
- `battle-zoom`: the place name centres the map on it.
- `commit-reserve`: the button sends orders from the quiet districts next to it, and the troops there rise.
- `battle-history`: when it ends, a formation that fought shows its days in battle and a history line.

## How to get to it (user POV)

Fight anywhere: drag troops onto enemy ground, or be attacked. The card appears at the top left while the battle lasts.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/battles.cjs play=KOR`. It sets war between the Koreas, plants 250k North Korean troops in Suwon (`window.game.plant`, setup only), presses Week, advances a day, reads `#battles .battle`, presses `button.v` and checks Suwon is centred, presses `button[data-commit]` and checks the orders and Suwon's troops, runs to the end, then opens a South Korean formation that fought.

On 2026-10-25 the North Korean attack was beaten off in 4 days; beats were out of supply, then rout.

## Gotchas

- Planting troops skips the war's order; the card still opens because battles are read from the engine.
- Sea battles show too; their sides count sailors.
