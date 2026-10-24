# Air strikes

Air wings are triangles. Dragging one onto a hostile region, or onto an enemy force at sea, makes the wing strike that target every day from its base until it gets a new target or runs out of planes. Against a nation at peace, the ring asks first. Damage falls on enemy forces there. Where none stand, it falls on output capacity and energy stocks, down to a dispersed floor of 30% of normal capacity. Enemy planes in and next to the target shoot back. A red dotted arc and a crosshair mark each live strike.

## Sub-features

- `strike-ring` offers `Strike <region> (war with <nation>)` against a nation at peace.
- `strike-daily` keeps the strike live (`striking`) and records damage in the day's report.
- `strike-end` ends the strike as `impossible` when the target is out of range (1,200 km), nothing hostile is left, or no planes are left.
- `strike-ai` makes idle AI wings strike invaders or blockaders near their ground, but not into stronger air defences.
- `air-rebase` moves a wing dragged onto your own ground there in a day.

## How to get to it (user POV)

- Drag one of your air wing triangles onto a target.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Strike.** Zoom to Quanzhou at k 45, drag China's air wing nearest Taipei onto Taipei, and confirm the ring. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/strike.cjs`. The toast reads `Air wings striking Taipei every day: war with Taiwan.`.
- **Damage.** After 10 days, `sim.report().strikes` has a positive damage.
- **Proof.** The `striking` screenshot shows the arc and crosshair, and `log.txt` has the damage.

## Gotchas

- A strike's damage goes to forces first, so a garrisoned city loses troops before its industry.
