# AGENTS.md

Read this first, then `docs/design.md` (what the game is and where it is going) and `docs/core.md` (how the engine works). Those three files carry the project's judgement. Everything else can be read from the code.

## What this is

A world simulation game. It starts as the real world on 1 January 2025, built from sourced data, and runs on its own. The player is the will of one nation. East Asia is modelled in depth (China, Taiwan, Japan, both Koreas, US forces there); the rest of the world is thin. It is a TypeScript engine plus a canvas map, built with Vite and published as a single-page artifact.

The owner is Cal. Cal sets the vision and makes product calls. Agents own the engineering judgement and are expected to use it.

## How to work

- **Act on reversible work without asking.** Branches, commits, refactors, experiments, rebuilding the artifact. Present the result and let Cal correct it. Stop for anything irreversible: deleting data, force-pushing shared branches, deploys, messages outside the project.
- **Ask Cal only for product or taste calls no experiment can settle.** Facts you can observe by running something (behaviour, timing, layout, balance) are yours to find out. When you do ask, ask once, recommend an option, and keep working on it while you wait.
- **No paper loops.** Cal loses patience with rounds of reviews and revised documents. Prototype, play it, measure it, then decide.
- **Subtract before you add.** Delete dead weight first. Prefer the smallest change that solves the problem. Collapse internals to the simplest shape that still produces what the player sees.
- **Redesign, don't bolt on.** A new requirement is integrated as if it had been there from the start: a new kind of thing is a new row of data, never a new subsystem.
- **Fix root causes.** Reproduce first. Trace a wrong number through its why-chain to the rule that causes it. Never tune a guess just to make a check pass.
- **Prove it works on the real thing.** "It compiles" is not done. Run the checks below and drive the map with the verify skill.
- **Keep a decision trail.** Every design or calibration choice gets a row in `docs/decisions.tsv` (6 tab-separated columns). Append; keep the column count.
- **Use the pstack skills and poteto-mode** for coding work in this repo (architect before code that crosses module boundaries, deslop and no-comments before commit, interrogate contested designs). Run `maintain-verification-skill` after significant changes.

## Taste (Cal's, learned the hard way)

- **Intentionality, not gimmicks.** Every feature must have a **face** (the player sees it), a **lever** (the player can change it) and a **moment** (it pays off visibly on screen). A system with none of these stays invisible underneath or is cut. Explosions, badges or music added for their own sake are gimmicks.
- **No option menus, no advisors.** The player acts from their own intent. Information says what is true and never suggests what to do.
- **No micro-management.** "Let them fight, I steer." Battles resolve on their own; the player chooses where, when and with what. No in-battle unit control.
- **Clean, real, calm screen.** Real geography, real places, minimal UI, details on demand. No dashboards, stat grids, legends, abstract hexes, or piles of circles and boxes. Check a render before showing it.
- **Real things, not meters.** Beliefs are counts of people who hold them. Prices, stocks, sites and kit are real quantities.
- **Foundation over detail.** Don't overindex on matching expert forecasts; nobody knows the future and hidden factors abound. Checks exist to catch absurd results (off by several times), not to hit a forecast. Depth should come from systems interacting, not from more parameters.
- **Plausible and honest.** Every number carries a label: **measured** (computed by a script from a named input), **sourced** (quoted from a named document) or **guess**. Say which when you report a number.

## Talking to Cal

- Lead with the answer or the decision needed. Short, plain, scannable sentences. No jargon, no em-dashes, no colon connectors mid-sentence.
- Cal may not remember earlier messages. Restate the context needed in a line or two each time.
- Back claims with what you checked. Say when something is a guess.
- Cal is skeptical until convinced and pushes back on rushing. Candour beats agreement: say "this doesn't earn its place" when true.

## Repo map

| Path | What lives there |
|---|---|
| `src/engine/` | The simulation. `world.ts` (state layout, KIND slots), `rules.ts` (topics as reaction rows), `step.ts` (daily step), `laws/` (convert, flow, contest, change, people, politics, supply, sea, build), `habits.ts` (how nations decide), `orders.ts` (the one order type), `knowledge.ts` (what each nation sees), `beliefs.ts`, `goods.ts`, `sites.ts`, `statecraft.ts`, `why.ts` (why-chains), `save.ts`, `snapshot.ts` (data to world) |
| `src/ui/` | The canvas map and panel. `main.ts` boots and exposes `window.game` for the verify recipes |
| `data-build/` | Scripts that fetch and build the snapshot (`out/world.json`, `sites.json`, `goods.json`, `popgrid`, `geometry`). Rerunnable |
| `tools/` | Headless checks: `year.ts`, `personas.ts`, `fuzz.ts`, `accept.ts`, `scenario.ts`; `artifact.mjs` bundles the page |
| `tests/` | Vitest unit and behaviour tests |
| `docs/` | `design.md`, `core.md`, `decisions.tsv`, past arena designs and reviews |
| `.claude/skills/verify/` | Drives the real map in headless Chromium: launch, doctor, recipes, feature map |

## Checks before you push

```bash
npx tsc --noEmit
npx vitest run
npx tsx tools/year.ts          # a believable untouched year, plus a speed budget
npx tsx tools/personas.ts      # scripted strategies stay within plausible bands
npx tsx tools/fuzz.ts 20 120   # random orders never break invariants
npx tsx tools/accept.ts        # player-visible outcomes stay sane
```

Then drive every recipe in `.claude/skills/verify/recipes/` with the `play=` query named in its header (default `play=CHN`); see `.claude/skills/verify/SKILL.md`. Timing checks flake when the machine is loaded; rerun alone before calling it a failure.

## Shipping

- Work happens on the branch named for the session; commit with clear messages. Do not put model names in repo files.
- The playable build is published as a claude.ai artifact: `npx vite build && node tools/artifact.mjs`, then publish `dist/artifact.html` with its `dist/assets/index-*.js`.

## Engine invariants

- Deterministic: no random state; noise is a hash of seed, place and day. Same snapshot and orders give the same world bit for bit.
- Every write goes through the cause recorder so every number has a why-chain.
- The player and AI use the same orders and the same laws. The player's orders are never refused for political reasons; consequences come through the world.
- Nations decide from what they have seen, not from the truth.
- Saves walk state generically; a change in state layout must keep `tests/save.test.ts` passing.
