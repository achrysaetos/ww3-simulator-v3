# Implementation plan

How to work on the game and what to build next. It is written for an agent arriving with no context.

Read first, in this order: `AGENTS.md` (how to work and Cal's taste), `docs/design.md` (the vision and the face/lever/moment rule), `docs/core.md` (how the engine works). Skim `docs/decisions.tsv` for the last 30 rows.

## 0. The one idea to keep in your head

The engine is good. The game is missing. Players feel nothing because the deepest systems have no **face** (seen on screen), no **lever** (something the player changes) and no **moment** (a visible payoff). Every change gives a system its face, lever and moment, organised around the player's **aim**.

If a task you are doing does not add a face, a lever or a moment, or the foundation one of them needs, stop and ask yourself why you are doing it.

## 1. How to run every change

Do these steps for each change. Do not skip steps; the checks have caught real bugs every time.

1. **Re-read the ask.** Write its data shape as TypeScript types first (in a scratch file or the PR description). Getting the shape right makes the code obvious. Use the `pstack:architect` skill when the change crosses module boundaries.
2. **Subtract first.** Look for code the change makes obsolete and plan to delete it in the same change. Never leave an old path and a new path side by side.
3. **Build in small units.** Each unit ends with `npx tsc --noEmit` and `npx vitest run` passing, and a commit.
4. **Add behaviour tests** that would fail if the feature broke. Test what the player sees, not internals.
5. **Add or update a verify recipe** in `.claude/skills/verify/recipes/` that drives the feature through the real map with the real mouse, and a feature file in `.claude/skills/verify/features/`.
6. **Run `npm run check`**, and every recipe with its `play=` query. Rerun a timing failure alone before believing it.
7. **Look at it.** Take screenshots with the recipe and look at them yourself. Is the screen calm? Would a stranger understand it? If not, fix it before showing anyone.
8. **Log decisions** in `docs/decisions.tsv`, one row per real choice (6 tab-separated columns).
9. **Update docs.** `docs/core.md` for engine changes, `docs/design.md` "Where it stands" for the player-visible change.
10. **Publish and tell Cal** in a few short sentences: what you can now do, what to try first, the screenshot, and anything you are unsure of. Then continue with the next item unless Cal redirects.

## 2. Rules that will save you

- **Topics are data, not modules.** A new kind of thing is a new row (a rule in `rules.ts`, a kind in `world.ts`, a data entry), never an "economy module" or "battle subsystem" with its own rules.
- **Same rules for everyone.** The player and AI nations use the same orders (`orders.ts`) and laws. If you give the player a lever, AI nations get it through `habits.ts` too.
- **Nations decide from what they have seen.** AI code reads foreign forces through `believed` in `knowledge.ts`, never the truth.
- **Every write goes through the cause recorder** so why-chains keep working (`why.ts`).
- **Determinism.** No `Math.random`, no iteration over `Map` insertion order that depends on timing, no wall-clock. Noise is `hash01` of seed, place and day.
- **Saves.** New state goes into `State` as typed arrays or plain data so `save.ts` picks it up. Keep `tests/save.test.ts` passing; bump `SAVE_FORMAT` if the meaning of a field changes.
- **Labels.** Every new number carries measured, sourced (with the source) or guess, in code next to it.
- **Speed.** `tools/year.ts` must simulate a year in under about 3 seconds. Profile (`node --cpu-prof`) before optimising; the hot spots are usually in `laws/convert.ts`, `reactions.ts` and `laws/supply.ts`.
- **Calm screen.** Nothing new on the map unless it matters at that zoom. Prefer showing something only when selected, or only at a close zoom.
- **No option menus.** Levers are drags, chips the player presses, or a slider in a panel. Never a list of "suggested actions".
- **No tuning to pass a check.** If a sanity check fails, find the cause through the why-chain. Checks catch absurd results; they are not targets.

## 3. Next

Phases 1 to 8 of the first plan (named units, the aim, the arsenal, battles, supply, opinion, AI intent, presentation) were built on 25 October and are in `docs/decisions.tsv` and git history. The engine is broad enough; the work now is playability, led by Cal playing.

1. **Cal plays; fix what is flat or confusing.** Nothing outranks this.
2. **A visible, steerable air war.** Air defence alone halves casualties in a war (a quick ablation run), yet the player cannot see or steer air power. Make control of the air a contest on the map and let the player choose where air power goes.
3. **The rest of the Atlas Alive look, if Cal wants it:** the pencil route and stamp for orders, blackouts and wrecks that stay, headlines and a chronicle. Night and sound only when Cal asks.
4. **Then let play decide** what to model next. Known gaps, in rough order: the US as a full nation whose will can waver; an escalation ladder (grey-zone pressure, quarantine, blockade, war, nuclear threats); deals and shifting alliances; the rest of the world when a scenario needs it.

## 4. Definition of done for any feature

- It has a face, a lever and a moment, or it is foundation one of them needs.
- It works for AI nations through the same orders and laws.
- Every check passes; a recipe drives it through the real map; screenshots look calm.
- Numbers are labelled; decisions are logged; docs are updated.
- Cal can try it in the published build, and you told Cal in plain words what to try.

## 5. When to ask Cal

Ask only about taste and product direction: what the game should feel like, which aim types matter, whether AI may start wars, art direction choices. Ask once, recommend an option, keep building your recommendation while you wait. Never ask about something you can find out by running it.
