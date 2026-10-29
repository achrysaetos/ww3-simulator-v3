# Gifts of forces

Any badge dragged onto a nation at peace opens the verb ring, which pauses the clock and offers `Give these forces to <nation>` beside the act of war and `Cancel`. The gift comes first, and the tag reads `Give to <nation> · all <n> <arm>`, when that nation is tied to the player's through an ally or a partner. Keys `1` to `9` pressed while dragging give that many tenths (`Give 30% of these forces to Taiwan`); see [Drag orders](./drag-order.md). Onto an ally's ground the ring offers `Move to <region>`, `Give these forces to <nation>` and `Cancel`. A gift travels like a move and changes hands on arrival: the forces join the recipient's own forces in that region. The giver stays at peace. At peace with everyone, an AI nation (never the player's) arms a partner at war. Ties come from the data build (`ties` in `data-build/out/world.json`). The only partner pair is the USA and Taiwan (Taiwan Relations Act), so the USA flies a tenth of the planes at its base nearest Taiwan's main airfield (Naha in practice; bases need at least 20) every week of a war on Taiwan. Partnership works both ways.

## Sub-features

- `give-ring` offers the gift beside the war option when you drag onto a nation at peace.
- `give-ally` offers the gift beside a plain move when you drag onto an ally's ground. The recipe drops a Chinese army on North Korea's Sinuiju and cancels.
- `give-part` gives a share of a badge: South Korea's fleet onto Kaohsiung with `3` pressed sends 30% of its 79,660 sailors, and the six regions' arrivals line `The gift reached Kaohsiung.` once (recipe `give-part.cjs`, run with `play=KOR`).
- `give-arrive` hands the carried forces to whoever holds the destination on arrival. If the place has changed hands by then, the gift ends as `impossible` (`the place changed hands before the gift arrived`) and the forces stay with the giver.
- `give-ai` has a nation at peace give 10% of the planes at its nearest base each week to a partner at war, one gift in the air at a time, and never once its air force is below 70% of its snapshot.
- `fast-hops` lets groups cover several regions in a day, up to their speed, and carries unused distance to the next day. A group stops at enemy forces and at enemy-held land. Fleets and armies also stop where land meets sea; air wings do not. A fleet enters land only as its last stop, a port.

## How to get to it (user POV)

- Drag one of your badges onto a region of a nation you are at peace with, and pick `Give these forces to …` in the ring.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The recipe switches the picker to Japan itself.

- **Gift.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/give.cjs`. It plays Japan, drags the air wing nearest Naha onto Taipei and picks the gift. The tag reads `Sending a gift to Taipei: Taiwan takes them on arrival.`, followed by `n of m places could not go: <reason>.` when some regions of the badge could not send.
- **Arrival.** After 3 days (fast-forwarded through `window.game.advance`), Taipei's panel in `Watch the world` shows more Taiwan air than before and no Japanese forces.
- **AI aid.** Not in the browser. `npx vitest run tests/war.test.ts -t "flows from a partner"` checks that the USA's gift arrives during a blockade and that the USA stays out of the war.
- **Proof.** The `ring` and `after-gift` screenshots, and the before and after panel text in `log.txt`.

## Gotchas

- The player's own fog hides the recipient's forces, so read the result in `Watch the world`.
- The USA is a thin nation and cannot be played, so the browser recipe gives as Japan.
- A refused gift reads on the tag `Cannot give <place>: nobody there to give to.` or `Cannot give <place>: at war with them.` A gift landing ashore reads `The gift reached <place>.`
- The ring's war option reads `<Take|Strike|Blockade…> (war with <nation>)` and is `button.danger`.
