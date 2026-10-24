# Region panel and why-chains

Clicking a region opens a panel with what the player's nation knows about it. For its own regions that covers people, mood, food and energy in days, and output. Every nation sees forces, as estimates for foreign ones. Clicking a row opens the why-chain, a few plain sentences that trace why the number moved.

## Sub-features

- `panel-own` shows the full detail of an own region and the nation's tax and military sliders.
- `panel-foreign` shows only people and the forces in sight for a foreign region.
- `panel-why` opens and closes a why-chain under the clicked row.
- `panel-close` closes the panel with × or Escape.

## How to get to it (user POV)

- Click a region on the map without dragging.
- Press Escape or click × to close.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Open own region.** Zoom to Shanghai and click it. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/region-panel.cjs`. The panel shows `Shanghai`, `Public mood` and `Food in store`.
- **Why-chain.** Click the `Food in store` row. A `.why` box appears under the row with at least one sentence.
- **Foreign region.** Click Taipei. The panel shows `Taipei · Taiwan` and `People`, but no `Public mood`.
- **Proof.** The run's screenshots `zoomed`, `why-open` and `foreign`, and the panel text in `log.txt`.

## Gotchas

- On day 0 every why-chain reads "has not changed since the start". Advance a few days first to see a real chain.
- A click that moves more than 5 px counts as a drag and pans the map instead.
