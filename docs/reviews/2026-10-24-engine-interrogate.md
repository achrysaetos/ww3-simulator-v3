# Engine review, 24 Oct 2026

Three independent reviewers (two Opus, one Sonnet) read the work after commit ceb23e2: people laws, the give verb and aid, multi-hop movement, mobilisation, take completion and order-end toasts. This is the lead verdict and what was done.

## Acted on

- **A gift went to whoever held the field on arrival** (all three; reproduced by one). If China took Taichung while US planes were in the air, China got them. The intent now stores its recipient and a gift fails if the place changed hands.
- **Refugee causes decoded as "an order"** (all three). `packLimit(LIMIT.enemy, -1)` borrowed from the kind bits. Flight now names a real enemy, strike losses name the strongest defender, and `packLimit` throws on an index out of range.
- **Fleets sailed overland through chains of port regions** (one; 91 such paths found). A fleet now enters land only as its last stop.
- **A take could stay live forever** when an ally or a neutral ended up holding the target, and arrived takes were counted twice by the habits (all three). A take ends when its side or an ally holds the place, or when the holder is no longer an enemy. Habits ignore a take's carry once it has arrived.
- **The pin rule used the whole stack, not the group** (two). It now compares the enemy with the moving group's own strength.
- **Fast groups skipped empty enemy land** and threw away leftover distance (two). They now stop at enemy-held land and carry unused distance.
- **AI aid had no stopping rule** (all three). One gift in the air at a time, and none once the giver's air force is below 70% of its snapshot (guess).
- **Uprisings created fighters from nothing** (two). Fighters now come out of the population.
- **Refugees under occupation fled deeper into the occupier's land** (one). They now prefer their own side.
- **Ties were hard-coded in the parser** (all three). Alliances and partners now come from the data build with sources (`ties` in world.json).
- **Smaller items.** `report.ended` holds values, not live intents; the dead `stalled` status is gone; the duplicate distance helper is gone; a shadowed `people` is renamed; strikes are always reported with a `hit` flag; habit constants are labelled as guesses.

## Considered, not done yet

- Capacity rebuilding runs under air attack.

## Done after the first round

- A region its holder's side has left empty now falls to the strongest enemy standing in it, so risen fighters free an occupied region with no garrison.
- New recruits arrive at 30% readiness (guess).
- Rebuilding is paid from the treasury at about three years of output per unit of capacity (guess).
- Debt costs interest that rises with what is owed. Past a quarter of a year's output, printed money sours the public, and nations at war stop paying for extra forces. Taxes above the snapshot rate sour the public too.
- The people laws' food threshold and rebuild gap are labelled parameters.
- Dropping forces on an ally's ground asks whether to move there or give them away.

## Agreement

All three found the gift recipient bug, the packed-limit bug, the endless take, and the aid drain on their own, which is the strongest signal. The fleet-overland bug came from one reviewer who ran a script over the real paths; it was confirmed and fixed with a test.
