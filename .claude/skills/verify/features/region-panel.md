# Region panel and why-chains

Clicking a region's open ground opens a panel (a click on a formation chip or a place icon opens that thing's panel instead, with the district's rows folded under it) with what the player's nation knows about it. The heading is the region and the line below is `<province> · <holder>`, or `Sea zone`. For its own regions, and for every region in `Watch the world`, it covers people (civilians only; people in uniform are the forces rows), a `Children, working age, elderly` row splitting them into ages 0-14, 15-64 and 65+, what the people believe in plain words (`N% back the government`, `N% back the war` or at peace `N% would back a war to defend <nation>`, and `N% see themselves as ...` under an occupier and in Taiwan; see [Beliefs](./beliefs.md)), its goods, output as a share of capacity, and output per year. Goods show as days left at today's use, with the price where it is more than 5% above 2024's: `Food`, `Fuel` and `Gas` always, and `Crude oil`, `Coal` and `Chips` only where they run below 90% of the days the nation normally keeps or grow dear. A good is amber below 60% of its normal days or past half again its price, and red below a quarter of its normal days or 3 days (see [Goods](./goods.md)). Your own regions add the treasury or national debt, `Next election` where the nation holds them, reservists not called up, the nation's `Missiles`, `Interceptors` and `Shells` (with `ran short` when yesterday's firing outran them, or `the rest kept in reserve` when the reserve held missiles or interceptors back), and the `Tax rate N%`, `Military budget ×N.N` and, for a nation that holds munitions, `Keep in reserve N%` sliders. Forces show one row per nation: exact for your own, with an `Equipment  N armour, N artillery, N air defence` row under your own listing the kinds you hold, a `Supplied N% of food and fuel` row under your own when they got less than 95% of their needs that day (cut off from friendly ground, or the ground behind them ran dry), `about N` for foreign forces as your nation last saw them (two significant figures up close, one from strikes or open sources), an `Equipment  about N armour, …` row of the kit seen, and a faint `Last look` row saying how old and how (see [What the player's nation knows](./fog.md)). Where nothing shows, it reads `Your nation has no picture of here.` or `Nothing here.`. Clicking a row opens the why-chain, a few plain sentences that trace why the number moved, and clicking it again closes it. The `Output` row's chain explains today's output: the limit that bound it, then, whenever the grid is short, the most damaged power plant on it or the fuel its plants ran short of. People fleeing fighting or hunger show up in the people row's why-chain, and a garrison bled by resistance in the forces row's. The panel refreshes every tick of the clock.

## Sub-features

- `panel-own` shows the full detail of an own region and the nation's tax and military budget sliders. A slider's label follows its thumb while it moves; letting go sets the rate and toasts `Tax rate 23% from now on.` or `Military budget ×2.0 from now on.` (recipe `settings.cjs`). When the tax is the largest pull on a region's backing for the government, that row's why-chain names the rate: `China taxes 23% of output, above the 15% its people are used to; …`.
- `panel-treasury` shows `Treasury $N` for the player's own regions, or `National debt $N, P% of a year's output` once the treasury is below zero (amber while in debt, red past the 25% lenders take). Its why-chain names interest on debt, war spending or lost revenue. Below it, `Reservists not called up N` shows the reservists the nation can still arm, which a war budget calls up first: a quarter of the IISS paper reserve (a guess) for the five nations modelled whole. Taxes above the snapshot rate and debt past 25% lower backing for the government; `npx vitest run tests/war.test.ts -t treasury` proves both.
- `panel-foreign` shows only people and the forces last seen in a foreign region (only the arms estimated at one or more), then the diplomacy line (`X is your ally.`, `You are at peace with X.`, or at war a peace button; see [Peace](./peace.md)), and at peace or allied a trade button (see [Trade](./trade.md)).
- `panel-place` opens for a pressed place mark (a real site from `data-build/out/sites.json`): its name, kind and holder, one line from its source's size measure (people, MW and fuel, harbour size, barrels a day, runway, fleet role) with the source and licence, then facts for its kind. A port or naval base lights the engine lanes that serve it and counts them under `sea lanes in`; an air base draws its reach ring at the engine's `airRangeKm` and lists that as `reach`. Ports, power plants, refineries, LNG terminals, air bases and naval bases add a `Condition` row with its own why-chain and a line on what they supply (see [Infrastructure](./strike-site.md)). The district's rows follow under `District · <region>`.
- `panel-why` opens and closes a why-chain under the clicked row.
- `panel-close` closes the panel with × or Escape. Escape also hides the ring and the help card.
- `panel-people` traces flight from fighting and hunger in the people row's why-chain.
- `panel-unrest` shows, in a district the player's nation occupies, `Unrest  250k resisters; your garrison of 1,802 is short of the 5,007 it needs` (or `holds them down`), amber when the garrison is short and red when it has under half of what it needs. Recipe `unrest.cjs` (play=CHN); see [Screens and unrest](./occupation.md).

## How to get to it (user POV)

- Click a region on the map without dragging.
- Press Escape or click × to close.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. The page is at `?play=CHN`.

- **Open own region.** Zoom to Shanghai and click it. Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/region-panel.cjs`. The panel shows `Shanghai`, `N% back the government` and `Food  N days`.
- **Why-chain.** Click the `Food` row. A `.why` box appears under the row with at least one sentence.
- **Foreign region.** Zoom to Taipei at scale 120 and click its ground (at scale 60, where the recipe opened Shanghai, Taipei is a few pixels across and a press lands on Taiwan's garrison mark instead). The panel shows `Taipei · Taiwan` (Taipei's province is also Taipei) and `People`, but no `back the government` row, and `You are at peace with Taiwan.`.
- **Open sources.** The same Taipei panel reads `Taiwan forces  about N troops` with N to one significant figure, since China knows inland Taiwan only from open sources. The recipe then plays Taiwan and selects Chengdu: the panel shows `China forces  about N troops` and `Last look  open sources, …`, since no Taiwanese or allied force reaches it.
- **Proof.** The run's screenshots `zoomed`, `why-open` and `foreign`, and the panel text in `log.txt`.

## Gotchas

- On day 0 every why-chain reads "has not changed since the start". Advance a few days first to see a real chain.
- A press that moves more than 5 px counts as a drag. It pans the map, or gives an order when it starts on your own forces.
- `Your nation cannot see here.` shows only when a region has no rows at all; foreign land always shows `People`.
- Escape closes the panel, deselects the region and hides the ring.
