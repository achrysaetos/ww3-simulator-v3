# AGENTS.md

Read this first. It carries the vision, Cal's decisions and taste, and what to build next. `docs/core.md` explains how the engine works across modules; read it before changing the engine. `docs/decisions.tsv` records why each choice was made. Everything else can be read from the code.

## What this is

A world simulation game. It starts as the real world on 1 January 2025, built from sourced data, and runs on its own. The player is the will of one nation. East Asia is modelled in depth (China, Taiwan, Japan, both Koreas, US forces there); the rest of the world is thin. It is a TypeScript engine plus a canvas map, built with Vite and published as a single-page artifact.

The owner is Cal. Cal sets the vision and makes product calls. Agents own the engineering judgement and are expected to use it.

## The vision

The most capable, realistic world simulation we can build, made into a game that is genuinely enjoyable. Anything possible in real life should be representable, but the player only feels the parts that bear on what they want. There is no built-in goal: the player brings an ambition, the world supplies the pressure.

**The loop the player should live in.** I want something. I can see what stands in my way. I commit scarce things toward it, and every choice costs something else. I watch the plan meet reality. I can tell why it worked or failed, and it was my doing. For any feature ask: what decision does this create, and how will the player see that it mattered?

## Decided with Cal (24 to 25 Oct 2026)

- **The world** is regions holding amounts of real things, joined by links, owned by nations that decide. Four processes change it: convert, flow, contest and change over time. Anything new is a new kind of amount or a new rule row.
- **Who you are.** The will of one nation. Limits come as consequences, never as refused orders. You see only what your nation knows.
- **How you act.** Drag a thing onto a thing and the obvious verb happens; a verb ring only for momentous acts. The player's **aim** is the spine: drag the flag onto a district to take or protect it, and the strip shows what stands in the way, as seen.
- **Battles are automatic.** The player chooses where, when and with what, plus two calls in a battle (commit reserve, pull back). In-battle control was rejected as "too granular".
- **Time.** One continuous clock with a speed dial that slows for big moments.
- **AI nations start wars rarely, with a motive** (a claim, a threat, an opening), only when not deterred, after a buildup that shows on the rival's intelligence line.
- **The look is Atlas**: paper land, inked coast, relief shading, framed unit tokens with kit silhouettes, a 360 px margin panel. Night and sound wait until Cal asks.
- **Simplified because it was overindexed** (do not re-add): per-user rationing tables, a separate leading-edge chip stock, three munitions kinds and a reserve slider, satellite schedules, thousands of strikeable sites, forecast-matching checks.

## What to build next

The engine is broad enough. The work now is playability, led by Cal playing.

1. **Cal plays; fix what is flat or confusing.** Nothing outranks this.
2. **A visible, steerable air war.** Air defence alone halves casualties in a war, yet the player cannot see or steer air power.
3. **The rest of the Atlas Alive look, if Cal wants it:** pencil route and stamp for orders, blackouts and wrecks that stay, headlines and a chronicle.
4. **Then let play decide** what to model next. Known gaps, in rough order: the US as a full nation whose will can waver; an escalation ladder (grey-zone pressure, quarantine, blockade, war, nuclear threats); deals and shifting alliances; the rest of the world when a scenario needs it.

## How to work

- **Act on reversible work without asking.** Branches, commits, refactors, experiments, rebuilding the artifact. Present the result and let Cal correct it. Stop for anything irreversible: deleting data, force-pushing shared branches, deploys, messages outside the project.
- **Ask Cal only for product or taste calls no experiment can settle.** Facts you can observe by running something (behaviour, timing, layout, balance) are yours to find out. When you do ask, ask once, recommend an option, and keep working on it while you wait.
- **No paper loops.** Cal loses patience with rounds of reviews and revised documents. Prototype, play it, measure it, then decide.
- **Subtract before you add.** Delete dead weight first. Prefer the smallest change that solves the problem. Collapse internals to the simplest shape that still produces what the player sees.
- **Redesign, don't bolt on.** A new requirement is integrated as if it had been there from the start: a new kind of thing is a new row of data, never a new subsystem.
- **Fix root causes.** Reproduce first. Trace a wrong number through its why-chain to the rule that causes it. Never tune a guess just to make a check pass.
- **Prove it works on the real thing.** "It compiles" is not done. Run the checks below, drive the map with the verify skill, and look at the screenshots yourself: is the screen calm, would a stranger understand it?
- **Definition of done.** A face, a lever and a moment (or the foundation one needs); works for AI nations through the same orders; a behaviour test and a verify recipe; numbers labelled; a decisions row; Cal told in plain words what to try.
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
| `tools/` | Headless checks: `year.ts`, `personas.ts`, `fuzz.ts`, `sanity.ts`, `scenario.ts`, `check.ts` (runs them all); `artifact.mjs` bundles the page |
| `tests/` | Vitest unit and behaviour tests |
| `docs/` | `core.md` (how the engine works), `decisions.tsv` (why) |
| `.claude/skills/verify/` | Drives the real map in headless Chromium: launch, doctor, recipes, feature map |

## Checks before you push

```bash
npm run check   # tsc, vitest, year (believable untouched year + CPU budget), personas, fuzz 20 120, sanity (19 player-visible checks)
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
