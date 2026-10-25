# Help card

Every page opens with a short card (`#help`) over the map. It names the date, says the player is the will of one nation, and teaches the four things to do: drag badges (with the three badge shapes), click a region, space for the clock, and peace from an enemy region's panel. `Start`, ×, or Escape closes it. When an autosave fits this build, `Continue <date>` sits beside `Start` (see [Saved games](./save.md)).

## Sub-features

- `help-show` shows the card on every load.
- `help-close` closes it with `Start` (`#help-go`), × (`#help .close`) or Escape.

## How to get to it (user POV)

- Open the page.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes.

- **Run.** `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/help.cjs`. The driver closes the card after boot, so the recipe reloads to see it again.
- **Content.** The card's text contains `Drag`, `Click`, `Space` and `peace`.
- **Close.** Escape hides it; after another reload, × hides it.
- **Proof.** The `help` and `closed` screenshots and the card text in `log.txt`.

## Gotchas

- `Start` is pressed by the driver on every run, so every recipe already covers it.
- The card has no `hidden` attribute in the markup, so it shows on every load by design. Escape also deselects the region and hides the ring.
