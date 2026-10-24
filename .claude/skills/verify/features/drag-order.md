# Drag orders

The player gives orders by dragging a badge onto a region. Armies (troops and planes) are discs and fleets are diamonds, and each drags on its own. Onto their own or allied ground, or open sea, the forces move. An army onto a region of a nation already at war takes it, embarking on the ships in its port when it must cross water. A fleet onto an enemy coast blockades it (see [Blockade](./blockade.md)). Onto a nation at peace, a verb ring asks first, because taking starts a war, and allies join. A toast confirms the order, and the forces then travel, fight and capture over the following days.

## Sub-features

- `drag-move` moves forces onto own ground or the sea.
- `drag-take-war` takes ground at once from a nation already at war.
- `drag-take-ring` asks through the ring before a take starts a war, with Take or Cancel.
- `drag-group` sends one order per region in a badge that groups several regions at a low zoom. The toast says "from n of m places".
- `drag-outcome` shows the forces landing and fighting. Battle rings, a capture toast and the region's new colour follow.

## How to get to it (user POV)

- Press on your own force badge, or on a region holding your forces, and drag to the target region.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`. China is at peace with Taiwan on day 0.

- **Drag.** Zoom to Quanzhou at k 45 and drag China's army disc nearest Taipei onto Taipei. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/drag-order.cjs`. The ring reads `Take Taipei (war with Taiwan)`.
- **Confirm.** Click `#ring button.danger`. A toast reads `Taking Taipei…` and `game.sim.intents` holds a `moving` intent.
- **Outcome.** Fast-forward 40 days with `advance`. The log shows the intent's status each 5 days and a battle count. Around day 20 a capture toast such as `Zhongli taken by China from Taiwan` appears.
- **Proof.** The screenshots `ring` and `after-40-days`, and the intent statuses in `log.txt`.

## Gotchas

- At a low zoom, badges group a whole screen cell. Dragging such a badge sends every region's forces in it.
- Ships stop in the last sea zone on a landing, so the landed group is troops and planes only.
- An outmatched side falls back, or surrenders if it has nowhere to go. A landing that is too small ends at once with the intent `impossible`.
