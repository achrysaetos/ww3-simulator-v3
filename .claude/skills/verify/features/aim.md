# The aim

The player's nation sets one aim by dragging its flag (the pennant beside the nation picker in the clock strip) onto a district: onto another nation's ground to take it, onto its own to protect it. The aim is an order (`{ verb: 'aim' }` in `src/engine/orders.ts`), so AI nations hold aims the same way: at war in full, a claimant aims to take its enemy's capital and others to protect their own (`declareAim` in `will/will.ts`). A nation with an aim keeps its picture of the world day by day.

- **Strip.** A strip along the top names the aim (`Take Taipei`) and up to four obstacles, each a number with plain words, counted from what the nation has seen (`src/engine/aims.ts` `OBSTACLES`). Nothing in it suggests a next step.
- **Take.** Enemy troops in and around the target, against the player's troops next to it or, across water, what its ships in ports within 450 km land at a time; the enemy's sailors on warships off it, against the player's there; the air defence launchers guarding it; for a crossing, the days until the crossing window opens or closes. A count resting on no look shows `?` and says `never seen`; an old one says how old.
- **Protect.** Foreign troops (not allies) within two links (across a strait, one sea zone away), against the player's own there; the player's air defence launchers there; the share of its people backing the government.
- **Map.** The target is ruled round in the nation's ink with its pennant planted at the centre.
- **Drop.** The strip's `×` drops the aim.

## Sub-features

- `aim-take`: the flag on Taipei shows `Take Taipei` and four obstacles, the defenders set against the lift in reach, and the crossing window.
- `aim-live`: the crossing window counts down as days pass.
- `aim-drop`: `×` hides the strip.
- `aim-protect`: the flag on Fuzhou shows `Protect Fuzhou` with the people's backing.

## How to get to it (user POV)

Press and drag the pennant at the top right onto the map, and let go over a district. The tag by the pointer says `Aim to take <district>` or why no aim can go there.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/aim.cjs`. It drags `#flag` onto `groundPoint('Taipei')`, reads `#aim`, checks four `.ob` blocks, advances 10 days through the hook and checks the window count fell by 10, presses `#aim .close`, then drags the flag onto Fuzhou.

On 2026-10-25 the strip read 30k Taiwan troops against a lift of 4k at a time, 0 warships seen off it, 90 air defence launchers, 97 days until the window opens.

## Gotchas

- The flag does nothing when watching the world (`play=` none); there is no player nation to aim.
- The strip is a DOM element over the map's top left; a recipe pressing a region there must drop the aim first.
