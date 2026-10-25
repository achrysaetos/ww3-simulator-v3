"""Build out/goods.json: goods with prices, energy brought in by sea, and munitions, for the East Asia round.

Fetches its inputs into cache/goods (kept on rerun), then writes out/goods.json. Run from data-build/scripts:
    python3 goods.py
Every number is a fact {value, unit, label, source}; a range adds low and high. Labels are "measured" (computed
here from a fetched source), "sourced" (copied from a fetched source), "sourced (recalled)" (a well-known published
figure written from memory, not fetched) and "guess". See ../GOODS.md.
"""

import csv
import io
import json
import math
import re
import time
import zipfile

import pandas as pd

from fetch import CACHE, download, wikipedia

ROOT = CACHE.parent
G = CACHE / "goods"
OUT = ROOT / "out" / "goods.json"
YEAR = 2024
COMTRADE = {"CHN": 156, "JPN": 392, "KOR": 410, "TWN": 490, "USA": 842, "EUU": 97, "IND": 699}
MIRRORED = {"RUS": 643, "PRK": 408}  # do not report to Comtrade; read from what reporters record with them
KAZAKHSTAN = 398  # China's crude from Kazakhstan comes by pipeline
NATIONS = ["CHN", "TWN", "JPN", "KOR", "PRK", "USA", "RUS", "EUU", "IND"]
STEEL_HS = [f"72{n:02d}" for n in range(6, 30)]  # semi-finished and finished iron and steel; no ferroalloys or scrap
HS = ["2709", "2710", "271111", "271121", "2701", "8542"] + STEEL_HS
OWID_NAME = {"CHN": "China", "TWN": "Taiwan", "JPN": "Japan", "KOR": "South Korea", "PRK": "North Korea",
             "USA": "United States", "RUS": "Russia", "EUU": "European Union (27)", "IND": "India"}
PSD_NAME = {"CHN": "China", "TWN": "Taiwan", "JPN": "Japan", "KOR": "Korea, South", "PRK": "Korea, North",
            "USA": "United States", "RUS": "Russia", "EUU": "European Union", "IND": "India"}
STEEL_NAME = {"CHN": "China", "TWN": "Taiwan", "JPN": "Japan", "KOR": "South Korea", "USA": "United States",
              "RUS": "Russia", "IND": "India"}

# Unit conversions, all sourced (recalled) standard factors.
MWH_PER_TOE = 11.63            # IEA: 1 tonne of oil equivalent
BBL_PER_T_CRUDE = 7.33         # BP/EI average crude
BBL_PER_T_PRODUCTS = 7.6       # guess: middle of EI's 7.0 (fuel oil) to 8.5 (gasoline)
MWH_PER_T_LNG = 13.6           # EI: 1 Mt LNG = 1.36 bcm, 1 bcm about 10 TWh
MMBTU_PER_T_LNG = 52.0         # common trade factor
MWH_PER_T_COAL6000 = 6.978     # 6,000 kcal/kg
COAL_TRADE_TO_6000 = 0.85      # guess: Asian import mix averages about 5,100 kcal/kg


def fact(value, unit, label, source, low=None, high=None):
    f = {"value": value, "unit": unit, "label": label, "source": source}
    if low is not None:
        f["low"], f["high"] = low, high
    return f


def rng(low, high, unit, label, source):
    return fact(round(math.sqrt(low * high)) if low > 0 else round((low + high) / 2), unit, label, source, low, high)


LABEL_STRENGTH = ["guess", "sourced (recalled)", "sourced", "measured"]


def weakest(labels):
    return min(labels, key=LABEL_STRENGTH.index)


def r3(x):
    return float(f"{x:.3g}")


# ---------------------------------------------------------------- fetch

def fetch() -> None:
    download("https://nyc3.digitaloceanspaces.com/owid-public/data/energy/owid-energy-data.csv", CACHE / "owid" / "energy.csv")
    download("https://apps.fas.usda.gov/psdonline/downloads/psd_grains_pulses_csv.zip", G / "psd_grains.zip")
    download("https://thedocs.worldbank.org/en/doc/5d903e848db1d1b83e0ec8f744e55570-0350012021/related/CMO-Historical-Data-Annual.xlsx", G / "cmo_annual.xlsx")
    wikipedia("en", "List of countries by steel production")
    wikipedia("en", "List of LNG terminals")
    partners = ",".join(str(c) for c in [0, *MIRRORED.values(), KAZAKHSTAN])
    for iso, code in COMTRADE.items():
        dest = G / f"comtrade_{iso}_{YEAR}.json"
        if not dest.exists():
            time.sleep(4)  # the keyless preview API answers 429 to bursts
        download(f"https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode={code}&period={YEAR}"
                 f"&flowCode=X,M&cmdCode={','.join(HS)}&partnerCode={partners}", dest)


# ---------------------------------------------------------------- read sources

def read_owid() -> dict:
    by = {}
    for r in csv.DictReader(open(CACHE / "owid" / "energy.csv")):
        if r["year"] == str(YEAR):
            by[r["country"]] = r
    return by


def read_psd() -> dict[str, dict[str, float]]:
    """Total grains (wheat, maize, milled rice, barley, sorghum, oats, rye, millet, mixed) per country, tonnes."""
    keep = {"Production", "Domestic Consumption", "Imports", "Exports", "Ending Stocks"}
    tot: dict[str, dict[str, float]] = {}
    with zipfile.ZipFile(G / "psd_grains.zip") as z:
        for r in csv.DictReader(io.TextIOWrapper(z.open("psd_grains_pulses.csv"))):
            if r["Market_Year"] == str(YEAR) and r["Attribute_Description"] in keep:
                c = tot.setdefault(r["Country_Name"], {}).setdefault(r["Commodity_Description"], {})
                c[r["Attribute_Description"]] = float(r["Value"]) * 1000
    return tot


def read_cmo() -> dict[str, float]:
    df = pd.read_excel(G / "cmo_annual.xlsx", "Annual Prices (Nominal)", header=None)
    row = df[df[0] == YEAR].iloc[0]
    return {str(df.iloc[6, i]).strip(): float(row[i]) for i in range(1, df.shape[1])
            if isinstance(df.iloc[6, i], str) and isinstance(row[i], (int, float))}


def read_steel() -> dict[str, float]:
    """Crude steel, tonnes, from the first table of Wikipedia's list (worldsteel figures; columns 2025, 2024, ...)."""
    text = (CACHE / "wikipedia" / "List_of_countries_by_steel_production.wikitext").read_text()
    table = text.split("|}")[0]
    out = {}
    for block in table.split("\n|-")[1:]:
        lines = block.strip().split("\n")
        name = re.sub(r"\{\{flag(?:icon)?\|([^}|]+)\}\}.*", r"\1", lines[0].lstrip("| ").strip(), flags=re.I)
        nums = [float(v.replace(",", "")) for v in re.findall(r"[\d,]+\.\d", "\n".join(lines[1:]).replace("'''", ""))]
        if len(nums) > 1:
            out[name.strip()] = nums[1] * 1e6
    return out


class Trade:
    """UN Comtrade flows: tonnes and US$ per (reporter, flow, HS code, partner)."""

    def __init__(self):
        self.rows = {}
        for iso in COMTRADE:
            for r in json.loads((G / f"comtrade_{iso}_{YEAR}.json").read_text())["data"]:
                kg = r["netWgt"] or (r["qty"] if r["qtyUnitCode"] == 8 else None)
                self.rows[(iso, r["flowCode"], r["cmdCode"], r["partnerCode"])] = (r["primaryValue"], kg / 1000 if kg else None)
        # US$ per tonne across every reporter's imports, to weigh rows whose weight is missing.
        self.unit_value = {}
        for hs in HS:
            v = sum(val for (i, f, h, p), (val, t) in self.rows.items() if h == hs and f == "M" and p == 0 and t)
            t = sum(t for (i, f, h, p), (val, t) in self.rows.items() if h == hs and f == "M" and p == 0 and t)
            self.unit_value[hs] = v / t if t else None

    def get(self, iso, flow, codes, what="t"):
        """Sum over HS codes for a reporter (partner world), or for a mirrored nation (partners' opposite flows)."""
        if iso in MIRRORED:
            other = {"M": "X", "X": "M"}[flow]
            keys = [(r, other, h, MIRRORED[iso]) for r in COMTRADE for h in codes]
        else:
            keys = [(iso, flow, h, 0) for h in codes]
        total = 0.0
        for k in keys:
            if k not in self.rows:
                continue
            val, t = self.rows[k]
            if what == "usd":
                total += val
            else:
                total += t if t is not None else val / self.unit_value[k[2]]
        return total

    def source(self, iso, codes):
        hs = f"HS {codes[0]}" if len(codes) == 1 else f"HS {codes[0]}-{codes[-1]}"
        if iso in MIRRORED:
            return f"UN Comtrade {YEAR}, {hs}, mirror: what {', '.join(COMTRADE)} record with {iso} (a lower bound)"
        return f"UN Comtrade {YEAR}, {hs}, {iso}'s own report"


# ---------------------------------------------------------------- hand tables

# Oil stocks in days of domestic oil consumption, crude and products together. Split 70% crude, 30% products (guess).
OIL_STOCK_DAYS = {
    "JPN": fact(230, "days", "sourced (recalled)", "METI petroleum stockpile reports 2024: national about 146, private about 80, producer-joint about 6 days", 220, 240),
    "KOR": fact(200, "days", "sourced (recalled)", "Korea MOTIE and KNOC 2023-24: government and private stocks about 200 days; IEA net-import basis over 200", 180, 220),
    "TWN": fact(120, "days", "guess", "legal floor 90 days (60 private, 30 government); MOEA has cited stocks near 140 to 150 days", 90, 150),
    "CHN": fact(100, "days", "guess", "government and commercial crude stocks estimated at 1.0 to 1.4 billion barrels by satellite trackers 2024; no official figure", 80, 130),
    "USA": fact(45, "days", "sourced (recalled)", "EIA 2024: Strategic Petroleum Reserve about 395 million barrels plus about 440 million commercial crude, against about 20 million b/d of consumption", 40, 50),
    "PRK": fact(30, "days", "guess", "thin reserves; consumption tiny and rationed"),
    "RUS": fact(30, "days", "guess", "a producer; stocks are working inventory"),
    "EUU": fact(90, "days", "sourced (recalled)", "EU Directive 2009/119/EC: 90 days of net imports or 61 days of consumption, whichever is greater"),
    "IND": fact(70, "days", "sourced (recalled)", "India's strategic reserve about 9.5 days plus refiners' stocks about 65 days (Petroleum Ministry, 2023)", 60, 75),
}
GAS_STOCK_DAYS = {
    "JPN": fact(14, "days", "sourced (recalled)", "METI: utilities hold about 2.2 to 2.5 million tonnes of LNG, about two weeks of use", 12, 20),
    "KOR": fact(14, "days", "sourced (recalled)", "KOGAS: legal minimum 9 days; tanks of about 11.5 million m3 hold about two to three weeks in winter", 9, 20),
    "TWN": fact(11, "days", "sourced (recalled)", "MOEA: LNG safety stock about 11 days (legal floor 8 days), tanks at Yong-An and Taichung", 8, 11),
    "CHN": fact(25, "days", "guess", "underground storage about 6% of yearly use plus LNG tanks; domestic output and pipelines cover most of the rest", 20, 35),
    "USA": fact(90, "days", "guess", "large underground storage; a net exporter"),
    "PRK": fact(0, "days", "guess", "uses no natural gas"),
    "RUS": fact(60, "days", "guess", "a producer with large underground storage"),
    "EUU": fact(90, "days", "sourced (recalled)", "EU storage regulation 2022: 90% full by 1 November, about a quarter of yearly use", 60, 100),
    "IND": fact(10, "days", "guess", "little storage beyond LNG tanks"),
}
COAL_STOCK_DAYS = {
    "CHN": fact(25, "days", "sourced (recalled)", "China Electricity Council 2024: stocks at major power plants above 20 days", 20, 30),
    "JPN": fact(30, "days", "guess", "power-plant yards hold about a month"),
    "KOR": fact(30, "days", "guess", "power-plant yards hold about a month"),
    "TWN": fact(30, "days", "guess", "Taipower keeps about a month at Taichung and Hsinta"),
}
DEFAULT_COAL_DAYS = fact(30, "days", "guess", "power-plant yards hold about a month")
STEEL_STOCK_DAYS = fact(60, "days", "guess", "mill, service-centre and user inventories of about two months")
CHIP_STOCK_DAYS = fact(60, "days", "guess", "supply-chain inventories of about two months (chip makers reported 90 to 130 days at the 2023 glut)")

# Share of the world's chip fabrication capacity in 2022 and of sub-10 nm logic capacity.
GLOBAL_CHIP_SALES = fact(627.6e9, "US$ per year", "sourced (recalled)", "SIA / WSTS, world semiconductor sales 2024")
FAB_SHARE = {"CHN": 0.24, "TWN": 0.18, "KOR": 0.19, "JPN": 0.13, "USA": 0.10, "EUU": 0.08, "IND": 0.0, "RUS": 0.0, "PRK": 0.0}
ADVANCED_SHARE = {"TWN": 0.92, "KOR": 0.08}
FAB_SOURCE = "SIA/BCG 'Emerging Resilience' 2024, share of world wafer capacity in 2022"
ADVANCED_SOURCE = "SIA/BCG 2021: Taiwan 92%, South Korea 8% of sub-10 nm logic capacity in 2019"

# Production of nations the sources above miss.
RECALLED_PRODUCTION = {
    ("steel", "EUU"): fact(129.5e6, "t", "sourced (recalled)", "worldsteel 2025, EU-27 crude steel 2024"),
    ("steel", "PRK"): fact(1.2e6, "t", "guess", "Wikipedia's older worldsteel table lists about 1.25 million tonnes"),
    ("crude", "PRK"): fact(0, "bbl", "guess", "no oil fields in production"),
    ("gas", "PRK"): fact(0, "t", "guess", "no gas fields in production"),
    ("coal", "PRK"): fact(1.8e7, "t", "guess", "Bank of Korea estimates about 18 to 20 million tonnes of raw coal a year, about the same in 6,000 kcal terms after export bans"),
}
PRK_TRADE = {  # North Korea's oil comes overland and through ship-to-ship transfers no customs office records
    ("crude", "M"): fact(3.8e6, "bbl", "sourced (recalled)", "Dandong-Sinuiju pipeline about 520,000 tonnes a year (UN Panel of Experts reports)"),
    ("refined", "M"): fact(3.0e6, "bbl", "guess", "UN cap 500,000 barrels a year (UNSC 2397); Panel of Experts reports several times that through ship-to-ship transfers", 1.0e6, 6.0e6),
}
PRK_CONSUMPTION = {
    "refined": fact(6.8e6, "bbl", "guess", "pipeline crude plus refined imports; little else"),
    "gas": fact(0, "t", "guess", "no natural gas use"),
    "coal": fact(1.6e7, "t", "guess", "domestic production less smuggled exports"),
}

# Sea share of imports. Japan, Korea and Taiwan have no import pipelines: every barrel and tonne comes by sea.
ISLAND_SEA = fact(1.0, "share", "sourced (recalled)", "no cross-border oil or gas pipelines reach Japan, South Korea or Taiwan")
# China's crude pipelines: ESPO spur (30 Mt/yr) and Russian crude through Kazakhstan (10 Mt/yr), plus Kazakh crude.
CHN_RUSSIAN_PIPELINE_T = 40e6

# Main LNG receiving terminals: name, lon, lat, weight, label, source of weight. Weight is a share of receipts.
WIKI_LNG = "Wikipedia, List of LNG terminals (read 2026-10-25), tank storage"
LNG_TERMINALS = {
    "JPN": [  # weight: tank storage in million m3 from the Wikipedia list
        ("Sodegaura LNG terminal", 140.00, 35.44, 2.66), ("Negishi LNG terminal", 139.63, 35.40, 1.25),
        ("Futtsu LNG terminal", 139.82, 35.30, 1.11), ("Higashi Ohgishima and Ohgishima LNG terminals", 139.74, 35.48, 1.14),
        ("Senboku LNG terminals", 135.40, 34.53, 1.69), ("Himeji LNG terminals", 134.73, 34.77, 1.96),
        ("Chita LNG terminals", 136.85, 34.98, 1.14), ("Kawagoe LNG terminal", 136.68, 35.00, 0.48),
        ("Yokkaichi LNG terminals", 136.63, 34.94, 0.48), ("Higashi Niigata LNG terminal", 139.20, 37.96, 0.72),
        ("Joetsu and Naoetsu LNG terminals", 138.25, 37.19, 0.90), ("Sakai LNG terminal", 135.45, 34.58, 0.56),
        ("Tobata LNG terminal", 130.83, 33.92, 0.48), ("Yanai LNG terminal", 132.13, 33.95, 0.48),
        ("Oita LNG terminal", 131.67, 33.25, 0.46), ("Nakagusuku LNG terminal", 127.82, 26.28, 0.70),
    ],
    "KOR": [  # weight: guessed shares of KOGAS and private send-out
        ("Pyeongtaek LNG terminal", 126.80, 36.97, 0.30), ("Incheon LNG terminal", 126.60, 37.38, 0.27),
        ("Tongyeong LNG terminal", 128.48, 34.87, 0.20), ("Samcheok LNG terminal", 129.20, 37.42, 0.08),
        ("Boryeong LNG terminal", 126.50, 36.38, 0.07), ("Gwangyang LNG terminal", 127.73, 34.93, 0.06),
        ("Jeju LNG terminal", 126.55, 33.49, 0.02),
    ],
    "TWN": [  # weight: guess; Guantang (third terminal) began receiving in 2025
        ("Yong-An LNG terminal", 120.20, 22.82, 0.47), ("Taichung LNG terminal", 120.50, 24.28, 0.45),
        ("Guantang LNG terminal", 121.10, 25.06, 0.08),
    ],
    "CHN": [  # weight: guess, equal among the large coastal terminals; China has about 30
        ("Dapeng LNG terminal", 114.50, 22.60, 1), ("Fujian LNG terminal", 119.10, 25.30, 1),
        ("Shanghai Yangshan LNG terminal", 122.05, 30.62, 1), ("Dalian LNG terminal", 121.95, 38.95, 1),
        ("Ningbo LNG terminal", 121.90, 29.88, 1), ("Rudong LNG terminal", 121.28, 32.48, 1),
        ("Tangshan Caofeidian LNG terminal", 118.50, 38.95, 1), ("Tianjin LNG terminals", 117.80, 38.80, 1),
        ("Qingdao LNG terminal", 120.05, 35.90, 1), ("Zhuhai LNG terminal", 113.60, 21.95, 1),
        ("Guangxi Beihai LNG terminal", 109.10, 21.45, 1), ("Hainan LNG terminal", 109.20, 19.73, 1),
    ],
}
LNG_WEIGHT = {
    "JPN": ("sourced", WIKI_LNG + "; share of receipts taken as share of storage (guess)"),
    "KOR": ("guess", "guessed share of national LNG receipts; terminals as Wikipedia lists them"),
    "TWN": ("guess", "guessed share of national LNG receipts; terminals as Wikipedia lists them"),
    "CHN": ("guess", "equal shares among the large coastal terminals Wikipedia lists"),
}

# Government oil stockpiling bases (coordinates recalled to about 10 km; weight guessed equal).
OIL_RESERVE_BASES = {
    "JPN": ("JOGMEC national oil stockpiling bases (10)", [
        ("Tomakomai-Tobu", 141.80, 42.62), ("Mutsu-Ogawara", 141.37, 40.93), ("Kuji", 141.78, 40.19),
        ("Akita", 139.85, 39.88), ("Fukui", 136.15, 36.25), ("Kikuma", 132.86, 34.03), ("Shirashima", 130.81, 33.98),
        ("Kamigoto", 129.07, 32.98), ("Kushikino", 130.27, 31.72), ("Shibushi", 131.11, 31.46)]),
    "KOR": ("KNOC stockpiling bases (9)", [
        ("Ulsan", 129.38, 35.47), ("Yeosu", 127.73, 34.77), ("Geoje", 128.66, 34.90), ("Pyeongtaek", 126.83, 36.98),
        ("Seosan", 126.37, 37.00), ("Guri", 127.14, 37.60), ("Yongin", 127.18, 37.24), ("Gokseong", 127.29, 35.28),
        ("Donghae", 129.12, 37.49)]),
    "CHN": ("National petroleum reserve bases (first and second phase)", [
        ("Zhenhai", 121.72, 29.95), ("Zhoushan", 122.10, 30.00), ("Huangdao", 120.20, 35.95), ("Dalian", 121.60, 38.90),
        ("Huizhou", 114.60, 22.75), ("Jinzhou", 121.10, 40.80), ("Tianjin", 117.70, 38.90), ("Dushanzi", 84.90, 44.30),
        ("Lanzhou", 103.60, 36.10), ("Shanshan", 90.20, 42.85)]),
}

# Chip fab clusters (coordinates recalled to about 10 km; weights are guessed shares of national wafer output).
FABS = {
    "TWN": [("Hsinchu Science Park", 121.00, 24.78, 0.38), ("Southern Taiwan Science Park, Tainan", 120.27, 23.11, 0.35),
            ("Central Taiwan Science Park, Taichung", 120.62, 24.21, 0.20), ("Kaohsiung (TSMC Fab 22)", 120.31, 22.73, 0.07)],
    "KOR": [("Pyeongtaek (Samsung)", 127.05, 37.02, 0.30), ("Hwaseong and Giheung (Samsung)", 127.07, 37.21, 0.30),
            ("Icheon (SK hynix)", 127.48, 37.25, 0.25), ("Cheongju (SK hynix)", 127.43, 36.64, 0.15)],
    "JPN": [("Yokkaichi (Kioxia)", 136.58, 34.94, 0.40), ("Kitakami (Kioxia)", 141.11, 39.29, 0.20),
            ("Kumamoto (JASM, Sony)", 130.84, 32.88, 0.25), ("Hiroshima (Micron)", 132.74, 34.43, 0.15)],
    "CHN": [("Shanghai (SMIC, Hua Hong)", 121.60, 31.20, 0.30), ("Beijing (SMIC)", 116.54, 39.79, 0.15),
            ("Wuhan (YMTC)", 114.42, 30.45, 0.15), ("Hefei (CXMT)", 117.22, 31.82, 0.10),
            ("Xi'an (Samsung NAND)", 108.79, 34.20, 0.15), ("Wuxi (SK hynix DRAM)", 120.36, 31.49, 0.15)],
}

# Munitions. Open sources are weak: every entry is a range, and most are guesses.
MUNITION_TYPES = {
    "ballisticMissile": {"name": "Conventional ballistic missiles (SRBM to IRBM)", "unitCost": rng(1.0e6, 3.0e6, "US$", "sourced (recalled)", "US FY2024-25 budget books: ATACMS and PrSM about $1.5 million; Chinese and North Korean costs unknown")},
    "cruiseMissile": {"name": "Land-attack cruise missiles", "unitCost": rng(1.0e6, 2.5e6, "US$", "sourced (recalled)", "US FY2024-25 budget books: Tomahawk about $2 million, JASSM-ER about $1.5 million")},
    "antiShipMissile": {"name": "Anti-ship missiles", "unitCost": rng(1.0e6, 3.5e6, "US$", "sourced (recalled)", "US FY2024-25 budget books: LRASM about $3 million, Harpoon about $1.5 million")},
    "samInterceptor": {"name": "Medium and long-range SAM interceptors", "unitCost": rng(1.0e6, 4.5e6, "US$", "sourced (recalled)", "US FY2024-25 budget books: PAC-3 MSE about $4 million, SM-6 about $4.3 million; Chinese HQ-9 unknown")},
    "artilleryShell": {"name": "Artillery shells and rockets (152/155 mm and 122 mm)", "unitCost": rng(1.0e3, 8.0e3, "US$", "sourced (recalled)", "US Army 155 mm about $5,000 to $8,000 (2024); Russian and North Korean shells about $1,000 as reported")},
}
G_ = "guess"
R_ = "sourced (recalled)"
MUNITIONS = {  # kind: ((stock low, high, label, source), (yearly production low, high, label, source))
    "CHN": {
        "ballisticMissile": ((2000, 3000, R_, "US DoD China Military Power Report 2023-24 tables: about 1,000 SRBMs, 1,000 MRBMs, 500 IRBMs (some IRBMs nuclear)"),
                             (300, 600, G_, "SRBM and MRBM inventories roughly doubled 2021-2023 in the DoD reports")),
        "cruiseMissile": ((500, 1500, G_, "DoD 2023 lists about 300 ground-launched cruise missiles; air-launched CJ-20 and KD-20 not counted there"),
                          (100, 300, G_, "no open figure")),
        "antiShipMissile": ((3000, 6000, G_, "YJ-12, YJ-18, YJ-83, YJ-21 across about 370 ships, bombers and coastal brigades; no open count"),
                            (300, 800, G_, "no open figure")),
        "samInterceptor": ((8000, 15000, G_, "about 900 long and medium-range launchers (world.json, IISS 2025) at 4 tubes and 2 to 4 loads each"),
                           (1000, 3000, G_, "no open figure")),
        "artilleryShell": ((10e6, 30e6, G_, "no open figure; the largest arms industry in the region"),
                           (2e6, 5e6, G_, "no open figure")),
    },
    "TWN": {
        "ballisticMissile": ((50, 200, G_, "Tien Chi and Chiang Kung short-range missiles; numbers secret"),
                             (20, 60, G_, "share of NCSIST's planned 500 a year")),
        "cruiseMissile": ((100, 400, G_, "Hsiung Feng IIE land-attack and Wan Chien air-launched missiles; numbers secret"),
                          (50, 150, G_, "NCSIST's 2022 plan to raise output to about 500 missiles a year across all types")),
        "antiShipMissile": ((600, 1200, G_, "Hsiung Feng II and III on ships and trucks plus Harpoon; 400 RGM-84L-4 coastal Harpoons ordered 2020 (DSCA), deliveries 2026-28"),
                            (100, 300, G_, "share of NCSIST's planned 500 a year")),
        "samInterceptor": ((1000, 2000, G_, "Patriot PAC-2 and PAC-3 and Tien Kung II and III batteries; numbers secret"),
                           (50, 150, G_, "Tien Kung III production")),
        "artilleryShell": ((5e5, 2e6, G_, "no open figure"), (1e5, 3e5, G_, "no open figure")),
    },
    "JPN": {
        "ballisticMissile": ((0, 50, G_, "Hyper Velocity Gliding Projectile entering service from 2026"), (0, 50, G_, "early production")),
        "cruiseMissile": ((100, 400, R_, "400 Tomahawks bought in 2024 for delivery FY2025-27 (Japan MoD); upgraded Type 12 from FY2025"),
                          (50, 200, G_, "upgraded Type 12 production")),
        "antiShipMissile": ((500, 1000, G_, "Type 12, Type 90, Type 17 and ASM-3; numbers not published"), (50, 150, G_, "no open figure")),
        "samInterceptor": ((1000, 2000, G_, "PAC-3, SM-3, SM-2 and Type 03 Chu-SAM; numbers not published"),
                           (100, 300, G_, "Mitsubishi licensed PAC-3 MSE output rising toward about 60 a year, plus Type 03")),
        "artilleryShell": ((5e5, 1.5e6, G_, "no open figure"), (5e4, 1.5e5, G_, "a small industry")),
    },
    "KOR": {
        "ballisticMissile": ((1000, 3000, G_, "Hyunmoo-2 series and KTSSM; planners have spoken of thousands"), (200, 500, G_, "no open figure")),
        "cruiseMissile": ((300, 800, G_, "Hyunmoo-3 series"), (50, 150, G_, "no open figure")),
        "antiShipMissile": ((500, 1000, G_, "Haeseong and Harpoon"), (100, 200, G_, "no open figure")),
        "samInterceptor": ((1000, 2000, G_, "Patriot and Cheongung (KM-SAM)"), (200, 400, G_, "LIG Nex1 Cheongung output plus exports")),
        "artilleryShell": ((2e6, 5e6, G_, "large 155 mm stocks lent to the US for Ukraine in 2023 as reported"),
                           (5e5, 1e6, G_, "Poongsan and Hanwha; no open figure")),
    },
    "PRK": {
        "ballisticMissile": ((800, 1500, G_, "estimates widely reported near 1,000 short and medium-range missiles"),
                             (50, 200, G_, "KN-23 and KN-24 supplied to Russia since 2023 suggest dozens to low hundreds a year")),
        "cruiseMissile": ((50, 300, G_, "Hwasal-1 and -2"), (20, 100, G_, "no open figure")),
        "antiShipMissile": ((100, 500, G_, "KN-19 coastal and Kh-35 derivatives"), (20, 80, G_, "no open figure")),
        "samInterceptor": ((1000, 3000, G_, "S-75, S-125, S-200 (old) and Pongae-5"), (50, 200, G_, "no open figure")),
        "artilleryShell": ((1e7, 3e7, G_, "large prewar stocks less shipments to Russia, which South Korean officials put near 10 million rounds by 2025"),
                           (1.5e6, 4e6, G_, "no open figure")),
    },
    "USA": {
        "ballisticMissile": ((500, 2000, G_, "ATACMS remaining after Ukraine transfers plus early PrSM"), (100, 400, G_, "PrSM ramp")),
        "cruiseMissile": ((6000, 9000, R_, "about 4,000 Tomahawks (widely reported) plus several thousand JASSM and JASSM-ER"),
                          (600, 1200, G_, "JASSM multiyear buys toward about 1,100 a year plus Tomahawk about 100 to 200")),
        "antiShipMissile": ((1000, 3000, G_, "LRASM (a few hundred), Harpoon, Maritime Strike Tomahawk; CSIS 2023 wargame ran out of LRASM within a week"),
                            (100, 300, G_, "LRASM about 100 a year")),
        "samInterceptor": ((5000, 10000, G_, "Patriot PAC-3 and GEM-T, SM-2, SM-3, SM-6 and THAAD; several thousand sent to Ukraine and Israel"),
                           (800, 1200, R_, "Lockheed Martin: about 500 PAC-3 MSE in 2024; SM-6 about 125 to 300 a year; THAAD about 50 to 100")),
        "artilleryShell": ((1e6, 3e6, G_, "over 3 million 155 mm sent to Ukraine by 2025"),
                           (3.5e5, 6e5, R_, "US Army: about 40,000 155 mm a month in 2025, goal 100,000")),
    },
    "RUS": {
        "ballisticMissile": ((300, 1000, G_, "Iskander stocks after the war in Ukraine"), (400, 800, G_, "Western estimates of Iskander output as reported")),
        "artilleryShell": ((5e6, 1.5e7, G_, "drawn down by the war in Ukraine"), (3e6, 4.5e6, R_, "NATO and Estonian intelligence estimates 2024, including refurbished shells")),
    },
}
US_IN_REGION = fact(0.3, "share", "guess", "Indo-Pacific Command's share of US stocks; the rest is in the US, Europe and the Middle East", 0.2, 0.4)


# ---------------------------------------------------------------- build

def nearest(sites, lon, lat, kinds=None, max_km=40.0):
    best, bi = None, None
    coslat = math.cos(math.radians(lat))
    for i, s in enumerate(sites):
        if kinds and s["kind"] not in kinds:
            continue
        d = math.hypot((s["lon"] - lon) * coslat, s["lat"] - lat) * 111.2
        if best is None or d < best:
            best, bi = d, i
    if best is None or best > max_km:
        return None
    return {"index": bi, "kind": sites[bi]["kind"], "name": sites[bi]["name"], "km": round(best, 1)}


def place(sites, good, owner, role, name, lon, lat, share, label, source, site_kinds):
    region_site = nearest(sites, lon, lat, max_km=60)
    site = nearest(sites, lon, lat, site_kinds) if site_kinds else None
    return {"good": good, "owner": owner, "role": role, "name": name, "lon": lon, "lat": lat,
            "region": sites[region_site["index"]]["region"] if region_site else None,
            "share": fact(r3(share), "share of the nation's flow", label, source),
            "site": site}


def build():
    owid, psd, cmo, steel, trade = read_owid(), read_psd(), read_cmo(), read_steel(), Trade()
    sites = json.loads((ROOT / "out" / "sites.json").read_text())["sites"]
    world_codes = set(o["id"] for o in json.loads((ROOT / "out" / "world.json").read_text())["owners"])
    assert set(NATIONS) <= world_codes, set(NATIONS) - world_codes
    nations = {iso: {} for iso in NATIONS}

    def owid_twh(iso, col):
        v = owid.get(OWID_NAME[iso], {}).get(col, "")
        return float(v) if v else None

    def owid_fact(iso, col, per_unit_mwh, unit, good):
        if (good, iso) in RECALLED_PRODUCTION and col.endswith("production"):
            return RECALLED_PRODUCTION[(good, iso)]
        twh = owid_twh(iso, col)
        if twh is None:
            if iso == "PRK" and good in PRK_CONSUMPTION:
                return PRK_CONSUMPTION[good]
            return fact(0, unit, "guess", f"Our World in Data lists no {col.replace('_', ' ')} for {YEAR}; taken as about zero")
        return fact(r3(twh * 1e6 / per_unit_mwh), unit, "measured",
                    f"Our World in Data energy dataset {YEAR}, {col} {twh:.0f} TWh at {per_unit_mwh} MWh per {unit}")

    def trade_fact(iso, good, flow, codes, factor, unit, what="t", note=""):
        if iso == "PRK" and (good, flow) in PRK_TRADE:
            return PRK_TRADE[(good, flow)]
        q = trade.get(iso, flow, codes, what)
        return fact(r3(q * factor), unit, "measured", trade.source(iso, codes) + note)

    def apparent(p, m, x, unit, what):
        v = p["value"] + m["value"] - x["value"]
        # The weakest input that moves the result by more than 5% sets the label.
        inputs = [f["label"] for f in (p, m, x) if f["value"] > 0.05 * max(abs(v), 1)]
        label = weakest(["measured", *(("measured" if l == "sourced" else l) for l in inputs)])
        return fact(r3(max(v, 0)), unit, label, f"apparent {what}: production + imports - exports" + (" (negative, floored at 0)" if v < 0 else ""))

    def stock_from_days(days, consumption, unit, share=1.0, note=""):
        v = days["value"] * consumption["value"] / 365 * share
        return fact(r3(v), unit, weakest([days["label"], consumption["label"]]),
                    f"{days['value']} days ({days['label']}: {days['source']}) of consumption{note}")

    oil_mwh_bbl = MWH_PER_TOE / BBL_PER_T_CRUDE
    for iso in NATIONS:
        n = nations[iso]
        # crude oil, barrels
        p = owid_fact(iso, "oil_production", r3(oil_mwh_bbl), "bbl", "crude")
        m = trade_fact(iso, "crude", "M", ["2709"], BBL_PER_T_CRUDE, "bbl", note=f", at {BBL_PER_T_CRUDE} bbl/t")
        x = trade_fact(iso, "crude", "X", ["2709"], BBL_PER_T_CRUDE, "bbl", note=f", at {BBL_PER_T_CRUDE} bbl/t")
        crude_c = apparent(p, m, x, "bbl", "use (refinery runs plus stock change)")
        n["crudeOil"] = {"production": p, "consumption": crude_c, "imports": m, "exports": x}
        # refined fuel, barrels
        rm = trade_fact(iso, "refined", "M", ["2710"], BBL_PER_T_PRODUCTS, "bbl", note=f", at {BBL_PER_T_PRODUCTS} bbl/t")
        rx = trade_fact(iso, "refined", "X", ["2710"], BBL_PER_T_PRODUCTS, "bbl", note=f", at {BBL_PER_T_PRODUCTS} bbl/t")
        rp = fact(crude_c["value"], "bbl", crude_c["label"], "taken equal to crude use (refinery runs; processing gain ignored)")
        rc = owid_fact(iso, "oil_consumption", r3(oil_mwh_bbl), "bbl", "refined")
        n["refinedFuel"] = {"production": rp, "consumption": rc, "imports": rm, "exports": rx}
        days = OIL_STOCK_DAYS[iso]
        n["crudeOil"]["stock"] = stock_from_days(days, rc, "bbl", 0.7, ", 70% held as crude (guess)")
        n["refinedFuel"]["stock"] = stock_from_days(days, rc, "bbl", 0.3, ", 30% held as products (guess)")
        # natural gas, tonnes of LNG equivalent
        gp = owid_fact(iso, "gas_production", MWH_PER_T_LNG, "t", "gas")
        gc = owid_fact(iso, "gas_consumption", MWH_PER_T_LNG, "t", "gas")
        gm = trade_fact(iso, "gas", "M", ["271111", "271121"], 1.0, "t", note=", LNG and pipeline gas by weight")
        gx = trade_fact(iso, "gas", "X", ["271111", "271121"], 1.0, "t", note=", LNG and pipeline gas by weight")
        n["gas"] = {"production": gp, "consumption": gc, "imports": gm, "exports": gx,
                    "stock": stock_from_days(GAS_STOCK_DAYS[iso], gc, "t")}
        # coal, tonnes of 6,000 kcal coal
        cp = owid_fact(iso, "coal_production", MWH_PER_T_COAL6000, "t", "coal")
        cc = owid_fact(iso, "coal_consumption", MWH_PER_T_COAL6000, "t", "coal")
        note = f", physical tonnes x {COAL_TRADE_TO_6000} (guess) to 6,000 kcal"
        cm = trade_fact(iso, "coal", "M", ["2701"], COAL_TRADE_TO_6000, "t", note=note)
        cx = trade_fact(iso, "coal", "X", ["2701"], COAL_TRADE_TO_6000, "t", note=note)
        n["coal"] = {"production": cp, "consumption": cc, "imports": cm, "exports": cx,
                     "stock": stock_from_days(COAL_STOCK_DAYS.get(iso, DEFAULT_COAL_DAYS), cc, "t")}
        # steel, tonnes
        if iso in STEEL_NAME:
            sp = fact(steel[STEEL_NAME[iso]], "t", "sourced", f"worldsteel crude steel {YEAR}, as tabled on Wikipedia's List of countries by steel production (read 2026-10-25)")
        else:
            sp = RECALLED_PRODUCTION[("steel", iso)]
        sm = trade_fact(iso, "steel", "M", STEEL_HS, 1.0, "t")
        sx = trade_fact(iso, "steel", "X", STEEL_HS, 1.0, "t")
        sc = apparent(sp, sm, sx, "t", "steel use")
        n["steel"] = {"production": sp, "consumption": sc, "imports": sm, "exports": sx, "stock": stock_from_days(STEEL_STOCK_DAYS, sc, "t")}
        # chips, US$ at baseline prices
        cpv = FAB_SHARE[iso] * GLOBAL_CHIP_SALES["value"]
        chp = fact(r3(cpv), "US$", "guess", f"{FAB_SHARE[iso]:.0%} of world wafer capacity ({R_}: {FAB_SOURCE}) times world sales ({GLOBAL_CHIP_SALES['source']})")
        chm = trade_fact(iso, "chips", "M", ["8542"], 1.0, "US$", what="usd")
        chx = trade_fact(iso, "chips", "X", ["8542"], 1.0, "US$", what="usd")
        chc = apparent(chp, chm, chx, "US$", "chip use")
        n["chips"] = {"production": chp, "consumption": chc, "imports": chm, "exports": chx,
                      "stock": stock_from_days(CHIP_STOCK_DAYS, chc, "US$"),
                      "advancedShare": fact(ADVANCED_SHARE.get(iso, 0.0), "share of world sub-10 nm logic", R_, ADVANCED_SOURCE)}
        # grain, tonnes
        rows = psd[PSD_NAME[iso]]
        src = f"USDA PSD grains, market year {YEAR}/{(YEAR + 1) % 100:02d}, sum of {', '.join(sorted(rows))}"
        tot = lambda attr: r3(sum(c.get(attr, 0) for c in rows.values()))
        gcons = fact(tot("Domestic Consumption"), "t", "sourced", src)
        n["grain"] = {"production": fact(tot("Production"), "t", "sourced", src), "consumption": gcons,
                      "imports": fact(tot("Imports"), "t", "sourced", src), "exports": fact(tot("Exports"), "t", "sourced", src),
                      "stock": fact(tot("Ending Stocks"), "t", "sourced", src + ", ending stocks")}
        for g in n.values():
            gap = g["production"]["value"] + g["imports"]["value"] - g["exports"]["value"] - g["consumption"]["value"]
            g["balanceGap"] = fact(r3(gap), g["production"]["unit"], "measured",
                                   "production + imports - exports - consumption: stock change, unrecorded trade and unit mismatch")

    # Prices, 2024 averages.
    world_grain = {c: sum(psd[k].get(c, {}).get("Production", 0) for k in psd) for c in ("Wheat", "Corn", "Rice, Milled")}
    cmo_grain = {"Wheat": cmo["Wheat, US HRW"], "Corn": cmo["Maize"], "Rice, Milled": cmo["Rice, Thai 5%"]}
    grain_price = sum(world_grain[c] * cmo_grain[c] for c in world_grain) / sum(world_grain.values())
    uv = lambda codes: sum(trade.get(i, "M", codes, "usd") for i in COMTRADE) / sum(trade.get(i, "M", codes) for i in COMTRADE)
    wb = f"World Bank Pink Sheet annual {YEAR}"
    goods = {
        "grain": {"name": "Grain (wheat, maize, rice and other cereals)", "unit": "t",
                  "price": fact(round(grain_price), "US$/t", "measured", f"{wb}: wheat US HRW, maize, rice Thai 5%, weighted by world output (USDA PSD)")},
        "crudeOil": {"name": "Crude oil", "unit": "bbl", "price": fact(round(cmo["Crude oil, average"], 2), "US$/bbl", "sourced", f"{wb}, crude oil average")},
        "refinedFuel": {"name": "Refined fuel (diesel, petrol, jet, fuel oil)", "unit": "bbl",
                        "price": fact(round(uv(["2710"]) / BBL_PER_T_PRODUCTS, 2), "US$/bbl", "measured", f"UN Comtrade {YEAR} HS 2710 import unit value across {', '.join(COMTRADE)}, at {BBL_PER_T_PRODUCTS} bbl/t")},
        "gas": {"name": "Natural gas (LNG and pipeline), tonnes of LNG equivalent", "unit": "t",
                "price": fact(round(cmo["Liquefied natural gas, Japan"] * MMBTU_PER_T_LNG), "US$/t", "measured", f"{wb}, LNG Japan ${cmo['Liquefied natural gas, Japan']:.2f}/MMBtu at {MMBTU_PER_T_LNG} MMBtu/t")},
        "coal": {"name": "Coal, tonnes of 6,000 kcal/kg", "unit": "t", "price": fact(round(cmo["Coal, Australian"], 2), "US$/t", "sourced", f"{wb}, coal Australian (Newcastle 6,000 kcal)")},
        "steel": {"name": "Steel", "unit": "t", "price": fact(round(uv(["7208"])), "US$/t", "measured", f"UN Comtrade {YEAR} HS 7208 (hot-rolled flat, the benchmark product) import unit value across {', '.join(COMTRADE)}")},
        "chips": {"name": "Semiconductors (integrated circuits)", "unit": "US$", "price": fact(1.0, "US$/US$", "measured", f"counted in US$ at {YEAR} prices")},
    }

    # Energy by sea.
    sea = {}
    for iso in ("JPN", "KOR", "TWN", "CHN"):
        n = nations[iso]
        if iso == "CHN":
            crude_t = trade.get("CHN", "M", ["2709"])
            kaz_t = trade.rows[("CHN", "M", "2709", KAZAKHSTAN)][1]
            pipe_t = CHN_RUSSIAN_PIPELINE_T + kaz_t
            oil_sea = fact(r3(1 - pipe_t / crude_t), "share", "measured",
                           f"1 - pipeline crude / crude imports: Russian pipeline crude 40 Mt ({R_}: ESPO spur 30 Mt and 10 Mt through Kazakhstan) "
                           f"plus Kazakh crude {kaz_t / 1e6:.1f} Mt (UN Comtrade {YEAR}) of {crude_t / 1e6:.0f} Mt; Myanmar pipeline crude counts as sea-borne")
            lng_t = trade.get("CHN", "M", ["271111"])
            gas_sea = fact(r3(lng_t / trade.get("CHN", "M", ["271111", "271121"])), "share", "measured", f"UN Comtrade {YEAR}: LNG (HS 271111) over all gas imports by weight")
        else:
            oil_sea, gas_sea = ISLAND_SEA, ISLAND_SEA
        net_oil = n["crudeOil"]["imports"]["value"] + n["refinedFuel"]["imports"]["value"] - n["refinedFuel"]["exports"]["value"]
        stock = n["crudeOil"]["stock"]["value"] + n["refinedFuel"]["stock"]["value"]
        sea[iso] = {
            "oilBySea": oil_sea, "gasBySea": gas_sea,
            "oilStockDays": OIL_STOCK_DAYS[iso],
            "oilStockDaysOfNetImports": fact(round(stock / (net_oil / 365)), "days", n["crudeOil"]["stock"]["label"], "crude and product stocks over net oil imports (crude plus products less product exports)"),
            "gasStockDays": GAS_STOCK_DAYS[iso],
            "lngImports": fact(r3(trade.get(iso, "M", ["271111"])), "t", "measured", trade.source(iso, ["271111"])),
        }

    # Places: where each flow enters or is made, matched to sites.json and its world.json region.
    places = []
    for iso, terms in LNG_TERMINALS.items():
        label, src = LNG_WEIGHT[iso]
        total = sum(t[3] for t in terms)
        for name, lon, lat, w in terms:
            places.append(place(sites, "gas", iso, "lngTerminal", name, lon, lat, w / total, label, src, {"port"}))
    for iso in ("CHN", "TWN", "JPN", "KOR", "PRK"):
        refs = [(i, s) for i, s in enumerate(sites) if s["kind"] == "refinery" and s["owner"] == iso and s.get("bpd")]
        total = sum(s["bpd"] for _, s in refs)
        for i, s in refs:
            p = place(sites, "refinedFuel", iso, "refinery", s["name"], s["lon"], s["lat"], s["bpd"] / total, "measured",
                      "share of the nation's refinery capacity in sites.json (bpd); crude enters where it is refined", None)
            p["site"] = {"index": i, "kind": "refinery", "name": s["name"], "km": 0.0}
            p["port"] = nearest(sites, s["lon"], s["lat"], {"port"}, max_km=30)
            places.append(p)
    for iso, (what, bases) in OIL_RESERVE_BASES.items():
        for name, lon, lat in bases:
            places.append(place(sites, "crudeOil", iso, "oilReserve", f"{name} ({what})", lon, lat, 1 / len(bases),
                                "guess", "equal share of government stocks; coordinates recalled to about 10 km", {"port"}))
    for iso, fabs in FABS.items():
        for name, lon, lat, w in fabs:
            places.append(place(sites, "chips", iso, "fab", name, lon, lat, w, "guess",
                                "guessed share of national wafer output; coordinates recalled to about 10 km", None))

    munitions = {"types": MUNITION_TYPES, "usInRegionShare": US_IN_REGION, "nations": {}}
    for iso, kinds in MUNITIONS.items():
        out = {}
        for kind, entry in kinds.items():
            (lo, hi, label, src), (plo, phi, plabel, psrc) = entry
            out[kind] = {"stock": rng(lo, hi, "rounds", label, src),
                         "production": rng(plo, phi, "rounds per year", plabel, psrc)}
        munitions["nations"][iso] = out

    doc = {
        "date": f"{YEAR}-01-01",
        "year": YEAR,
        "labels": {"measured": "computed here from a fetched source", "sourced": "copied from a fetched source",
                   "sourced (recalled)": "a well-known published figure written from memory, not fetched",
                   "guess": "a judgement; the source text says what it rests on"},
        "goods": goods, "nations": nations, "seaEnergy": sea, "places": places, "munitions": munitions,
    }
    check(doc)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1))
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB, {len(places)} places)")


def check(doc) -> None:
    """Every number carries a label and source; shares per nation and flow sum to 1; no negative quantities."""
    labels = set(doc["labels"])

    def walk(x, path):
        if isinstance(x, dict):
            if "value" in x:
                assert x.get("label") in labels and x.get("source"), f"{path}: unlabelled {x}"
                assert x["value"] >= 0 or path.endswith("balanceGap"), f"{path}: negative {x}"
                if "low" in x:
                    assert x["low"] <= x["value"] <= x["high"], f"{path}: value outside range {x}"
            for k, v in x.items():
                walk(v, f"{path}.{k}")
        elif isinstance(x, list):
            for i, v in enumerate(x):
                walk(v, f"{path}[{i}]")
    walk(doc, "goods")
    sums = {}
    for p in doc["places"]:
        sums[(p["owner"], p["role"])] = sums.get((p["owner"], p["role"]), 0) + p["share"]["value"]
        assert p["region"] is not None, f"{p['name']}: no region within 60 km"
    bad = {k: v for k, v in sums.items() if abs(v - 1) > 0.01}
    assert not bad, f"place shares do not sum to 1: {bad}"


if __name__ == "__main__":
    fetch()
    build()
