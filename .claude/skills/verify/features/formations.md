# Formations

Every force on the map belongs to a named formation: the 434 sourced units (Chinese brigades and group armies, Taiwan's corps and brigades, Japan's armies, US units by base), plus a garrison per district for what the sources do not name. The engine's force cells stay the truth; `State.forms` divides each group among its formations (`src/engine/formations.ts`).

- **Tokens.** A formation draws as a framed paper token with its nation's bar on the left and a kit silhouette inside: a tank, a gun or a launcher for an army by the kit it holds most of, a ship or a carrier for a fleet, a jet for an air wing, a landing craft for troops afloat. Its size mark sits above it (XXXX a theatre, XXX a group army or corps, XX a division, X a brigade). Forces known only by sightings are dotted ghosts in their nation's ink, fading with the sighting's age.
- **Names.** A token's name sits to its right, else its left, else below; from scale 140, or while hovered, an italic line under it gives its strength (`4.5k troops`) or, for a sighting, `about 3.0k, seen 2 days ago`. Which tokens are named, and the budget of 20 per view, is in [The calm screen](./calm.md): the player's own, foreign sightings only on hover, selection, battle or close in.
- **Zoom.** From scale 240 every formation has its own token. Below that, formations of one parent (a group army) within 170 px share a token named for the parent, and the rest merge within 90 px as `<biggest> and N more`. Commands take over below scale 100 and 45 (see [Commands and zoom](./commands.md)).
- **Card.** Pressing a token opens the margin card: size mark, the name in serif, parent and place, strength, supply, the kit rows with silhouettes, and for a merged token the formations it is made of, each a row that opens its own card.
- **Moves.** Dragging a token sends exactly its formations; a share (keys 1 to 9) splits a detachment from the smallest idle formation. The formation arrives under its own name. A detachment left idle rejoins its unit the next day.

## Sub-features

- `formations-tokens`: at the strait close in (scale 300 over Xiamen) Chinese brigades draw as single named tokens.
- `formations-card`: pressing one shows its name, size mark and kit rows.
- `formations-move`: dragging it to a neighbouring own district sends one order carrying that one formation; after 6 days it is in the new district under its name.

## How to get to it (user POV)

Zoom in on the Fujian coast past the strait view. Press a token to read it, drag it to move it.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/formations.cjs`. It zooms to scale 300 over Xiamen, asserts single Chinese brigade tokens exist, presses the strongest, checks the card, drags it to a neighbouring Chinese district, checks the order carries one formation, advances 6 days through `window.game.advance` and asserts the brigade is in the new district by name (`window.game.formationName(i)`).

## Gotchas

- `badges()` reports `name` and `forms` (a count) for each token; enemy ghosts have `name: ''` and the label reads `<nation> ground forces`.
- A token's hit area is a circle of half its width plus 4 px.
