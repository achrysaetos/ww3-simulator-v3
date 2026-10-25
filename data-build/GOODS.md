# goods.json

`out/goods.json` holds goods with prices, energy brought in by sea, and munitions for the East Asia round.
`scripts/goods.py` builds it. Run it from `data-build/scripts`:

```
python3 goods.py
```

The script downloads its inputs into `cache/goods` and keeps them on later runs. It reads `out/sites.json` and
`out/world.json`, so rerun it after `build.py`. Two runs on the same cache give the same output, byte for byte.

## Labels

Every number is a fact `{value, unit, label, source}`. A range also has `low` and `high`, and its `value` is the
geometric mean of the two.

| Label | Meaning |
|---|---|
| `measured` | Computed by the script from a fetched source. |
| `sourced` | Copied from a fetched source. |
| `sourced (recalled)` | A well-known published figure written from memory, not fetched. |
| `guess` | A judgement. The source text says what it rests on. |

A derived number takes the weakest label among the inputs that move it by more than 5%. The engine's `Label`
type has only three values. Read `sourced (recalled)` as `sourced` there, or add the fourth value.

## Goods

The list has seven goods. Each one decides something in an East Asian war.

| Key | Unit | Price (2024) | Why it is here |
|---|---|---|---|
| `grain` | t | World Bank wheat, maize and rice, weighted by world output | Japan, Korea and Taiwan import 70 to 85% of their grain. |
| `crudeOil` | bbl | World Bank crude average | Every barrel for Japan, Korea and Taiwan comes by sea. |
| `refinedFuel` | bbl | Comtrade HS 2710 import unit value | This is what armies and trucks burn. Korea and Taiwan are large exporters. |
| `gas` | t of LNG equivalent | World Bank LNG Japan | Taiwan holds about 11 days, and gas makes about 40% of its power. |
| `coal` | t of 6,000 kcal coal | World Bank Australian coal | This is the base of Chinese, Japanese and Korean power. |
| `steel` | t | Comtrade HS 7208 import unit value | Ships, shells and rebuilding all need it. |
| `chips` | US$ at 2024 prices (price 1) | none | Taiwan holds most of the world's advanced logic (`advancedShare`; the engine does not read it). |

Munitions are kept apart from the goods because they are counted in rounds by type.

`nations.<ISO>.<good>` gives `production`, `consumption`, `imports`, `exports` and `stock` per year, in the good's
unit. It covers CHN, TWN, JPN, KOR, PRK, USA, RUS, EUU and IND. `balanceGap` is production plus imports minus
exports minus consumption. It shows where the sources disagree, so do not treat it as a real flow.

The sources are as follows:

- Energy production and consumption come from Our World in Data (2024 TWh, after the Energy Institute review), converted at standard factors.
- Trade comes from UN Comtrade 2024 (keyless preview API).
- Russia and North Korea do not report to Comtrade. Their trade is mirrored from the reporters' records, so it is a lower bound.
- Grain comes from USDA PSD, market year 2024/25.
- Steel production is worldsteel 2024, as tabled on Wikipedia.
- Chip production is each nation's share of world wafer capacity (SIA/BCG, recalled) times world sales (SIA 2024, recalled).
- Stocks are days of consumption. The days are recalled or guessed for each nation. The script splits oil stocks 70% crude and 30% products.

## Energy by sea

`seaEnergy.<JPN|KOR|TWN|CHN>` gives the following fields:

- `oilBySea` and `gasBySea` are the sea-borne share of imports. The value is 1.0 for the three importers, which have no import pipelines. For China it is measured: crude net of the Russian and Kazakh pipelines, and gas as the LNG share by weight.
- `oilStockDays` is the oil stock in days of consumption, as reported. `oilStockDaysOfNetImports` gives the same stock in days of net imports.
- `gasStockDays` is the gas stock in days of consumption.
- `lngImports` is the yearly LNG import in tonnes.

## Places

`places[]` lists where each flow enters or is made. Each entry has a `role`:

| Role | What it lists | How `share` is set |
|---|---|---|
| `refinery` | Crude intake | Share of national refinery capacity (bpd) in sites.json. |
| `lngTerminal` | LNG receipts | Storage share for Japan. A guess for Korea, Taiwan and China. |
| `oilReserve` | Government stockpiling bases in Japan, Korea and China | Equal shares (guess). |
| `fab` | Chip fab clusters | A guess. |

Each place carries `region`, the world.json region of the nearest sites.json site within 60 km. The `site` field
gives the nearest matching site as `{index, kind, name, km}`, where `index` is the position in the `sites` array of
sites.json. The index is only good for the sites.json the script read, so match by name and coordinates if
sites.json changes.

## Munitions

`munitions.nations.<ISO>.<type>` gives `stock` and yearly `production`, each as a range. The types are
`ballisticMissile`, `cruiseMissile`, `antiShipMissile`, `samInterceptor` and `artilleryShell`.
`munitions.types` gives a unit cost range for each type. US stocks are worldwide, so multiply them by
`usInRegionShare` (0.2 to 0.4, guess) to get what Indo-Pacific Command holds. Open sources are weak, and most
entries are guesses. The best-founded entries are as follows:

- China's ballistic missiles, from the DoD China Military Power Report (recalled).
- US PAC-3 and 155 mm production rates, from Lockheed Martin and the US Army (recalled).
- Japan's 400 Tomahawks (recalled).

## Known gaps

- Korea has no port sites in sites.json, because the WPI import kept none. So no Korean LNG terminal, refinery or oil base matches a port. Each one still has a region.
- Refined fuel consumption comes from Our World in Data and includes LPG and NGLs. Production equals crude runs. Japan and Korea therefore show gaps of about 15%.
- Russia's refined exports are a lower bound. Most of its buyers are not among the reporters.
- Soybeans are not counted. China imports about 100 Mt a year, which is a large blockade lever for its feed and food.
- Only refineries, terminals, reserves and fabs have region-level figures. No source used here gives grain, steel or coal by region.
