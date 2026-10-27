# World Simulation

The real world on 1 January 2025, built from sourced data and left to run on its own. You are the will of one nation. East Asia is modelled in depth (China, Taiwan, Japan, both Koreas and the US forces there). The rest of the world is thin.

![A short session as China: a district panel, an aim on Taipei, a blockade and a strike on Taiwan, battles at sea, then the whole of East Asia](docs/media/demo.gif)

[Watch the demo video](docs/media/demo.mp4). It runs 83 seconds at real speed with no cuts. The preview above plays it three times faster.

There is no built-in goal. You bring an ambition and the world supplies the pressure. Other nations run on their own habits and decide from what they have seen, not from the truth. Nothing you order is refused for political reasons. Limits arrive as consequences instead, such as lost ships, hungry cities or a public that stops backing the war.

## Play

The latest build is published at <https://claude.ai/artifact/NhgKFFu1ACmK2pzy5YbwgX>. To run it locally you need Node 22 or newer:

```bash
npm install
npm run dev
```

Then open <http://localhost:5173/?play=CHN>. The `play=` code picks your nation (`CHN`, `TWN`, `JPN`, `KOR` or `PRK`), and the picker in the top bar switches it later. Any other code, such as `play=-1`, watches the world with no fog.

## How to play

![The Taiwan Strait on 1 January 2025, playing China](docs/media/strait.jpg)

The map opens on the Taiwan Strait. Your forces are framed tokens with their kit drawn inside. Foreign forces are dashed and faded, because they are drawn as your nation last saw them.

- **Drag your forces** onto the map. Tanks take ground, ships blockade coasts and jets strike. A tag by the pointer says what letting go will do. While dragging, keys 1 to 9 send that many tenths and 0 sends all. A drag that would start a war asks once before it happens.
- **Drag your flag** (top right) onto a district to aim at it. On another nation's ground the aim is to take it. On your own it is to protect it.
- **Click** a city, port, plant, base, district or formation to see what it is and what it can do.
- **Build** on your own land from the Build line of a district's panel.
- **Click another nation's land** to trade with it, stop trading or make peace on current lines.
- **Press Space** to run and pause the clock. The clock slows by itself when a battle starts.

![The panel for Quanzhou: people, beliefs, food, fuel, output, forces, what can be built and the nation's levers](docs/media/district.jpg)

Every number in a panel is a real quantity, such as people, days of food and fuel, dollars of output, or troops and kit. Where your nation knows a number exactly, it opens a why-chain that traces a change back to the order, shortage or drift that caused it.

![The aim strip for taking Taipei: defenders, warships, air defence and the crossing window, as China has seen them](docs/media/aim.jpg)

Your aim is the spine of play. The strip at the top lists what stands in the way as your nation knows it, and keeps counting as days pass.

![Twenty days into a war over Taiwan: battle cards at sea, fleets blockading and air wings striking Taichung](docs/media/war.jpg)

Battles fight themselves. You choose where, when and with what. Each battle gets a card with both sides' strength, the odds in words and two calls you can make. You can commit the reserve or pull back.

![A North Korean push on Suwon, playing South Korea: the card counts the tanks, guns and air defence in the fight](docs/media/battle.jpg)

![The whole of East Asia, with each nation's forces at home gathered by command](docs/media/east-asia.jpg)

Zoomed out, each nation's forces at home gather into one token per command. Zoom in to see formations, sites and districts.

## How the world works

The world is regions holding amounts of real things (people, food, fuel, money, troops and kit), joined by links and owned by nations that decide. Four processes change it. All four are reactions computed in one daily step.

| Process | Rule | Examples |
|---|---|---|
| Convert | Inputs become outputs as far as the scarcest input allows | Farming, industry, taxes, arms works |
| Flow | Goods move along links, driven by the gap in scarcity | Food by rail, fuel by sea, trade paid for in money |
| Contest | Losses are proportional to hostile strength | Battles, blockades, strikes |
| Change over time | Amounts grow, wear or drift toward a target | Births and deaths, beliefs, technology |

A few rules hold everywhere.

- **Beliefs are counts of people.** Each district counts who backs the government, who backs the war and who sees themselves as part of the nation. They start from real polls where those exist and move with what people live through, such as casualties, hunger, prices and bombed cities.
- **Nations see pictures, not the truth.** Each nation keeps its last look at every region, with how it looked and how old the look is. The map and the AI both read foreign forces from that picture.
- **The player and the AI give the same orders under the same laws.** AI nations start wars rarely. They need a motive, they must not be deterred, and their buildup first shows on the rival's intelligence.
- **Every number has a why-chain.** Each write records its largest cause, so any change can be traced.
- **The world is deterministic.** There is no random state. The same snapshot and the same orders give the same world bit for bit, and a save restores it exactly.

[`docs/core.md`](docs/core.md) explains the engine in full. [`docs/decisions.tsv`](docs/decisions.tsv) records why each choice was made.

## Where the numbers come from

The scripts in `data-build/` build the starting world from public sources, and the result is committed in `data-build/out/`. It holds 1,031 land districts, 689 sea zones, 22 nations and outside powers, 5,993 links, 4,860 real sites and 434 named formations (counted from `data-build/out`). The sites are cities, ports, power plants, refineries, airports and naval bases.

The sources include geoBoundaries (districts), WorldPop (population), the World Bank (economies and age structure), SIPRI (military spending), UN Comtrade and the USDA (trade and food), the WRI Global Power Plant Database, the World Port Index, OurAirports, GeoNames, Wikidata, Natural Earth, NOAA ETOPO1 (relief) and Our World in Data (energy).

Every number carries a label. **Measured** means a script computed it from a named input. **Sourced** means it is quoted from a named document. **Guess** means it is a guess, and says so.

To rebuild the snapshot you need Python 3 with the packages in `data-build/requirements.txt`:

```bash
pip install -r data-build/requirements.txt
python3 data-build/scripts/fetch.py     # downloads every input into data-build/cache
python3 data-build/scripts/build.py     # world.json, geometry.json, sites.json, popgrid.json
python3 data-build/scripts/goods.py     # goods.json
python3 data-build/scripts/relief.py    # relief.jpg
```

## Checks

```bash
npm run check
```

This runs the type check, the unit and behaviour tests, an untouched year held against real figures (with a CPU budget), personas who play off the beaten path, 20 fuzzed games of 120 days, and the sanity checks on outcomes a player would notice. It takes about two and a half minutes.

[`.claude/skills/verify/`](.claude/skills/verify/SKILL.md) drives the real map in headless Chromium, with one recipe per feature.

## Screenshots and video

`node tools/media.cjs` remakes every image and the video in `docs/media/` from the real game. Start a build first with `.claude/skills/verify/scripts/serve.sh`. It needs Playwright and ffmpeg.

## Repo map

| Path | What lives there |
|---|---|
| `src/engine/` | The simulation: state, rules, the daily step, laws, how nations decide, orders, knowledge, beliefs, goods, saves |
| `src/ui/` | The canvas map and the panel |
| `data-build/` | The scripts that fetch and build the starting world, and its output |
| `tools/` | Headless checks, the artifact bundler and the media script |
| `tests/` | Unit and behaviour tests |
| `docs/` | How the engine works, why each choice was made, and the README media |

Working on the code? Read [`AGENTS.md`](AGENTS.md) first. It carries the vision, the taste the game is held to and what to build next.
