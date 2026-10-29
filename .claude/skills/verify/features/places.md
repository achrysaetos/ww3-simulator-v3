# Places, rail and shipping

The map draws real sites from `data-build/out/sites.json`: cities (GeoNames), ports (World Port Index), power plants (Global Power Plant Database), refineries, airports and air bases (OurAirports and Wikidata), and naval bases, plus LNG terminals from `data-build/out/goods.json`. Cities are white dots ringed in ink, with a filled centre from 5 million people. Every other site is a coloured chip with a glyph: anchor for a port, bolt for a power plant, brown drop for a refinery, teal drop for an LNG terminal, plane for an air base (dark) or a civil airport (light), and star for a naval base. Of the ports, power plants, refineries, LNG terminals, air bases and naval bases, only the biggest of each kind in each province (about 380) are drawn: they are things in the engine that strikes wreck and repairs restore, and the smaller ones are folded into their district's capacity and not drawn; a damaged one turns pale grey over the share lost under a thin red rim (see [Infrastructure](./strike-site.md)).

Each site shows from a map scale set by its kind and size: cities by population, plants by MW, refineries by barrels a day, LNG terminals by tonnes landed a year, ports by harbour size, air bases by class, naval bases by role. Zoomed out, only the great cities show. At the strait overview about 40 places show; zoomed in on Taiwan's west coast about 60, with names for the infrastructure. A mark that would cover a mark that showed earlier is left out until you zoom in further.

Rail comes from the same file, as a hairline from scale 60 and as a grey track with white dashes from 220. Shipping follows the engine's own lanes (`geo.lanes`): each lane runs along its sea zones, from the harbour it leaves to the harbour it reaches. No track is drawn for it: the merchant ships are the traffic, and only a selected port draws its lanes, lit in blue. Ships sail them, and they stand still while the game is paused. An import lane carries more ships the more its nation trades and the fewer import lanes it has, and every lane carries only the share blockades leave open, so a blockade empties exactly the lanes it denies.

## Sub-features

- `places-zoom` shows more places as you zoom in, and only cities at the whole-region view.
- `places-panel` opens a place's panel when you press its mark (see `panel-place` in [Region panel](./region-panel.md)).
- `places-anchor` draws air wings at an air base in their district, and fleets at a naval base or port, when there is one within reach.
- `shipping-blockade` thins the ships on the blockaded nation's lanes, and lines up waiting ships before the blockading fleet (see [Blockade](./blockade.md) and [Flows](./flows.md)).

## How to get to it (user POV)

Open the map and zoom with the wheel. Press a place's mark to open its panel.

## Driving it with drive.cjs

Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/places.cjs`. It counts places and ships at the strait overview, Taiwan's west coast (scale 330), all of East Asia (scale 28) and Kaohsiung (scale 300), presses the Kaohsiung port and reads its panel, then presses an air base in southern Taiwan (ports, plants and bases are drawn over the tokens, so pressing a base under its air wing picks the base) and checks its `reach` equals the engine's `airRangeKm`.

On 2026-10-25 it showed 40 places at the strait overview, 65 on Taiwan's west coast and 30 cities across East Asia; the strait view had 49 ships.

## Gotchas

- Air wings and fleets sit on their bases, and a press picks a formation before a place, so pressing a base with forces on it opens the formation's panel.
- Chinese cities in GeoNames often count the whole prefecture-level city, so some show earlier than their urban size suggests.
- A lane ending in a district with no port lands at the point of the district's outline nearest its last sea zone.
