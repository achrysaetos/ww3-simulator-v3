# World Simulation

The real world on 1 January 2025, built from sourced data and left to run on its own. You are the will of one nation. East Asia is modelled in depth (China, Taiwan, Japan, both Koreas and the US forces there). The rest of the world is thin.

![A short session as China, with an aim on Kinmen, a landing, the lens on the fight ashore, a why-chain, then the whole of East Asia](docs/media/demo.gif)

[Watch the demo video](docs/media/demo.mp4). It runs 77 seconds at real speed with no cuts. The preview above plays it three times faster.

There is no built-in goal. You bring an ambition and the world supplies the pressure. Other nations run on their own habits and decide from what they have seen, not from the truth. Nothing you order is refused for political reasons. Limits arrive as consequences instead, such as lost ships, hungry cities or a public that stops backing the war.

## Play

The latest build is published at <https://claude.ai/artifact/N7KQ2oQ8QnxZibjb4SYhZL>. To run it locally you need Node 22 or newer:

```bash
npm install
npm run dev
```

Then open <http://localhost:5173/?play=CHN>. The `play=` code picks your nation (`CHN`, `TWN`, `JPN`, `KOR` or `PRK`), and the picker under the date switches it later. Any other code, such as `play=-1`, watches the world with no fog.

## How to play

![The Taiwan Strait in the first days of 2025, playing China](docs/media/strait.jpg)

The map opens on the Taiwan Strait with a help card that names every verb. Your forces are framed tokens with their kit drawn inside. Foreign forces are dashed and faded, because they are drawn as your nation last saw them. The margin on the right holds the clock, your aim, your hand and the chronicle. Nothing else sits over the map.

**Aim.** Drag the flag in the margin onto a district. On another nation's ground the aim is to take it. On your own it is to protect or evacuate it. The margin then lists what stands in the way as your nation sees it, and keeps counting as days pass.

![The aim on Taipei, listing defenders, warships, air defence, who holds the air and the days to the crossing window, as China has seen them](docs/media/aim.jpg)

**Drag a force onto the map** and the obvious thing happens. Troops take ground, or rest when worn. Wings strike, cover a sea or look over a rival's land. Fleets blockade or attack ships. Missile brigades fire on a site. A tag by the pointer says what letting go will do. While dragging, keys 1 to 9 send that many tenths and 0 sends all.

**Momentous acts ask first** in a ring. That covers war, a quarantine of a nation's energy that is not war, and a nuclear threat, made by dragging your warheads onto a rival.

![A landing on Kinmen, with the pencil road from the brigade to the beach, stamped with the day the first troops come ashore](docs/media/landing.jpg)

Your orders are drawn in pencil. A road runs to the target with the beach ticked and the arrival date stamped. When the order ends, a stamp says how it ended, and a click on it opens its chronicle line.

![A week into the fight for Jinhu, with the lens at the bottom left, the battle card in the margin, and the dead mourned in Quanzhou and Jinhu](docs/media/lens.jpg)

**Battles fight themselves.** You choose where, when and with what. The margin's card gives both sides' strength, the odds in words and two calls, commit the reserve or pull back. A round lens at the bottom left shows the fight close in. Click it to fly there.

![The air war over the strait. China's wings cover the sea, their zones wash in China's ink, and raids cross to Taiwan's air bases](docs/media/air.jpg)

The air war shows on the map. A wing dragged onto a sea flies cover there, and its token says so. Whoever holds the air over a zone washes it in their ink, and the chronicle tells you when that changes. Raids and missile salvos leave craters that stay.

![Taiwan under China's quarantine, with the cordon round its waters, with US fleets escorting tankers through it](docs/media/quarantine.jpg)

Nations climb a ladder short of war too. Here China, deterred from a landing, quarantines Taiwan's energy instead. The cordon says how many tankers it turns back, and US ships sail in to escort them.

![North Korea's nuclear threat, stamped on Pyongyang, after a South Korean push north](docs/media/korea.jpg)

Push into North Korea and it may threaten you with its warheads. The threat is a headline and a stamp on Pyongyang. It strikes nothing, but it holds down how much your people and your allies back the war.

**Your hand spends.** The treasury dropped on another nation is a gift. Dropped on your own district it builds, and keys 1 to 7 pick what. Reservists dropped on one of your towns raise a battalion over 30 days.

![Reservists dragged onto Putian, with a battalion already forming at Quanzhou](docs/media/hand.jpg)

**Click** anything to see what it is. Click a chronicle line or a mark on the map to see why it happened. Click another nation's land to trade with it or make peace. **Scroll** to zoom from the whole region down to a city. **Space** runs and pauses the clock, which slows by itself for big moments.

![Xiamen close in, with built-up land, real sites, and the hover line for Houshi power station](docs/media/city.jpg)

Close in, cities show their built-up land and real sites. Hover a site for one line on what it is and how it stands. Struck plants smoke, and cities whose power fails go dark.

Every number in a card is a real quantity, such as people, days of food and fuel, dollars of output, or troops and kit. Where your nation knows a number exactly, it opens a why-chain that traces a change back to the order, shortage or drift that caused it.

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

The scripts in `data-build/` build the starting world from public sources, and the result is committed in `data-build/out/`. It holds 1,031 land districts, 689 sea zones, 22 nations and outside powers, 5,998 links, 4,860 real sites and 434 named formations (counted from `data-build/out`). The sites are cities, ports, power plants, refineries, airports and naval bases.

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

`node tools/media.cjs` remakes every image and the video in `docs/media/` from the real game. Name shots to remake only those, such as `node tools/media.cjs aim demo`. Start a build first with `.claude/skills/verify/scripts/serve.sh`, and set `PORT` if it is not 4173. It needs Playwright and ffmpeg.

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
