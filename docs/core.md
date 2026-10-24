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
| Change over time | linear growth, or relaxation toward a target | births and deaths, wear, mood, technology |

Topics are rows in `src/engine/rules.ts`. A new kind of thing is a new row, never a new module. Every coefficient is a named, labelled parameter (measured, sourced or guess) so the harness can tune it by name.

**Causes are kept per cell.** Every write goes through one function that remembers the largest contributor to each cell today: the reaction and its binding constraint (the input that ran short, the link that was full, the order that drove it). A why-chain follows those pointers until it reaches an order, a drift or the starting snapshot. The chain stops at anything the asking nation cannot see.

**Owners see pictures, not the truth.** Each deep owner keeps an estimate, age and uncertainty for what it can watch in foreign regions. The map and every AI read the world only through a `View`, which has no method that returns the truth.

**One order type for everyone.** An order is an owner applying one of seven verbs (take, hold, strike, give, move, change, watch) to a target. It becomes an intent, and intents become reactions, so orders take as long as the world allows. An order the player gives overrides the nation's habit for the same thing.

**Determinism.** Fixed loop order, no random state (noise is a hash of seed, place and day), and only `+ - * / sqrt min max` inside the step.

## Synthesis decision

Three candidate designs were sketched in parallel (`docs/arena/`). The cross-judge and I both found the same core in all three: struct-of-arrays cells, topics as rule rows, one dominant cause per cell, per-owner pictures behind a read-only view, and one order type with the player's will over habits.

- **Base: candidate 1, the reaction network**, because it unifies all four processes in one loop and its seats remove every special case for national stocks and thin powers.
- **From candidate 3:** causes recorded on every write rather than from weekly checkpoints, so "why did this fall yesterday" works; a money counter-flow on trade so volumes are priced; the seven-verb order union.
- **From candidate 2:** properties stored as totals (mood mass rather than mood), so moving people carries their mood with no extra code; why-chains filtered by what the asker can see.
- **Rejected:** candidate 1's copy-on-write structure with stamped facts (too much to read for what it buys); candidate 2's task holders and grip amount (more concepts than the first slice needs); candidate 3's single unowned force stock (cannot represent an invasion).

## What it deliberately does not do

No per-topic modules. No unit smaller than a region. No scores or meters. No random number generator with state.
