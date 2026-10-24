# Architect brief: the simulation core

Read `docs/design.md` first. It is the agreed design and the source of truth.

## Artifact

A design package for the simulation core of a brand-new TypeScript codebase (greenfield, nothing to integrate). Type sketch, function signatures with `throw new Error('not implemented')` bodies, module map, and a one-page rationale. No implementation.

## What the core must do

- Hold the world as **regions holding amounts, joined by links, owned by owners who decide**, and advance it with exactly four processes: convert, flow, contest, change over time. A new kind of thing must be a new row of data (a new amount kind, a new recipe), never a new system.
- First-slice amount kinds: people (count, with a mood property), food, fuel, goods, money, factories, forces (with a readiness property), technology.
- Scale: about 1,000 land regions (East Asia's districts, merged to 20-150 km) plus about 100 sea zones, about 10 owners in depth plus a few thin outside powers (US, Europe, Russia, rest of world) that have no district detail. Must later grow to the whole world (about 15,000 regions) without a redesign.
- Time: one continuous clock for the player. Internally pick what fits (a fixed daily step is acceptable). A watched year must simulate in a few seconds in a browser, and the game must run at up to about one game month per real second.
- Deterministic: same snapshot + same seed + same orders = same world, bit for bit, in Node and the browser.
- **Every change remembers its cause.** The player can click any amount and ask "why did this change?" and get a short chain (for example: Taipei food fell because the Taiwan Strait sea link was cut because China's navy contests that sea zone). Must be cheap enough to keep on.
- **Owners decide from their own estimates**, not the truth. Each owner has a picture of other owners' amounts with age and error, fed by watchers. The player sees the world through their nation's picture.
- **The player and AI act through the same orders.** An order is an owner applying a verb (take, hold, strike, give, move, change, watch) to a target (a region, link, amount, or another owner), and takes real time. Laws and policies are settings on owners and regions, changed with `change`.
- **Generals fight; the player steers.** The smallest military thing ordered is a front or an army (forces in a set of regions with a task). Contest between forces uses one plain rule.
- Data enters from a built snapshot file (JSON) of facts per region and owner, each number labelled measured, sourced or guess. Parse it at the boundary into domain types.
- The UI (a map) reads state and emits orders. It never reaches inside the engine.

## What the core must not do

- No separate subsystems per topic (no "economy module", "military module", "diplomacy module" with their own rules). Topics are data.
- No abstract meters or scores. No advisor that suggests actions.
- No unit below region size.

## Rubric the candidates will be judged on

1. **One abstraction.** How completely the four processes over regions/amounts/links/owners carry the first slice, with topics as data rather than code.
2. **Data shape and speed.** Struct-of-arrays or equivalent that makes a daily step over 1,000-15,000 regions cheap; access patterns traced.
3. **Causes and knowledge.** How the why-chain and each owner's estimates fit without doubling the engine.
4. **Order surface.** How small and uniform the order API is for both the player and AI.
5. **Reader load.** Few modules, short call chains, invariants in types.
6. **Calibration.** How easily rates and recipes are tuned against real 2025 figures by a headless harness.

## Output

Write to the output directory you are given:
- `design.md` shaped per the architect skill's rationale template.
- `sketch/` with the `.ts` type and signature files.
