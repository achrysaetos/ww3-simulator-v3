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

## Second round (counter-attacks, debt and taxes, redirects)

Three reviewers (two Opus, one Sonnet) read the commits from 05f0e15 to dfb7fc6. Acted on:

- **The war-budget habit overrode the player** (all three). It now runs only for nations the player does not inhabit, and it has hysteresis: it drops to peacetime past the debt tolerance and resumes only below half of it.
- **Thin nations' drifting books counted as debt** (all three). `debtYears` now lives in `world.ts` and returns 0 for thin nations, so interest, mood and the budget habit agree.
- **Staging and retake measured strength in different units** (two). Defence now compares troops with troops (`friendTroops` against `enemyTroops`), and a nation stages a counter-attack only if it could gather the needed troops from 60% of its army. RETAKE_ODDS went from 2.5 to 2 (guess). A new test fails before the fix: Taiwan retakes a Taichung held by 8k troops within 60 days.
- **Reserves marched through enemy armies** (one). Defence now uses `findSafePath`, which never falls back to the route through enemy ground.
- **A counter-attack was cut by the order cap and double-booked its garrisons** (one). A retake goes out whole beside the review's other orders, and its garrisons are committed so defence cannot send them elsewhere.
- **Redirects cancelled whole combined orders** (three). A new order now takes only its own kinds of forces from an earlier one; the earlier order ends only if nothing is left or its troops would be left at sea without ships.
- **Armies crossed nations at peace** (one). Ground forces no longer cross land of a nation they are at peace with, except the target. The safe route is used only when it is at most 1.5 times the shortest.
- **The treasury paid for private capital** (two). Rebuilding is charged at the treasury's revenue share, and the test bounds the cost to the expected magnitude.
- **Smaller items.** "No forces there to send" is checked before routing; the debt explanation no longer says every debt prints money.

Noted, not done: defence calls the path search per candidate, so a large war runs slower (about 1.5 times, measured by one reviewer); the year gate is unaffected.

## Third round (a23d3fa..e1c2383): reservists, trade, satellites, politics

Three reviewers (two Opus, one Sonnet) read the range and ran probes.

Acted on:
- All three: the sanctions habit could not tell a victim from an attacker, so Taiwan starting a war got China embargoed. State now records who started each war (`started`), and the habit sanctions only the starter.
- All three: satellite sight showed foreign orders, strike arcs and denied lanes worldwide. Those now need a watch on the ground; satellites show force counts and battle rings only.
- All three: a fallen player government could accept a standing peace offer. For the player's nation the new government only offers.
- All three: reservist call-up drained the pool exponentially, not "all in 60 days". It now calls up the snapshot pool at an even pace.
- All three: Taiwan's mirrored export shares (China 0.46) overstated exposure. Taiwan now uses its own customs shares as recalled (China with Hong Kong 0.35), labelled guess; North Korea's mirror is labelled guess.
- Two: governments fell every 91 days forever, and a fall on election day was followed by a second one. A new government now gets 180 days' grace, and a fall on election day moves the election on.
- Two: Japan's upper-house election is labelled for what it is; Taiwan's election day is labelled guess. Terms use 365.25 days.
- All three: the dead `tradeOpen` setting is deleted, the trade note no longer implies imports are cut, and the committed `__pycache__` is removed.

Noted, not acted on: embargoes cut export markets only (food and energy come from the world market); badge layout costs about 9 ms a frame for a satellite nation zoomed out; tucked air wings can overlap other badges; the year gate reads embargoes at year end only; `join` blends readiness before rationing.
