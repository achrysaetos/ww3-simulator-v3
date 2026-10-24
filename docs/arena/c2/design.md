# Simulation core: one ledger graph, rules as rows

Candidate c2. Direction explored: put everything on one graph of holders and amounts (including orders in progress, control of a place, link condition and people's mood) and push every topic into data tables, so the engine is one transfer kernel plus four row generators. The verdict on how far that holds is under [Shape](#shape) and [Tradeoffs accepted](#tradeoffs-accepted).

## Problem

The design says the world is regions holding amounts, joined by links, owned by owners who decide, advanced by convert, flow, contest and change over time. The brief adds hard edges. Speed means a year in a few seconds and a month per real second, growing from about 1,100 to 15,000 places. Determinism must be bit for bit across Node and browsers. Every change must keep its cause cheaply. Owners must decide from their own aged, noisy estimates. Player and AI must share one order surface, and orders must take real time. Topics must be data, never modules. The non-obvious part is that orders, knowledge, causes, control and properties each tempt a side system. Each side system becomes a second engine with its own rules. This candidate asks how many of them can be amounts in cells instead. Greenfield, so there is no existing code to honour.

## Usage (caller's view)

The map, the harness and tests import `sim.ts` and nothing deeper.

```ts
import { createSim } from './sim';

const made = createSim(snapshotJson, rulebookJson, { seed: 7 });
if (!made.ok) throw report(made.errors);          // parse errors carry JSON paths
const sim = made.sim;
sim.inhabit(sim.ownerByName('China'));

// UI loop: speed dial picks days per frame; the clock slows on notables.
const notable = sim.advance(daysThisFrame);
if (notable.length) speed.slowFor(notable);
paint(sim.view());                                // China's picture, never truth
```

Call site 1. The player drags the Eastern Theatre navy onto the Taiwan Strait.

```ts
let { order, momentous } = sim.dropOnto(
  { at: 'holder', holder: easternFleetTask },
  { at: 'holder', holder: straitZone },
);
if (momentous) order = await verbRing(order);     // 'take' on a hostile sea zone
const res = sim.order(order);                     // { ok, task, startsOn }
// Later, the front's state comes from the same view:
sim.view().ownTasks().find(t => t.id === res.task)?.status; // 'advancing' | 'stalled' | ...
```

Call site 2. The Taiwan player clicks Taipei's food and asks why.

```ts
sim.inhabit(sim.ownerByName('Taiwan'));
sim.why(taipei, kinds.food);
// [ { how: 'sea trade', holder: Keelung–Xiamen lane, delta: -4100, by: null },
//   { how: 'blockade',  holder: Taiwan Strait, by: { owner: China, verb: 'take' } } ]
// If Taiwan cannot see Chinese ships in the strait, step 2 is { hidden: true } and the chain stops.
```

Call site 3. The harness tunes against 2025.

```ts
const r = calibrate(snapshot, rulebook, targets2025, { seed: 1, days: 365, sensitivity: true });
r.misses;        // ['Japan rice output 2025: +23%']
r.sensitivity;   // [{ knob: { rule: 'farm', path: 'perThroughput', label: guess }, effect: 0.8 }, ...]
writeJson('rules.json', patchRulebook(rulebook, [{ knob: r.sensitivity[0].knob, value: 0.81 }]));
```

## Shape

### Data structures first

One holder index space, laid out in class ranges `[places | owners | links | task slots]` (`ids.ts`). A cell is `holder * kindCount + kind`. Three layers share that addressing (`world.ts`).

- **Truth.** `amount: Float64Array` over all cells, `owner: Int32Array` per holder, `setting: Float64Array` per (setting, holder).
- **Lenses.** One per depth owner, the same cell addressing, paged by 64 holders and allocated on first sight. Each page holds a value and a `seenDay`. Own cells are never stored. The View reads truth for them.
- **Causes.** Inline per cell, about 24 bytes: the dominant term's rule, holder, limiter cell, task, delta and day. A fixed ring keeps notable past terms.

What became an amount, which is the core bet:

| Looks like it needs a system | Here it is |
|---|---|
| Mood, readiness | Extensive property kinds (`moodMass` = sum of mood over people). Every flow, loss and recipe carries them for free. The reading is `moodMass / people`. |
| Orders in progress, armies, fronts | A **task holder**. Committed forces, money or goods move *into* the task's cells. So they are counted once, flow along links, and die in contests like anything else. |
| Control of a place | A `grip` amount on the place. Contest drains it. At zero, the owner column flips. Control has delay and a cause like food does. |
| Blockade, cut lines | A `condition` amount on each link, 0 to 1. Contest at the link's `via` place drains it, and flow caps on it. The why-chain reaches the blockader through the limiter. |
| Laws, policies | Setting cells, read by rule multipliers. `change` is a task that accrues `effort` and then writes the setting. |
| Terrain, area, frontage | Static kinds that no rule touches. |
| Treaties, trade deals | Links between owner holders, with capacity. `give` flows along them. |

What did *not* become an amount. This is where the bet stops, deliberately.

- **Beliefs** are a parallel lens layer, not cells in truth. Holding them as truth amounts needs owners times cells holders, and it mixes "what is" with "what someone thinks". The lens shares addressing, so the view code stays uniform.
- **Ownership** is a discrete column. Grip makes the *transition* an amount. The state itself stays an id, because fractional ownership breaks every per-owner multiplier.
- **Task metadata** (verb, target, span, origin, status) is per-slot fields. Everything a task *holds* is amounts.

### The one kernel

Every process compiles to **bundles of transfers** between cells, where either end may be `VOID` (`step.ts`). Each day runs these stages.

1. Generators read start-of-day truth and append bundles: `genOrderStarts`, `genTransforms` (convert and change share one row shape), `genFlows`, `genContests`.
2. `resolve`: for each source cell, scale = min(1, stock / demand). A bundle scales by the minimum over its sources. The source that bound is the **limiter**.
3. `apply` writes amounts and records the dominant term per touched cell into Causes. It also adds rule totals into `ledger`.
4. Discrete steps: `flipOwners` and `updateTasks`.
5. `observe` refreshes lenses.

This is where interface depth comes from. Four small generators feed one resolver. The resolver does conservation (no negative stocks), atomic recipes, cause attribution and calibration accounting. No generator knows about causes or the ledger. A new topic is rows in `tables.ts`, per model-the-domain: a table instead of branching.

### Access patterns traced

- **Daily step, about 1,100 places (guess on counts).** About 15 transform rules over 1,100 places gives about 16k bundles. About 4 flow rules over about 4,500 links gives about 18k. Contests add a few hundred. That is about 35k bundles and about 80k transfers a day. All are typed-array appends and a two-pass resolve, so a year is about 30M transfer operations. That fits "a few seconds" (guess, unmeasured). At 15,000 places it is about 10 times more per day, still about 30 days per second (guess).
- **Rule over holders.** Holder-major cells keep one holder's kinds contiguous. A rule reads 2 to 5 cells of one holder.
- **Flow over links.** Link endpoints are `Int32Array`s. Links are iterated in id order, and pressure reads two holders.
- **Front strength.** The task's cells plus the CSR span gives task forces spread by frontage.
- **Why-chain.** Each step is O(1) array reads. At most 6 steps.
- **View amount.** An own holder is one truth read. Otherwise it is a page lookup plus a slot read.
- **Map repaint.** `changedToday()` comes from cause `day == today`. No diffing.

### Invariants and where they live

- **Determinism** (structural). Generation reads start-of-day state only. Buffer order is fixed (process, rule id, holder id). Orders apply in (day, owner, seq) order. Noise is a counter hash of (seed, observer, cell, day window), with no stateful RNG. The engine uses only `+ - * / sqrt min max` and piecewise-linear `Curve`s, never `Math.exp/pow/log`, whose last bits differ between JS engines. The `Curve` type in `tables.ts` is the only nonlinearity on offer.
- **Conservation.** Amounts change only in `apply`, and only through scaled transfers, so no stock goes negative.
- **One writer of amounts.** `apply` is it. `genOrderStarts` writes task fields but never amounts.
- **Idempotent habits.** `issue` merges an identical order from the same owner into its live task. A habit that fires daily does not stack fronts (make-operations-idempotent).
- **Knowledge.** Nothing outside the engine gets a `World`. `View` is the only reader. `explain` stops at a cell the observer cannot see.
- **Validation.** Only in `snapshot.ts`, which resolves names to dense branded ids (boundary-discipline, type-system-discipline). Rule rows are a discriminated union on `process`.

### What it deliberately does not do

It has no per-topic module and no events bus. Nothing goes below region size. There are no scores. It does not record the full term log, only the dominant term per cell plus a sparse ring. AI owners read no truth.

## Synthesis decision

Left for arena.

## Tradeoffs accepted

- We accept **one dominant cause per cell**, not the full set of contributors, in exchange for fixed memory (about 24 bytes per cell) and O(1) why-steps. "Food fell for three reasons" shows the biggest one only.
- We accept **pro-rata scarcity** (every claimant on a scarce stock gets the same fraction) instead of priorities, in exchange for order independence and determinism. Rationing priority, such as "army eats first", needs a priority column on rules later, and that would be a resolver change.
- We accept **daily Jacobi updates**, so a transfer on day d is visible to rules only on day d+1. In exchange, results do not depend on rule order. Multi-hop movement takes one day per hop, which matches "actions take real time".
- We accept **properties as extensive masses**, so a mood reading is a division and can be undefined where people is 0. In exchange, no flow or loss code ever handles properties.
- We accept **task forces spread over a front by frontage**, not positioned per place. That is "let them fight, I steer" made literal. The player cannot micro-place inside a front.
- We accept **a task slot pool** with a fixed size (default 4096). An exhausted pool refuses orders with `no-task-slot` rather than growing arrays mid-run.
- We accept **rules referencing kinds by name in JSON**, so a typo is a parse error, not a compile error. The rulebook is data by design.

## Alternatives considered

- **Entity per region and per army with methods** (OOP world). It is easier to read one at a time. But each topic grows methods on `Region`, and causes and knowledge become per-entity side fields. It exposes the representation to callers and makes struct-of-arrays speed impossible at 15,000 places. It lost on depth and speed.
- **Process modules with their own state** (an economy step, a movement step, a combat step). This is the obvious shape. Each owns its arrays and its cause logging, so the cause and conservation logic is written four times. It is temporal decomposition by another name. It lost on the one-abstraction and reader-load rubric lines.
- **Beliefs as amounts in truth** (observer-owned "intel" holders mirroring every place). This is the purest form of this candidate. It needs owners times places holders, makes every truth rule skip belief holders, and blurs what is with what is thought. Rejected. The lens shares addressing instead.
- **An event log as the source of truth** (event sourcing, with causes free from the log). It gives a perfect why-history. But it costs about 80k events a day, and state must be folded for every read. It lost on speed and memory, and a periodic snapshot plus the order log already gives replay.

## Implementation reconciliation

Empty until implementation starts.

## Open questions and risks

- Is "dominant cause only" enough for the player? Or does the why-panel need the top two contributors? Top two would double the cause arrays, to about 48 bytes per cell.
- Should uprisings create a new owner (splits inside nations are deferred)? For now a spontaneous contest only drains grip and output. Is a region at zero grip with no attacker "ungoverned", or does it stay with its owner?
- Pro-rata scarcity treats a tank brigade and a hungry city alike when both draw on fuel. Does the first watched year look wrong because of it? If so, a `priority` field on rules is the smallest change.
- Contest uses linear Lanchester. Is one rule enough for the first slice (land battle, naval control, strike, uprising), or does naval control need its own row parameters only? It should need only parameters, but this is unproven.
- Risk: the speed figures above are guesses. The first implementation unit must measure ms per day on a synthetic 1,100-place and 15,000-place graph before any data work.
- Risk: lens refresh cost at whole-world scale depends on sight sets staying local. A global satellite "watch" could touch every page. Should satellites refresh coarsely (owner pools and major places only)?

## Next implementation step

Build `ids.ts`, `world.ts` allocation, `step.ts`'s TransferBuffer, `resolve` and `apply` with two toy rules (`farm`, `eat`) and one flow on a synthetic grid. Measure ms per day at 1,100 and 15,000 places, and check bit-identical output in Node and a browser, before anything else.

## Module map

| File | Owns | Reads |
|---|---|---|
| `sketch/ids.ts` | Branded ids, holder layout, cell packing | (none) |
| `sketch/tables.ts` | Every rule as a data row, `Curve`, `Label`, `Rulebook` | ids |
| `sketch/world.ts` | The SoA world: truth, tasks, lenses, causes, ledger | ids, tables |
| `sketch/step.ts` | One day: generators, resolve, apply, owner flips, task status | world, tables |
| `sketch/orders.ts` | `Order`, `issue`, drag inference, order starts as bundles | world, step |
| `sketch/knowledge.ts` | `observe`, `View`, `explain` | world |
| `sketch/decide.ts` | Habits: View to Orders, pure | knowledge, orders |
| `sketch/snapshot.ts` | JSON boundary to Rulebook and World | tables, world |
| `sketch/sim.ts` | The public facade | all, through one import each |
| `sketch/harness.ts` | Calibration against 2025 targets, knobs, patches | sim |

Longest trace, from a player drop to a changed amount: `sim.ts`, then `orders.ts`, then `step.ts`. That is three files.
