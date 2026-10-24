# Simulation core: candidate c3 ("one write path")

Sketch type-checks under `tsc --strict` (`/tmp/arena-core/c3/sketch/*.ts`, 10 files, bodies unimplemented).

## Problem

Greenfield TypeScript core for a world of ~1,100 regions (land + sea) now and ~15,000 later, ~10 deep owners plus thin powers, that must run a year in a few seconds, stay bit-for-bit deterministic in Node and browser, answer "why did this change?" for any amount, and let every owner decide from its own picture. Topics (food, fuel, war, law) must be rows of data, and the player and AI must share one order surface. The non-obvious part is making causes and knowledge fall out of the engine instead of doubling it. Constraints from `docs/design.md`: four processes only, nothing below region size, no advisors, no abstract meters, every number labelled measured/sourced/guess.

## Usage (caller's view)

```ts
// harness (build step 1): headless year against real 2025 figures
const rs = JSON.parse(readFileSync('data/ruleset.json')) as Ruleset;
const parsed = parseSnapshot(JSON.parse(readFileSync('data/east-asia-2025.json')), rs);
if (!parsed.ok) throw new Error(parsed.errors.map(e => `${e.path}: ${e.problem}`).join('\n'));
const series = runYear(parsed.snap, rs, /*seed*/ 7);
console.table(score(series, parsed.snap).misses);          // "china.food: sim -12% vs sourced 2025, leans guess"
sweep(parsed.snap, rs, 'rules.farming.perDay', [0.8, 1, 1.2].map(x => x * base), 7);

// UI: the map reads a View, drag-and-drop emits an Order, the sidebar asks why
const sim = createSim(parsed.snap, rs, 7);
const china = ownerByName('China');
const v = sim.view(china);
paint(regionsOf(v), r => v.read(FOOD, r));                  // {value, ageDays, sigma}: own regions exact, foreign stale/noisy
const res = sim.submit({ owner: china, origin: 'will',
  act: { verb: 'take', target: { kind: 'region', id: taipei }, by: eastTheatre } });   // drag formation onto Taipei
if (!res.ok) toast(res.reason);                              // a world fact: "route cut at link 38"
onClick(cell(region, FOOD, taipei), c => showChain(sim.why(c)));
// -> [Taipei food fell (flow food-by-sea, via strait-3.condition) <- strait-3.condition fell (contest naval-blockade, via order#412)
//     <- order#412 China take sea-zone 51]

// clock (UI, 20 lines): speed dial in game days per real second
clock.advance(sim, dtMs, speed);
```

Habit AI reads the same surface: `decide(view, program, day) -> Order[]`, then `submit` with `origin: 'habit'`.

## Shape

**State is three flat tables and a topology.** `Table` is one class with one `Float64Array`, column-major (`data[col*rows + row]`), instantiated for region, link and owner domains. Amounts are stock columns; mood and readiness are prop columns (stock-weighted averages); laws, policies, border-open, treaty state are setting columns in whichever domain they belong to. A new amount kind or law is a `KindDef`/`SettingDef` row that `compile()` turns into more columns. Thin powers are one `aggregate` region with the same columns, so they need no second representation. Sea zones are regions with `where: 'sea'`. Treaties and trade deals are link-domain settings (`border.open`), not objects. Per `foundational-thinking`, snapshot, fork and the determinism check (`fingerprint`) each become a memcpy or hash of three buffers.

**Topics are rows, processes are four functions.** `Ruleset` is JSON only (no functions): `ConvertRule`, `FlowRule`, `ContestRule`, `DriftRule` rows plus `Habit` rows. `compile()` resolves names to column ids once, so kernels see typed-array indices. Coverage in the slice:
- Farming, refining, factories, upkeep, taxes: Convert (driver column, inputs, outputs, scale columns for laws/mood). Priority under scarcity is array order, so "armies eat before shops" is data.
- Food by rail, fuel by sea, trade, aid, troop movement: Flow (pressure gap over links, capped by capacity x condition x gate, pro-rata when oversubscribed, optional `pays` counter-flow of money).
- Battle, blockade, bombing, capture, coup-as-unrest: Contest, one square-law attrition rule with `EffectTerm`s (damage a stock, cut a link, shove a prop) and a capture clause.
- Births, wear, mood-from-food, technology, slew of laws toward ordered values: Drift (growth, decay, pull toward a ratio of columns).

**One write path gives causes for free.** Every kernel changes cells only through `post(data, idx, cellIdx, delta, rule, src, ledger)`. `post` clamps, adds, and keeps the largest-magnitude `(rule, src)` of the tick per cell. At tick close, `sweep` compares that dominant cause with the cell's current journal run and appends only on change. Steady states write nothing. `src` is a packed `CellRef`: a flow cites the link it rode, a link's condition cites the order that cut it, and an order cites its trigger (the picture cell a habit acted on). So the Taipei chain crosses domains with no per-topic code: `why()` is a linked-list walk of at most six hops, reading each source at the same `at` day. Cost on the hot path: 3 compares and 1 add per post, plus one sweep over touched cells. Honest limit: a fixed ring; overwritten runs end the chain with `RULE_NONE`.

**Knowledge is a shadow of the same columns.** `Picture` (deep owners only) holds `est`, `age`, `sigma` for watchable columns of foreign regions; own regions are read from truth (age 0). `observe()` runs last each tick: seen cells copy truth plus counter-based noise scaled by sensor strength (forces and tech from the `sensorCol`), unseen cells age and widen. `View` is the only read type the UI and habits ever get; `Sim` exposes no truth getter to the UI (`sim.truth` is typed apart for the harness). A `watch` order adds a sensor row, so watching is an order like any other.

**One order surface.** `submit(Order)`, `cancel`, `orders`. `Act` is a seven-arm union with per-verb payloads, so `strike` with a value or `change` without a setting cannot be written. Orders take real time (`remaining` days from link distances) and then compile each day into rows in two scratch lists the processes already read: `engagements` (take/hold/strike feed Contest) and `transfers` (move/give feed Flow); `change` slews a setting through `post` with `RULE_ORDER`; `watch` adds a sensor. A formation is a label over forces already in regions (no stock of its own), carrying `FrontStatus` derived each tick; its order ends itself with a stated world reason when impossible. `origin: 'will'` supersedes a `'habit'` order on the same conflict key, so "the nation follows my intent here and its habits elsewhere" needs no AI-mode flag. `submit` is idempotent per (owner, act).

**Determinism.** Fixed process order, fixed rule order, no `Map`/`Set` iteration in kernels, no wall clock, counter-based `Rng.u(tick, stream, index)` so draws do not depend on call order, and only `+ - * /` and `sqrt` in kernels (no `Math.exp/pow/sin`, whose last bit can differ between engines). Pictures use `Math.fround` Float32.

**Depth.** Public surface is `createSim, step, run, submit, cancel, orders, view, why, save, fingerprint` plus the `Ruleset`/`Snapshot` data types. Hidden behind it: compilation, rationing, pressure flow, attrition, causal journal, observation noise, order timing, habits. Callers see no wire types (`RawSnapshot` stays private to `snapshot.ts`), no column arrays, no cause bookkeeping.

**Modules (call chain from UI to a write is `sim -> processes -> cause.post`, three files):** `ids` (brands, `CellRef`, `Labelled`), `ruleset` (data shapes), `snapshot` (the one parse boundary), `world` (Table, Topology, Program, create/fork/fingerprint), `cause` (post, sweep, why), `knowledge` (Picture, View, observe), `orders`, `processes`, `decide`, `sim` (facade), `harness`.

**Calibration.** Every tunable is a `P` with label and source inside the `Ruleset`. `listParams`/`withParam` address them by dotted path, so the harness edits rates without touching code or recompiling kernels. `score` ties each miss to the weakest label among the rules feeding that column (`leans: 'guess'` means a tuning job, not a bug). Snapshot labels ride in a byte array beside the data.

**Speed trace** (R regions, E directed links): convert and drift are flat column sweeps skipping rows where the driver is zero; flow is two passes over E; contest touches only active engagements. Slice ~65k cell-ops/day, ~24M per year (tens of ms in JS). World scale ~0.9M/day, so a month per second is ~27M cell-ops/s. The post ledger adds a constant factor under 2x. Pictures for 10 deep owners are ~1 MB; at 30 deep owners and 15k regions ~65 MB (lazy age update available without changing `View`).

## Synthesis decision

Left for the arena orchestrator. Grafts worth offering from this candidate: the dominant-cause journal with `CellRef` sources (cheap why-chains), `Picture` as a column shadow behind a read-only `View`, and verbs-as-compiled-rows-into-engagements/transfers.

## Tradeoffs accepted

- We accept a closed set of four rule shapes (ratio targets, square-law attrition, pressure flow) in exchange for topics being pure data and rules being tunable by path. Anything needing a new functional form needs a new field, not a plug-in; this is deliberate, not an oversight.
- We accept one dominant cause per cell per day in exchange for near-zero journal cost. A cell moved equally by two causes blames the larger; the other is lost.
- We accept sequential reads of live stock in Convert (rule order is priority) over a pure double-buffered step, in exchange for no negative stocks and no rationing pass. Results depend on rule order, which is therefore data and labelled.
- We accept column-major single buffers over per-region objects; debugging is by `View` and `why`, not by inspecting an object.
- We accept pictures as dense shadows of watchable columns for deep owners only; thin powers see only themselves plus aggregates they watch.
- We accept a daily step even for slow processes (technology accrual); cheap enough that a multi-rate scheduler is not worth its reader load.

## Alternatives considered

- **Entity-component world** (each region an object with amount list). Natural to read, but fails the access pattern: daily sweeps chase pointers, and fork/save/hash are walks. Exposes structure to callers; shallow win.
- **Event-sourced engine** (processes emit event objects, a reducer applies them, causes are the events). Perfect why-chains, but allocates millions of events a year and doubles the engine (emit plus reduce). Our `post` ledger keeps the one useful bit (dominant cause) at array cost.
- **Per-owner private world copies** (each owner simulates its own beliefs). Unifies knowledge with the engine but multiplies state by owners and makes divergence the default. Rejected for Picture + noise at the observe boundary.
- **Expression-language rules** (formulas as strings). Maximal flexibility, but needs a parser/evaluator in the hot path and weakens `withParam` tuning. Four fixed shapes cover the slice; revisit only if a real case forces it.

## Implementation reconciliation

Empty. No implementation yet.

## Open questions and risks

- Should `why()` for foreign cells in a Picture explain the truth-side chain or only what the owner knows? As sketched it is truth-side, which leaks facts to the player. Should the chain be filtered by what the View could see?
- Is one dominant cause per cell per day enough for the Taipei example when a lane is partly cut and partly congested?
- Does square-law attrition with a hold bonus give plausible fronts on the 20-150 km grid, or will fronts need a movement term in Contest? Only the watched year will tell.
- Mood as a prop averaged by stock: is merging populations across moves (refugees) acceptable with a stock-weighted mix?
- The journal ring size must be measured on a real year; too small silently shortens chains.
- Are `Habit` rows expressive enough for deep owners to feel like the player, or will decision logic want a second row type (goals)?
- Thin powers as one aggregate region: does trade with them through a single node distort flow pressure for East Asia?

## Next implementation step

Implement `Table`, `compile`, `post`/`sweep`, and `convert` + `drift` for people/food/mood on a 3-region toy snapshot, with `fingerprint` checked across Node and a browser, before any flow or contest code.
