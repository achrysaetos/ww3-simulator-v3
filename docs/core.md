# The simulation core

How `src/engine` turns the design (`docs/design.md`) into code. Read this before changing the engine.

## Shape

**The world is a reaction network over one array of cells.** A cell is `holder * KINDS + kind`, where a holder is a region (land, sea, outside) or an owner's **seat**. A seat is a region with no area that holds what belongs to the nation as a whole: its treasury and its technology. So taxes, budgets and arms purchases are ordinary recipes that move amounts between a region and its holder's seat, and a thin outside power is just an owner holding one big region.

Forces are the one amount that needs a second index, because several owners can stand in the same region. They live in their own array, `force[(region * OWNERS + owner) * FORCE_KINDS + forceKind]`, with readiness beside them.

**All four processes are reactions.** A reaction has a rate in units per day, set by its law, and a list of `(cell, coefficient)` terms. The daily step computes every rate, rations shared inputs proportionally, then adds `rate * coefficient` to every term.

| Process | Law | Example rows |
|---|---|---|
| Convert | Leontief: `min(capacity, input / per)` times modifiers | farming, eating, manufacturing, taxation, arms production |
| Flow | pressure: capacity times the gap in scarcity between two ends | food by rail, fuel by sea, trade with a counter-flow of money |
| Contest | Lanchester: losses proportional to hostile strength | battle, blockade, strike |
| Change over time | linear growth, or relaxation toward a target | births and deaths, wear, beliefs, technology |

Topics are rows in `src/engine/rules.ts`. A new kind of thing is a new row, never a new module. Every coefficient is a named, labelled parameter (measured, sourced or guess) so the harness can tune it by name.

**Causes are kept per cell.** Every write goes through one function that remembers the largest contributor to each cell today: the reaction and its binding constraint (the input that ran short, the link that was full, the order that drove it). A why-chain follows those pointers until it reaches an order, a drift or the starting snapshot. The chain stops at anything the asking nation cannot see.

**Owners see pictures, not the truth.** Each deep owner keeps an estimate, age and uncertainty for what it can watch in foreign regions. The map and every AI read the world only through a `View`, which has no method that returns the truth.

**One order type for everyone.** An order is an owner applying one of seven verbs (take, hold, strike, give, move, change, watch) to a target; making peace, stopping trade and entering a war are orders too. It becomes an intent, and intents become reactions, so orders take as long as the world allows. An order the player gives overrides the nation's habit for the same thing.

**Entering a war is a decision; starting one is the player's.** An attack is war with the target and, at once, with its treaty allies (`declareWar`). Any other nation that fights does so through the `enter` order, which joins a war already under way and so is open to habits. Each pair at war carries a commitment (`State.commit`): full, or limited, which is air strikes from bases the nation may fly from and nothing more. Every AI nation enters by the same rule (`habits.ts` `enterWars`): full once its own land or bases are struck; for a partner, limited against a bombing campaign and full against troops ashore, when its forces can reach; and as the host of an ally's bases, limited once that ally fights in full and the enemy fights near its shores, if its public is not against it. An ally's wings fly from a host's land only once the host is at war too. An overseas power fighting in full brings in forces from outside the map by lift (`laws/convert` `lift`).

**People push back through beliefs, not meters.** Each region holds three beliefs as counts of people: those who back their government, those who back their nation's war (at peace, who would back one to defend it), and those who see themselves as belonging to their nation (`beliefs.ts`). Each starts at a real poll's share where one exists and a labelled guess where none can be taken (China, North Korea). Backing and war support relax toward a target set by what people live through (`laws/change`): casualties by the log of their count per million (Mueller), a rally on going to war that fades, hunger, shortages, lost work, taxes, printed money, land lost or won, bombed cities, a lost capital, and, for the government, a war people have turned against. They shift at a pace set by the RSF press-freedom score, so China's and North Korea's controlled media slow every shift. People act once a share crosses a line, through laws that already exist: below a quarter backing the government, protests and strikes cut output (`laws/convert`); below a third backing the war, soldiers desert (`laws/people`) and fewer answer the call-up; elections are lost once backing falls ten points below its poll; a government falls after 90 days under 15%; and where no elections are held the generals remove a government whose war fewer than 30% back (`laws/politics`). A new government offers peace (`habits.ts`). The player's nation runs under the same laws, so its war is limited by these consequences and never by a refused order.

**Determinism.** Fixed loop order, no random state (noise is a hash of seed, place and day), and only `+ - * / sqrt min max` inside the step.

## Synthesis decision

Three candidate designs were sketched in parallel (`docs/arena/`). The cross-judge and I both found the same core in all three: struct-of-arrays cells, topics as rule rows, one dominant cause per cell, per-owner pictures behind a read-only view, and one order type with the player's will over habits.

- **Base: candidate 1, the reaction network**, because it unifies all four processes in one loop and its seats remove every special case for national stocks and thin powers.
- **From candidate 3:** causes recorded on every write rather than from weekly checkpoints, so "why did this fall yesterday" works; a money counter-flow on trade so volumes are priced; the seven-verb order union.
- **From candidate 2:** properties stored as totals (the number of people holding a belief rather than its share), so moving people carries their beliefs with no extra code; why-chains filtered by what the asker can see.
- **Rejected:** candidate 1's copy-on-write structure with stamped facts (too much to read for what it buys); candidate 2's task holders and grip amount (more concepts than the first slice needs); candidate 3's single unowned force stock (cannot represent an invasion).

## What it deliberately does not do

No per-topic modules. No unit smaller than a region. No scores or meters. No random number generator with state.
