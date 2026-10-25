# Air strikes

Air wings are triangles. Dragging one onto an enemy infrastructure icon strikes that site instead (see [Infrastructure](./strike-site.md)). Dragging one onto a hostile region, or onto an enemy force at sea, makes the wing strike that target every day from its base until it gets a new target or runs out of planes. Against a nation at peace, the ring asks first. Damage falls on enemy forces there. Where none stand, it falls on output capacity, down to a dispersed floor of 30% of normal capacity, and on its crude, fuel, gas and coal stocks, with no floor. Every strike fires missiles from its nation's stock above its reserve (30% of its starting missiles unless the `Keep in reserve` slider says otherwise); a nation with none to spare strikes with 40% of the damage (`missileShare`, guess). Enemy planes in and next to the target shoot back, and surface-to-air kit shoots back as far as its nation has interceptors; only the attacker loses planes. A target under live strikes shows a small red jet diving at it, set off to its upper right, and jets fly out to it and back (see [Motion](./motion.md)). Every strike on one target shares the mark, whoever flies it, and the mark carries the count of strike orders when there are several. Targets close together on screen share one mark: within 14 px, and within 48 px at the East Asia view. The red dotted arcs from the bases show only when the player selects the target, a formation standing on it, or an air wing flying the raid. Bases that lie in about the same direction from the target (within 15 degrees) share one arc, drawn from their middle and thicker the more planes.

## Sub-features

- `strike-ring` offers `Strike <region> (war with <nation>)` against a nation at peace.
- `strike-daily` keeps the strike live (`striking`) and records damage in the day's report.
- `strike-end` ends the strike as `impossible` on the next daily step when the target is out of range (1,200 km; not checked when ordering), no enemy is seen there any more (a fleet that sailed away is struck once, hitting empty sea), or no planes are left. A strike at sea or on friendly ground is refused when the nation has not looked there in 3 days. Making peace cancels it when the target is held by one of the two sides; a strike on a fleet at sea carries on.
- `strike-ai` makes idle wings of 2,000 weighted strength or more, the player's own included, strike invaders or blockaders near their ground, but not into more enemy planes than they have.
- `air-rebase` moves a wing dragged onto your own ground there at 1,500 km a day, so a far base takes several days.

## How to get to it (user POV)

- Drag one of your air wing triangles onto a target.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Strike.** Zoom to Quanzhou at k 45, drag China's air wing nearest Taipei onto Taipei, and confirm the ring. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/strike.cjs`. The toast reads `Air wings striking Taipei every day: war with Taiwan.`.
- **Damage.** After 10 days, `sim.report().strikes` has an entry with `hit: true` and a positive damage. `hit` is false when the target had no forces and no capacity left above the floor; the attacker still loses planes to air defence then.
- **Proof.** The `striking` screenshot shows the jet mark on Taipei, and `log.txt` has the damage. `window.game.raids()` lists the marks drawn, and `window.game.lines().raids` counts the arcs; `recipes/war-view.cjs` selects a raided target by clicking its ground and logs both.

## Gotchas

- A strike's damage goes to forces first, so a garrisoned city loses troops before its industry.
- Already at war, or onto an enemy fleet at sea, the strike starts with no ring. Onto an ally's ground the ring offers Move and Give instead.
- A new strike from the same base replaces the old one (`replaced by a new target`). A refusal toasts `Cannot strike <region>: <reason>.`
