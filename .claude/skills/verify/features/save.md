# Saved games

The game saves itself to the browser's local storage on the first day of each month and whenever the clock is paused. The help card then offers `Continue <date>` (`#help-continue`) beside `Start`. Two icon buttons at the end of the bar save the game to a `.json` file (`#save`) and open one (`#open`). A save from another build, whose world data or layout differ, is refused with a toast and never loaded.

## Sub-features

- `save-autosave` writes the autosave on a new month and on pause. It writes nothing on boot, so a fresh page keeps the last game.
- `save-continue` shows `Continue <date>` on the help card when an autosave fits this build. It restores the date, the nation played, every number and the why-chains, and leaves the clock paused.
- `save-file` downloads `world-<yyyy-mm-dd>.json`, and opens a file picked by the player with a `Continued from <date>.` toast.
- `save-refuse` toasts `Your last game was not continued.` with the reason on boot, or the reason alone for a file, and keeps the running game.

## How to get to it (user POV)

- Run the clock and pause it, then reload the page and press `Continue`.
- Press the bar's down-arrow to save a file, and its up-arrow to open one.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Run.** `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/save.cjs`.
- **Autosave and continue.** It runs at a month a second for 2.5 s, pauses, and reads the date, the fingerprint, Shanghai's 17 holder cells, its panel and its food why-chain. It reloads, presses `Continue`, and asserts all of them are equal. Then it runs on a week a second and asserts the date moves.
- **File.** It saves through `#save`, reloads, presses `Start` (day 0), opens the file through `#open`, and asserts the fingerprint and the toast.
- **Refusal.** It rewrites the autosave's world hash, reloads, and asserts `Continue` is hidden and the toast says why.
- **Proof.** Dates, fingerprints, panel text, the cost of one save and the toasts in `log.txt`; the `continue-offered`, `continued`, `opened` and `refused` screenshots.

## Gotchas

- Each drive opens a new browser, so autosaves never carry from one run to the next; a reload inside a recipe keeps them.
- Opening a file or continuing resets motion, fronts and flows, so they redraw from the restored state.
- One save takes about 60 ms in headless Chromium. At a month a second that is one slow frame a second.
- The URL's `?play=` is ignored on continue; the saved nation is played.
