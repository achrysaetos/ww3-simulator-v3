# Drag orders

The player gives orders by dragging a badge onto a region. Armies (troops) are discs, fleets are diamonds and air wings are triangles, and each drags on its own. Onto their own ground or open sea, the forces move. Onto an ally's ground, the ring asks whether to move there or give them away. An army onto a region of a nation already at war takes it, embarking on the idle fleets with troop berths in its port when it must cross water. The ships shuttle: the army crosses in waves of what they land a day (see core.md, Moves, waves and lift), and nobody waits for the tail. With no troop berths there, nothing is ordered: the tag reads `No ships at <port> to carry them`, adding `; your fleets are at sea` when the nation has ships at sea, and letting go toasts `Cannot take <region>: no ships at <port> to carry them….` A fleet away on a blockade or another order does not carry anyone. A fleet onto an enemy coast blockades it (see [Blockade](./blockade.md)), and an air wing onto hostile ground strikes it (see [Air strikes](./strike.md)). Onto a nation at peace, a verb ring pauses the clock and asks first, because the act starts a war and the defender's allies join. The ring offers the act of war, `Give these forces to <nation>` (see [Gifts](./give.md)) and `Cancel`. It leads with the verb the drag implied, which the tag named: the gift when that nation is tied to the player's through an ally or a partner (South Korea or Japan onto Taiwan, through the United States), otherwise the act of war. A toast confirms the order (`Taking Taipei: war with Taiwan.`, `Fleet sailing to blockade <nation>: …`, `Air wings striking <region> every day…`), or reads `Cannot <verb> <region>: <reason>.` when it is refused (`Cannot blockade: <reason>.` for a fleet). The forces then travel, fight and capture over the following days. Ground forces never cross the land of a nation they are at peace with, other than the target. Routes keep off land an enemy at war holds, other than the target, unless the way round is more than half as long again. A group covers several regions in a day when its speed allows and the ground stays alike with no enemy in the way.

Every drag sends all of the badge's forces unless a key says otherwise: while dragging, `1` to `9` send that many tenths and `0` sends all again. The tag always ends with the size, `· all 41k troops` or `· 30%, 24k sailors`. Strikes and blockades take the share too. A strike by all of a base's planes replaces the strikes already flying from it and its toast adds `redirected from <old target>`; a part strike replaces nothing.

## Sub-features

- `drag-move` moves forces onto own ground or the sea.
- `drag-take-war` takes ground at once from a nation already at war.
- `drag-take-ring` asks through the ring before a take starts a war, with three buttons: the take, the gift and Cancel. The clock pauses while it shows.
- `drag-group` sends one order per region in a badge that groups several regions at a low zoom. When some of them cannot go, the toast adds "n of m places could not go: <reason>." Dragging the same forces again sends all of them to the new target, and the toast adds "redirected from <old target>".
- `drag-outcome` shows the forces landing and fighting. The column sails as boats and then marches (see [Motion](./motion.md)). Contested ground hatched in the attacker's ink, a front line, a capture toast and the region's new colour follow.
- `drag-plan` puts the move's plan on the tag before letting go: when it arrives (`Move to Putian · all 12k troops · arrives 3 Jan`), or for a crossing where it comes ashore (`ashore 3 Jan` when the district has a coast, `lands at Zhongli, in Taipei 4 Jan` when it has none), `first 4 Apr, last 9 Apr` when the parts arrive apart, `, the roads set the pace` or `, the beach sets the pace` when a link's passage holds it up, and `leaves a screen in Wonju (2,042)` (or `leaves screens in X and Y (3k)` from several places) when the move would take its side below a screen's strength on held ground next to the enemy (see [Screens and unrest](./occupation.md)). The day is the engine's estimate (`plan` in orders.ts) and an unopposed move arrives within a day of it (recipe `drag-order.cjs` checks a march).
- `drag-lift` puts a sea crossing's waves and lift on the tag (`Take Jinhu · all 67k troops · ashore first 2 Jan, last 3 Jan, the lift sets the pace · 8k berths land 9k a day · means war`), the waiting formations' card says `Waiting on lift at Quanzhou: 8.0k berths for 5.8k troops.`, and the order is refused when there are no berths (recipe `landing.cjs`).
- `drag-share` sizes any drag with keys `1` to `9` and `0` (recipes `give-part.cjs`, `strike-two.cjs`).
- `drag-end` tells the player how each of their orders ends, once per drag and way of ending: one badge sends an order from each of its regions, and four arrivals of one gift make one toast. Toasts about the player's own orders outlast the world's news when more than four crowd in. A take stays live until the place is held by its side or an ally (`arrived`, with the capture toast), nothing of the force is left (`impossible`, toast `The order to take <region> ended: its forces were beaten back or lost.`, and the clock drops to a day a second; at sea `sunk or lost at sea`, before leaving `lost before they set off`, followed by `it was short of food and fuel` when it was; a landing whose ships are lost ends `its ships were lost, and <n> troops could not sail from <port>`), or its holder is no longer an enemy (`impossible`). A move or gift onto land toasts `Forces arrived at <region>.` or `The gift reached <region>.`; moves to sea, such as a blockade's, arrive silently.

## How to get to it (user POV)

- Press on your own force badge, or on a region holding your forces, and drag to the target region. Pressing a region with no badge under the pointer drags only its first arm present, in the order army, fleet, air.
- Nothing drags in `Watch the world`.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`. China is at peace with Taiwan on day 0.

- **March.** Zoom to Wenzhou at k 90, drag a Chinese army of one district onto a neighbouring Chinese district and read the tag (`Move to … · arrives <day>`); advance until the arrival toast, which lands on that day or the next.
- **Drag.** Zoom to Quanzhou at k 45 and drag China's army disc nearest Taipei onto Taipei. The tag reads `Take Taipei · all …k troops · lands at Zhongli, in Taipei first <day>, last <day>, the seas set the pace · …k berths land …k a day · means war`. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/drag-order.cjs`. The ring reads `Take Taipei (war with Taiwan) | Give these forces to Taiwan | Cancel`, and the pause button is on.
- **Confirm.** Click `#ring button.danger`. A toast reads `Taking Taipei…` and `game.sim.intents` holds a `moving` intent.
- **Outcome.** Fast-forward 40 days with `advance`. The log shows the intent's status each 5 days and a battle count. Within a few weeks a capture toast such as `Zhongli taken by China from Taiwan` appears. Taiwan may retake it, and the log shows China's own habit orders alongside the player's.
- **Proof.** The screenshots `ring` and `after-40-days`, and the intent statuses in `log.txt`.

## Gotchas

- At a low zoom, a badge covers several districts: a whole command below scale 45 (see [Commands and zoom](./commands.md)), and everything within 90 px otherwise. Dragging such a badge sends every district's forces in it.
- An army that must cross water embarks on its port's ships and leaves its planes behind. Ships stop in the last sea zone, so the landed group is troops only. Idle air wings in range strike enemies where the nation's own attacks are fighting.
- An outmatched side falls back, or surrenders if it has nowhere to go. A landing that is beaten ends `impossible` (`its forces were beaten back or lost; …`) the next day it would advance.
- The drag tag is drawn on the canvas. Read it with `window.game.tag()` while the mouse is still down.
- A group stops to fight where it stands only while the enemy there has at least 20% of the group's own strength, so a few partisans do not hold an advance.
