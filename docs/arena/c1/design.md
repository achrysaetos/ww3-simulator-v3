# Simulation core: the world as a reaction network

Candidate c1. Sketch in `sketch/*.ts`; it type-checks under `tsc --strict` with every body `throw new Error('not implemented')`.

## Problem

The design says the world is regions holding amounts, joined by links, owned by owners who decide, and that it changes by exactly four processes. The brief adds the constraints that make the shape non-obvious. A daily step must be cheap at 1,100 regions and still work at 15,000. Every change must remember its cause, and that has to be cheap enough to leave on. Each owner acts on its own estimates. The player and the AI must share one order type. Runs must be bit-for-bit deterministic in Node and every browser. A new topic must be a data row, never a module. This is greenfield. The only fixed inputs are `docs/design.md` and a labelled JSON snapshot.

## Usage (caller's view)

The map UI, the headless harness, and tests import `sim.ts` and `harness.ts` and nothing else.

```ts
// The map, once at load.
const parsed = parseSnapshot(json, rules);              // boundary: wire JSON -> domain types
if (!parsed.ok) showErrors(parsed.errors);              // every error, with its JSON path
const sim = createSim(parsed.world, rules, { seed: 7 as Seed, player: china });

// The player drags China's East Sea Fleet onto the Taiwan Strait.
const { verb, momentous } = obviousVerb(china, fleet, strait, sim.lens(china));
// The ring of seven verbs opens only if momentous. Then:
sim.issue({ by: china, verb, subject: fleet, target: strait });   // lands tomorrow, takes real time

// Each frame at "one month per second": about one day per animation frame.
for (const n of sim.advance(1)) if (n.t === 'captured') slowClock();
const me = sim.lens(china);
paint(me.amount(taipei, food));          // { value, asOf, sigma } as China believes it, never the truth
me.armies();                             // fronts: advancing | stalled | falling back | stopped
me.why({ t: 'amount', region: taipei, kind: food });
// -> Taipei food fell 31% (flow on Kaohsiung-Fujian sea lane, 80% of the drop)
//    because the sea lane's capacity was denied in the Taiwan Strait zone
//    because China's East Sea Fleet holds that zone  <- order by China, day 41
```

```ts
// The calibration script: vector in, score out.
const targets = loadTargets('targets-2025.json');           // sourced: NBS, FAO, World Bank, SIPRI
const result = run(world0, rules, targets, 1 as Seed, 365);  // untouched world, every owner on habits
const report = compare(world0, rules, targets, result);
// report.targets[i].drivers names the params that moved each missed figure most.
const tuned = tune(world0, rules, targets, ['farming.output.food', 'eating.per.people'], 1 as Seed, 300);
```

```ts
// An AI owner, inside advance(). Same Lens type, same Order type, as the player.
const orders = decide(japan, lensFor(japan, ...), rules, seed, day);  // queued for tomorrow, author 'habit'
```

## Shape

**The four processes are one data structure.** Every process is a *reaction*. A reaction has a rate (units per day), computed by its law, and a list of terms `(cell, coefficient)`. The step adds `rate * coefficient` to each term's cell. This is a stoichiometric network, `dx = S * r(x) * dt`, the shape chemistry and system dynamics use.

| Process | Reaction | Law | Terms |
|---|---|---|---|
| Convert | recipe in a region | Leontief: `min(capacity, input_i / per_i) * modifiers` | `-inputs, +outputs`, optionally at the holder's seat |
| Flow | link x mobile kind | pressure: `capacity_eff * conductance * (scarcity_B - scarcity_A)+` | `-1` at A, `+1` at B |
| Contest | one slot per region | Lanchester square: `loss_x = k * E_hostile` | each party's force cell |
| Change | drift per cell | linear growth, or relax toward `base + sum(w * driver)` | one cell or property |

Laws are a closed union of seven (`network.Law`). Recipes, flows, drifts, the contest constants, settings, habits, and every coefficient are rows in `Rules`. Coal, chips, or refugees mean new rows, not new code. Thin powers are not a special case either. The US is an owner holding one big land region. Every owner has a `seat` region with no area, which holds national money and technology. Treaties and trade deals are links between seats. Recipe terms can say `from: 'seat'` or `to: 'seat'`, so taxes, budgets, and arms purchases are recipes too. Per model-the-domain, the domain lives in a table, not in topic branches.

**Data is split by how often it changes.** This is the load-bearing decision (`world.ts`).

- `Geography` never changes after load. Regions, links, attributes, and the adjacency CSR.
- `Structure` changes on discrete events. It holds holders, stances, settings, pending settings, and intents. It is persistent (copy-on-write), so a checkpoint is a pointer. Every fact is `Stamped<T> = { value, since, by: EventId }`. Only `causes.applyEvent` produces a new `Structure`, so no fact changes without a recorded cause.
- `State` changes daily. It is struct-of-arrays: `amount: Float64Array` over cells, one `Float64Array` per property, and `linkCondition`. A static cell is `region * K + kind`. Army cells are appended after `R * K`.

**Reaction indices never move.** Everything implied by geography and rules is compiled once. That covers every recipe in every eligible region, every link x mobile kind, one contest slot per region, and every drift. A capture or a cut link changes a rate, not the index space. Seat terms resolve through `holder` at step time (`Slot.HolderSeat`), so a captured region's taxes go to its new holder with no rebuild. Only intents (army moves, strikes, transfers) live in a small dynamic segment, rebuilt when an intent starts or ends. Stable indices are what make cause history a flat array. Per foundational-thinking, I traced the access patterns before choosing this.

**Access patterns, traced.**
- "Food in Taipei" is `amount[taipei * K + food]`, one read.
- The daily step runs one loop per law segment: rates, then rationing, then a scatter over the term CSR. There is no per-reaction dispatch and no Map in the loop. The slice has about 25k reactions and 100k terms. The world has about 350k and 1.4M. Both figures are guesses from the region counts times about ten recipes, three links, and eight drifts per region. That is roughly 1 to 5 ms per day, so a year takes under 2 s even at world scale (guess, to be measured by the harness's `millis`).
- Rationing is proportional. `ratio[cell] = min(1, amount / demand)`, and each reaction takes the minimum over its inputs. It does not depend on order, so two recipes that share fuel get the same share however they were compiled.
- "Who holds region r" and "what is setting s at r" are a `Stamped` array read or one Map lookup in `Structure`. The step reads these, never writes them.

**Causes cost one add per reaction per day.** Discrete changes are `WorldEvent`s with a `Cause` (order, crossing, matured setting, or snapshot). Continuous changes are never logged one by one. The step already knows each reaction's rate and its single binding constraint, the `limiter`, packed as `LimitKind << 27 | index`. It keeps `cum`, the integral of each rate. Every 7 days a checkpoint copies `cum` and `limiter`, about 300 KB for the slice (measured from the array sizes: 25k x 12 bytes). `why` is comparative statics with no replay. It finds the reaction whose contribution to the cell changed most between two windows (`coef * delta cum`). Then it follows that reaction's limiter to the next fact: an input cell, a link, a denied sea zone, a setting, a stance, or an intent. Discrete facts jump straight to their `Stamped.by` event. Chains end at an order (a 'will' or 'habit' author), a drift, the snapshot, or the edge of what the asker knows. The why-chain reuses numbers the engine computes anyway, so the engine is not doubled.

**Knowledge is per-owner state outside the four processes.** A `Picture` has two resolutions. The aggregate is national totals per owner per kind. The detail is per region, only for an attention set: own regions (read straight from the truth), neighbours, watched regions, and regions where the owner's forces stand. Memory is bounded by rules, not by world size. `observe` writes `truth * (1 + gauss(seed, owner, cell, day) * sigma(coverage))`. The noise is a pure hash, so re-observing the same day gives the same estimate. Each owner's picture has exactly one writer, per separate-before-serializing. Watching that costs something is an ordinary `watch` intent consuming real amounts. The UI and the habits receive only a `Lens`. They cannot ask for the truth, because the type has no such method.

**One order shape.** `Order = { by, verb, subject, target, quantity? }` is exactly the drag gesture. `resolveOrder` is pure and uses one table for every owner. It turns the order into `OrderEffect`s (start intent, end intent, schedule setting, set stance), and those become events. Orders never touch amounts. Intents become reactions, which act at the rates the world allows, so orders take real time. Limits are consequences. An infeasible order still becomes an intent that stalls or ends as `impossible`, and that ending is an event with a limiter as its cause. Only meaningless combinations, such as giving a setting to a link, are refused. Each owner has one live intent per key. A 'will' intent is never replaced by a 'habit' one, which is how "wherever the player steps in, the nation follows; elsewhere habits" works. Fronts are armies whose task is take or hold. Their state is derived, not stored.

**Determinism is encoded, not hoped for** (`det.ts`). Kernels use only IEEE-exact operations: `+ - * / sqrt min max floor`. `Math.exp` and `Math.pow` are not required to be correctly rounded, and engines differ, so `dexp` is a fixed polynomial. There is no RNG state. Every draw is `noise(seed, stream, a, b, day)`. Loops run in index order. Orders land at day boundaries, ordered by `(day, seq)`. A save file is the snapshot hash, the rules hash, the seed, and the player's orders. Habit orders are re-derived on load. A lint that bans `Math.*` and `Map` iteration in `network.ts` encodes the rule in structure, per encode-lessons-in-structure.

**Boundaries** (per boundary-discipline). `parseSnapshot` and `parseRules` validate everything and return every error with its JSON path. Inside the core, ids are branded (`RegionId`, `CellId`, `ReactionId` ...) and trusted. Wire shapes never leave `snapshot.ts`.

**Module map.** There are 12 files, and a question never crosses more than three: `sim.advance -> network.step -> law`.

| File | Owns |
|---|---|
| `ids.ts` | brands, `Label`, `Labelled` |
| `det.ts` | hash noise, exact math |
| `rules.ts` | kinds, properties, recipes, drifts, flows, contest, settings, habits, params |
| `snapshot.ts` | the JSON boundary, producing `World0` |
| `world.ts` | `Geography`, `Structure`, `State`, cell layout |
| `network.ts` | reactions, the laws, `step` |
| `orders.ts` | `Order`, `Thing`, `Task`, `Intent`, `resolveOrder`, `obviousVerb` |
| `causes.ts` | events, `applyEvent`, checkpoints, `why` |
| `knowledge.ts` | pictures, `observe`, `Lens` |
| `habits.ts` | `decide` |
| `sim.ts` | the public `Sim` (issue, advance, lens, save) |
| `harness.ts` | `run`, `compare`, `tune` |

**Interface depth.** The public surface is `createSim` plus four methods, a `Lens` of about ten reads, and three harness functions. Behind it sit compilation, rationing, the contest rule, seat resolution, the event log, checkpoints, knowledge, habits, and determinism. Callers never coordinate stages.

**What it deliberately does not do.** There are no per-topic modules, no meters (front state and approval are derived from real amounts), no RNG object, no unit below a region, and no per-change cause log.

## Synthesis decision

Left for arena.

## Tradeoffs accepted

- We accept why-chains with weekly resolution and a single binding constraint per reaction, in exchange for causes that cost one add per reaction per day. "Food fell because of three equal causes" reports the largest one first.
- We accept a closed set of seven laws in code, in exchange for every topic being data. A truly new law shape needs a code change and a new segment. Nothing in the first slice needs one.
- We accept full static cells (`R x K`, including zero cells such as fuel in a sea zone), in exchange for one multiply-add per access. At world scale that is 15k x 8 x 8 B = about 1 MB.
- We accept that properties mix amount-weighted on every inflow. Refugees bring their mood. This is a simple rule, kept until the watched year looks wrong.
- We accept seats as zero-area regions. A reader might take them for a hack. They are what lets owner stocks, treaties, and thin powers reuse regions and links with no second mechanism.
- We accept one-pass proportional rationing, which is not optimal allocation, in exchange for being order-independent and deterministic.
- We accept that holders and stances are public knowledge to every owner. Hidden ownership is deception, which is deferred.

## Alternatives considered

- **Process modules over a shared world** (`convert.ts`, `flow.ts`, `contest.ts`, `drift.ts`, each with its own data and loop). The interface looks just as small. But each module must re-implement rationing, cause attribution, and determinism. The why-chain then has to adapt to four shapes. Causes would need a log per module, which doubles the engine. Lost on rubric 1 and 3.
- **Entity records** (`Region { amounts: Record<Kind, number> }`, an object graph). It is easier to read in a debugger, but the step allocates and chases pointers, so 15k regions miss the speed budget. Causes would need a per-object history. Lost on rubric 2.
- **A per-change cause log** (every scatter appends `(cell, delta, reaction)`). It answers why exactly, but it writes about 100k entries per day for the slice and 1.4M at world scale. It cannot stay on. Replay-on-demand was the other cheap option. It needs a full re-simulation per click and couples `why` to the step. Comparative statics over `cum` gets the same chain from numbers already computed.

## Implementation reconciliation

Nothing yet.

## Open questions and risks

- Can a weekly checkpoint answer the questions players actually ask ("why did this fall yesterday")? If not, should the last 7 days keep daily `cum` copies? The slice cost is about 300 KB per day of history.
- Pressure flow moves goods toward scarcity with no prices. Will that reproduce 2025 trade volumes between China, Japan, and Korea, or does trade need a money counter-flow on the same link?
- Lanchester square overstates a numerical edge. Is that acceptable for "one plain rule", or should the contest law take a configurable exponent (square vs linear) as a param?
- Should observation detail at world scale be capped per owner (a few thousand regions), and what does the player see beyond it: aggregate only, or "unknown"?
- Uprisings and coups as contests need an owner to appear from inside a nation. `OwnerRecord.parent` and append-only owners allow it, but splits are deferred. Is it right to leave them out of slice 1 entirely?

## Next implementation step

Implement `parseRules`, `parseSnapshot` for a three-region toy file, `compileStatic`, and `step` for the Recipe and Drift segments only. Then make `harness.run` reproduce a hand-computed year for the toy world bit for bit in Node and Chrome.
