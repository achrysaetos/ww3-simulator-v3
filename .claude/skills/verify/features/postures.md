# Postures: what a formation does unbidden

Each formation has a posture, and nothing moves or fires unless an order or a posture says so. An army holds (`hold`) or counter-attacks (`counter`); a fleet stays in port (`port`) or patrols (`patrol`); an air wing defends (`defend`) or flies support (`support`). The first of each pair is every formation's default. The postures are one table in `src/engine/postures.ts`; each day `standing()` turns the postures of every nation at war into ordinary orders with origin `posture`, which `issue` handles like any other. Habits no longer move or fire the player's forces.

## Sub-features

- `mark`. Every token whose formations the player counts exactly carries a small disc on its top right corner with its posture's glyph: a held line (hold), a forward chevron (counter), an anchor (port), a loop (patrol), a dome (defend), a strike arrow (support). The defaults are a quiet open ring; the active postures a solid disc in ink. A token of several formations shows the posture most of its people stand on.
- `foreign-mark`. Another nation's token shows a mark only where the player watches every district it covers today, and only for an active posture (counter, patrol, support): an open disc in that nation's ink with the glyph. Its defaults and forces known only from older looks show nothing. `recipes/footing.cjs` (play=CHN) checks it on Taiwan's tokens across the strait once Taiwan is ready.
- `one-click`. A click on the mark of one of the player's tokens switches all its formations to their arm's other posture. A chronicle line says what the new posture does. The card of a selected formation lists its posture and says the same.
- `counter`. Formations on counter attack, together, enemy troops seen on their side's ground or on their nation's own land the enemy holds, over a land border next to them, when they gather twice the enemy's strength as seen.
- `patrol`. Fleets on patrol sail at the strongest enemy squadron seen in the next sea zone that they match one for one.
- `support`. Wings on support strike, from the picture, the biggest of yesterday's battles their side fights within air range, unless enemy planes as seen there outnumber them. A support strike whose battle has ended is stood down the next day.
- `posture-orders`. A posture's moves are drawn like the player's orders, in a lighter ink; its strikes show as raids. Changing a posture ends the orders it gave.

## How to get to it (user POV)

Play Taiwan. Zoom in on Taipei so each formation has its own token. At war, click the small mark on the 66th Marine Brigade's corner: it goes on counter, and when Chinese troops land at Keelung it attacks them. Click a fighter wing's mark to put it on support.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/postures.cjs play=TWN`. The recipe reads `badges()` (each own badge has `posture` and `mark`, the mark's screen point), checks every token is on a default posture at peace, starts the war and plants 3,000 Chinese troops at Keelung through the `plant` hook (setup, not a user path), clicks the army mark in New Taipei and the mark of a fighter wing with the real mouse, and fast-forwards with `advance(1)`. It asserts the posture changes, the line, a posture-origin take on Keelung, a posture-origin strike on the battle there, and that the strike ends when the wing goes back to defend.

On 2026-10-29 the 66th Marine Brigade's counter-attack went into Keelung the day after the click, and the 5th Tactical Fighter Wing on support struck Keelung with 5,586 airmen the day after its click (measured from `sim.intents` and `raids()`).

## Gotchas

- A counter-attack one hop away is ashore the same day it is given, so its arrow is rarely on screen: `lines().orders` is 0 by the next frame. Read `sim.intents` instead.
- Zoomed out, a command's token gathers many formations; a click on its mark switches all of them.
- Postures act only at war. At peace every mark still shows, and nothing they say happens.
