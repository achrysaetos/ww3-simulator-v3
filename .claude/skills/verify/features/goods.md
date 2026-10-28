# Goods

Each region holds stocks of food, crude oil, fuel, gas, coal and chips (`KIND.food` to `KIND.chips`), and each formation holds its own rounds (missiles and interceptors) in its magazine. Farms, wells, mines, fabs and refineries make goods; people, industry, homes and power plants use them. Inside a supply network goods flow toward the regions with the fewest days left. Each nation buys what it lacks from the world market (the outside world's seat) over its open import lanes, at the world price, and gas lands only as far as the LNG terminals at the end of a lane stand.

A good's price in a network rises as its days of stock fall below what the nation normally keeps, and with the world price as far as the nation imports it. Dear food, fuel and gas lower backing for the government, up to a doubling of living costs (see [Beliefs](./beliefs.md)). Industry short of fuel, gas, coal or chips loses output by its dependence on each, and power plants short of their fuel take their share of the grid with them.

## Sub-features

- `goods-rows` shows goods in the region panel as days left at today's use, with `price +N%` once the price is more than 5% above 2024's. `Food`, `Fuel` and `Gas` always show; `Crude oil`, `Coal` and `Chips` only when short or dear. Rows turn amber and red as days run low (see [Region panel](./region-panel.md)).
- `goods-why` opens a good's why-chain: days left against the days the nation normally keeps and its price, then why it is short, such as `Taiwan is landing 1% of the gas it normally imports.` and the lane or terminal that cut it.
- `goods-munitions` lists `Missiles N` and `Interceptors N` in the nation section of your own regions' panels: the rounds in all your formations' magazines, amber below half and red below a fifth of the starting stock. Strikes, fleets and air defence fire from the magazines of the formations that fire. An AI nation's strike campaigns keep 30% of its starting missiles back until an enemy stands on its home land or its own take is under way; the player keeps nothing back.
- `goods-terminal` draws LNG terminals as teal drops. Pressing one says what it receives a year and what share of the nation's LNG it lands, how its district's terminals stand now and how many days of gas the district has left.
- `goods-blockade` runs a nation's gas dry in about two weeks of blockade, its oil in months. Not only in the browser: `npx tsx tools/sanity.ts` checks both timings in its `blockade` and `munitions` games.

## How to get to it (user POV)

- Play a nation, click one of its regions, and read the goods rows; click one for its why-chain.
- Zoom in on a coast until LNG terminals show, and press one.

## Driving it with drive.cjs

Preconditions:

- `doctor.sh` passes. Run with the query `play=TWN`.

- **Goods at peace.** Run `node .claude/skills/verify/scripts/drive.cjs .claude/skills/verify/recipes/goods.cjs play=TWN`. It zooms to Taipei and clicks its ground. The panel shows `Food`, `Fuel` and `Gas` as `N days`, and the nation section lists `Missiles N` and `Interceptors N`. Clicking `Gas` opens a chain that starts `Gas in Taipei lasts N days at today's use`.
- **LNG terminal.** It zooms to the district of Taiwan's first LNG terminal and presses its mark. The panel reads `LNG terminal · Taiwan` and `Lands N% of Taiwan's LNG.`
- **Blockade.** As setup, not as the user path, it orders China's blockade through `sim.order` and fast-forwards 30 days with `advance`. Clicking Taipei again shows `Gas  under a day, price +N%`, and the gas why-chain names the cut imports and the denied lane.
- **Proof.** The screenshots `goods-day0`, `terminal` and `gas-why-blockade`, and the panel text in `log.txt`.

## Gotchas

- On day 0 nothing has traded yet, so the why-chain gives days left and price only.
- Taiwan's habits fight the blockade with what it has, so its air defence batteries run low within the month.
