# The calm screen

The map draws only what departs from normal, and names only what the player is looking at (`src/ui/paint.ts`).

- **Names.** `namedGroups` ranks the formations to name: the hovered token, the selected one, those at the aim's district, those in a battle the player's side fights, the player's own within 300 km of the aim (nearest first), then, while the player has no aim, the player's own by size. Foreign sightings carry no name at the strait view unless one of those ranks names them; hovering a token shows its name and estimate. From scale 250 every formation is named, the player's own first. `drawLabels` draws them in that order, skipping a name that would cover another, and stops at `LABEL_BUDGET` (20, a guess) per view. A command's fleet and air wing leave the name to its army.
- **Lanes.** No lane track or cargo web is drawn. Merchant ships sail the lanes. A selected port or naval base draws its own lanes in blue; a lane closed by damage draws a red stub into its port.
- **Land.** Land carries its holder's tint and nothing else. The player's land is not shaded by its condition; shortage shows as a mark where it is true (see [scars.md](./scars.md)).
- **Cards.** Place and formation cards carry facts only, with no help paragraph at the foot.

## Sub-features

- `calm-labels`: at most 20 formation names at the strait view, at the start and in a war, none of them foreign.
- `calm-hover`: hovering a foreign token names it with its estimate.
- `calm-lanes`: `lines().routes` is 0 with no port selected and above 0 with one selected.
- `calm-tint`: in a blockade that leaves Taiwan's districts short of energy, playing Taiwan, its land's pixels match its holder's tint.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/calm.cjs`. It plays China at the strait view, reads `labels()` and `lines()`, hovers a Taiwanese token, clicks a port, then starts the `war-view` war (take Taipei and Kaohsiung, `advance(40)`) and reads them again. It then reloads as Taiwan, orders every Chinese fleet to blockade Kaohsiung through `sim.order` (setup, not a player path), advances 60 days, and samples a 7 by 7 pixel patch at `groundPoint` of each district of the main island short of energy. Each patch's median must match `holderTint(name)` scaled by its brightness within 6 per channel. Under the grey relief an unshaded district is off by 3 at most (measured); the old shade put it 14 off (measured, by restoring it).

## Gotchas

- `labels().names` lists the names drawn, so a name pushed off the canvas's top edge still counts.
- Small islands (Kinmen, Matsu, Penghu) are left out of the tint sample: their ground point lands on a token or the sea.
