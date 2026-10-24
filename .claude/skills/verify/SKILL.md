---
name: verify
description: Drive the world simulation's map (a canvas web page built with Vite) in headless Chromium to prove a change works the way a player sees it. Use after any change to src/ui, src/engine or the data build, or when asked to check, screenshot or play the game.
---

# Verify the world map

The game is one page: a canvas map of East Asia (`#map`), a top bar (`#bar`: `#date`, speed buttons `button[data-speed="0|1|7|30"]`, nation picker `select#who`), a details panel (`#panel`, rows `.row`, why-chain `.why`), a verb ring (`#ring`, momentous choice `button.danger`) and toasts (`#toasts`). Regions are drawn on the canvas, so they have no DOM handles. The page exposes `window.game` for that: it maps region names to screen points and reads state, and recipes click and drag at those points with the real mouse.

Engine-only checks do not need this skill. Run `npm run year` (the believable-year gate) and `npx tsx tools/scenario.ts <name>` for those.

## Launch

```bash
.claude/skills/verify/scripts/serve.sh          # builds dist/, serves it, prints http://localhost:4173/
PORT=4180 .claude/skills/verify/scripts/serve.sh # a second, isolated instance
```

It is ready when it prints the URL. It refuses a port that is already answering but that it did not start, so it never drives someone else's instance. Each run's pid, build revision and server log live in `.verify/run-<port>/`. The build is a snapshot: after editing `src/`, `index.html` or `data-build/out/`, run `stop.sh` and then `serve.sh` again.

## Doctor

```bash
.claude/skills/verify/scripts/doctor.sh
```

Read-only. It reports whether the server is ours and answering, and whether the build revision matches the checkout or uncommitted changes make it stale. It then boots the page once and fails on any page error. Run it first, and again whenever something looks off.

## Drive

```bash
node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/<recipe>.cjs [query]
```

`query` defaults to `play=CHN`. Use `play=TWN`, `play=JPN`, `play=KOR` or `play=PRK` to play another nation, or `play=-1` to watch with no fog.

Every page opens with a help card (`#help`). The driver takes a screenshot of nothing before it, presses its `Start` button (`#help-go`) after boot and logs that, so recipes start on a clear map.

A recipe is `module.exports = async ({ page, game, shot, log, mouse }) => {}`:

- `game(fn)` runs `fn` in the page. Use it to call `window.game`.
- `shot(label)` saves a numbered screenshot.
- `log(...)` writes to the run log.
- `mouse.drag(from, to)` and `mouse.click(point)` take `[x, y]` screen points.
- Assertions come from Node's `assert`. A throw fails the run, takes a failure screenshot and exits 1. Any page error also exits 1.

Shipped recipes, one per feature in `features/`:

- `recipes/region-panel.cjs`
- `recipes/drag-order.cjs`
- `recipes/clock.cjs`
- `recipes/peace.cjs`
- `recipes/blockade.cjs`
- `recipes/strike.cjs`

`window.game` reference:

- `screenPoint(name)` returns `[x, y]`, the region's screen point at the current view.
- `zoomTo(name, k)` centres the view on the region. The default `k` is about 28 for the national view. Labels show at 40 and above.
- `badges()` returns the force badges as last drawn: `{ owner, arm, total, regions, x, y }`. `arm` is `army` (a disc, troops), `fleet` (a diamond, ships) or `air` (a triangle, planes).
- `panelText()` returns the panel's text.
- `select(name)` opens the panel without clicking. It is a shortcut and not a user path.
- `advance(days)` steps the world without the clock. Use it to fast-forward after the user path is proven, and say so in the proof.
- `day()` returns the day count.
- `sim` is the engine. Read it for state and do not write to it.
- `order(verb, from, to)` issues an order without dragging. It is a shortcut.

## Evidence

Every run writes `.verify/evidence/<recipe>-<time>/`, which holds the numbered screenshots and `log.txt` (the run log). `stop.sh` never deletes evidence.

Proof standards:

- Drive the user path. Click and drag on the canvas at `screenPoint` and `badges()` positions, and press the bar's buttons. Do not use `select`, `order` or direct `sim` writes as the proof of a UI feature.
- Capture the action and the result. For example, take a screenshot of the ring before confirming and another of the map after.
- Check the state change behind what is visible. Read `game.sim.intents`, `game.sim.report()` or `game.sim.world.state` after an order.
- A screenshot alone does not prove a number. Log the value.

## Cleanup

```bash
.claude/skills/verify/scripts/stop.sh            # or PORT=4180 .../stop.sh
```

It kills only the process group this skill started on that port and removes `.verify/run-<port>/`. Evidence stays in `.verify/evidence/`, which git ignores.

## Gotchas

- The UI runs the simulation in the page. At 30 days a second, a slow day costs frame rate. Use `advance` for long fast-forwards.
- Foreign force badges are rounded estimates, and foreign regions hide their mood, food and output. A missing row is fog, not a bug.
- A drag starts only on the player's own badge or on a region holding the player's forces. Anywhere else, a drag pans the map.
- A drag onto a nation at peace opens the ring. A drag onto a nation already at war orders at once.
- Armies and fleets are separate badges. Filter `badges()` by `arm` before dragging.
