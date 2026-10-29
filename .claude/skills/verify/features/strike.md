# Air strikes

Air wings are triangles. Dragging one onto an enemy infrastructure icon strikes that site instead (see [Infrastructure](./strike-site.md)). Dragging one onto a hostile region, or onto an enemy force at sea, makes the wing strike that target every day from its base until it gets a new target or runs out of planes. Against a nation at peace, the ring asks first. Damage falls on enemy forces there: ashore they lose 0.4 people for each sortie that gets through (`sortieCasualties`, sourced from the 1991 air war), at sea 9.8 with their ships (`sortieAtSea`, guess), so every Chinese wing in reach takes about 250 a day off Kinmen's garrison. Where none stand, it falls on output capacity, down to a dispersed floor of 30% of normal capacity, and on its crude, fuel, gas and coal stocks, with no floor. Every strike fires missiles from the magazines of the wings at its base and of its side's missile brigades within reach of the target; out of them it strikes with 40% of the damage (`missileShare`, guess). Over the target the sides fight for the sky (`airLaws`): the enemy's aircraft there and half of those next door, minus any away on raids of their own, fight the raid, and both sides lose planes; surface-to-air kit there and next door fires interceptors as far as its own formations still hold them, and a dry battery stops defending. The damage that gets through scales with the raiders' share of the sky. The drag tag and the wing's token count aircraft (`all 156 aircraft`). A target under live strikes shows a small red jet diving at it, set off to its upper right, and jets fly out to it and back (see [Motion](./motion.md)). Every strike on one target shares the mark, whoever flies it, and the mark carries the count of strike orders when there are several. Targets close together on screen share one mark: within 14 px, and within 48 px at the East Asia view. The player's own raids always draw a thin arc from the base in its ink, with one to three bursts on the arc's last third by the day's losses, and the mark counts the aircraft lost there (`-4`). The red dotted arcs show when the player selects the target, a formation standing on it, or an air wing flying the raid. Bases that lie in about the same direction from the target (within 15 degrees) share one arc, drawn from their middle and thicker the more planes.

## Sub-features

- `strike-ring` offers `Strike <region> (war with <nation>)` against a nation at peace.
- `strike-daily` keeps the mission live (`flying`) and records damage in the day's report.
- `strike-end` ends the strike as `impossible` on the next daily step when the target is out of range (1,200 km), or no planes are left. Where no enemy is seen there any more (a fleet that sailed away is struck once, hitting empty sea), the mission goes on as a cover of that sky. A strike at sea or on friendly ground is refused when the nation has not looked there in 3 days. Making peace cancels it when the target is held by one of the two sides; a strike on a fleet at sea carries on.
- `strike-ai` makes idle wings of 2,000 weighted strength or more, the player's own included, strike invaders or blockaders near their ground, but not into more enemy planes than they have.
- `air-fight` (`recipes/air-raid.cjs`) drags wings onto Taipei and Taichung, runs three days, and asserts the arcs, the marks' losses, that no raid loses all its planes, and the chronicle line `Your raid on Taichung lost 5 of 55 aircraft: 3 to fighters, 2 to air defence.` (a day losing 3% or more).
- `air-cover` (`recipes/air-cover.cjs`): a wing dragged onto your own side's ground or a sea zone with no enemy seen covers that sky every day (tag `Cover <place> · all 26 aircraft`). It draws a racetrack orbit with one jet circling it in its nation's ink and no strike mark; it fights over the place and half of each neighbour's sky. Clicking an orbit or a raid mark opens the place's card: a `Sky, as seen` row and one line per mission of yours there with `Stand down`.
- `carrier` (`recipes/carrier.cjs`, run with `play=USA`): a carrier group shows two tokens side by side, its fleet (`Carrier Strike Group 1 (Carl Vinson, CVW-2)`, in people) and its air wing (`CVW-2 from the Carl Vinson`, in aircraft). The wing token drags like any wing: onto a sea it covers (`Cover Philippine Sea off Hualien City · all 76 aircraft`), onto hostile ground it strikes, onto one of your air bases it covers that base's region (a carrier's wing never rebases). The fleet stays where it is; if it sails, the mission ends.
- `air-rebase` moves a wing dragged onto one of your side's air base icons there at 1,500 km a day, so a far base takes several days (tag `Rebase to <base>`).
- `salvo` (`recipes/salvo.cjs`): a token made only of rocket forces (missile brigades, coastal batteries) dragged onto hostile ground, a hostile site or enemies seen at sea fires its own missiles there every day: tag `Fire on <target> · 19 missiles a day`, ring `Fire on <target> (war with <nation>)`, said `Rocket forces firing on <target> every day`. No aircraft fly or are lost; its arc carries short ink strokes flying out only; its token reads `firing on <target>`; the mission's line in the place's card reads `Firing on <target> from <place> · N missiles a day`. The brigade's card counts its missiles falling.
- `on-the-ground` (`recipes/salvo.cjs`): a strike on an air base writes the planes it caught there, and the chronicle says `N aircraft destroyed on the ground at <place>.`
- `sorties` (`recipes/salvo.cjs`): your wing's card shows `sorties, <place>'s runways cratered` with the share its worst base launches, once under 99%.
- `air-line` (`recipes/air-line.cjs`): at war, each sea zone whose sky a side holds 2 to 1 as seen carries a soft wash in that side's ink; the chronicle's headline says `You now hold the air over the <zone>.` once a new holder has held it two days running.

## How to get to it (user POV)

- Drag one of your air wing triangles onto a target.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Strike.** Zoom to Quanzhou at k 45, drag China's air wing nearest Taipei onto Taipei, and confirm the ring. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/strike.cjs`. The tag reads `Air wings striking Taipei every day: war with Taiwan.`.
- **Damage.** After 10 days, `sim.report().strikes` has an entry with `hit: true` and a positive damage. `hit` is false when the target had no forces and no capacity left above the floor; the raid still fights for the sky then.
- **Proof.** The `striking` screenshot shows the jet mark on Taipei, and `log.txt` has the damage. `window.game.raids()` lists the marks drawn, and `window.game.lines().raids` counts the arcs; `recipes/war-view.cjs` selects a raided target by clicking its ground and logs both.

## Gotchas

- A strike's damage goes to forces first, so a garrisoned city loses troops before its industry.
- Already at war, or onto an enemy fleet at sea, the strike starts with no ring. Onto an ally's ground the ring offers Move and Give instead.
- A new strike from the same base replaces the old one (`replaced by a new target`). A refusal reads on the tag `Cannot strike <region>: <reason>.`
