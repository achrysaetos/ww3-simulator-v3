"""Download every input into data-build/cache. Safe to rerun: existing files are kept."""

import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import quote

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

CACHE = Path(__file__).resolve().parent.parent / "cache"
COUNTRIES = ["CHN", "TWN", "JPN", "KOR", "PRK"]
WORLD_BANK_INDICATORS = [
    "SP.POP.TOTL",        # population
    "NY.GDP.MKTP.CD",     # GDP, current US$
    "NY.GDP.MKTP.KD.ZG",  # real GDP growth, %
    "SP.POP.GROW",        # population growth, %
    "NE.EXP.GNFS.CD",     # exports of goods and services, current US$
    "NE.IMP.GNFS.CD",     # imports of goods and services, current US$
    "MS.MIL.XPND.CD",     # military expenditure, current US$ (SIPRI)
    "MS.MIL.TOTL.P1",     # armed forces personnel (IISS)
    "GC.REV.XGRT.GD.ZS",  # government revenue, % of GDP
    "NV.IND.MANF.ZS",     # manufacturing, % of GDP
    "SP.DYN.CBRT.IN",     # births per 1,000
    "SP.DYN.CDRT.IN",     # deaths per 1,000
    "FP.CPI.TOTL.ZG",     # inflation, %
]
HTTP = requests.Session()
HTTP.mount("https://", HTTPAdapter(max_retries=Retry(total=6, backoff_factor=2, status_forcelist=[429, 500, 502, 503, 504])))
# Wikidata refuses the default requests agent.
HTTP.headers["User-Agent"] = "ww3-simulator-data-build/1.0 (https://github.com/achrysaetos/ww3-simulator-v3)"

WORLD_BANK_ECONOMIES = COUNTRIES + ["USA", "RUS", "EUU", "WLD", "IND", "AUS", "VNM", "PHL", "IDN", "MNG"]
# Age structure is wanted for every owner on the map, including the thin neighbours.
AGE_INDICATORS = [
    "SP.POP.0014.TO.ZS",  # population aged 0-14, % of total
    "SP.POP.65UP.TO.ZS",  # population aged 65 and over, % of total
]
AGE_ECONOMIES = WORLD_BANK_ECONOMIES + ["KAZ", "KGZ", "TJK", "AFG", "PAK", "NPL", "BTN", "MMR", "LAO"]


# UN M49 codes: China, Japan, South Korea, the United States and the European Union.
COMTRADE_REPORTERS = [156, 392, 410, 842, 97]


def download(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"fetch {url}", file=sys.stderr)
    with HTTP.get(url, stream=True, timeout=600) as r:
        r.raise_for_status()
        tmp = dest.with_suffix(dest.suffix + ".part")
        with open(tmp, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
        tmp.rename(dest)


def geoboundaries(iso: str, level: str) -> None:
    meta = HTTP.get(f"https://www.geoboundaries.org/api/current/gbOpen/{iso}/{level}/", timeout=120).json()
    (CACHE / "geoboundaries").mkdir(parents=True, exist_ok=True)
    (CACHE / "geoboundaries" / f"{iso}-{level}.meta.json").write_text(json.dumps(meta, indent=1))
    # The github.com/raw links are refused by the proxy; the same files are served from media.githubusercontent.com.
    url = meta["simplifiedGeometryGeoJSON"].replace(
        "https://github.com/wmgeolab/geoBoundaries/raw/9469f09/",
        "https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/9469f09/",
    )
    download(url, CACHE / "geoboundaries" / f"{iso}-{level}.geojson")


# Wikidata classes for the map's sites in the five deep nations. The OpenStreetMap Overpass API and
# Geofabrik extracts are refused by the proxy, so Wikidata (CC0) stands in for OSM tags.
WIKIDATA_SITES = {"refinery": "Q12353044", "naval_base": "Q1324633", "airbase": "Q695850"}
WIKIDATA_COUNTRIES = "wd:Q148 wd:Q865 wd:Q17 wd:Q884 wd:Q423"


def wikidata_sites(kind: str, cls: str) -> None:
    query = f"""SELECT ?item ?itemLabel ?country ?coord ?ended ?capacity ?capacityUnitLabel WHERE {{
  ?item wdt:P31/wdt:P279* wd:{cls}; wdt:P17 ?country; wdt:P625 ?coord.
  VALUES ?country {{ {WIKIDATA_COUNTRIES} }}
  OPTIONAL {{ ?item wdt:P576|wdt:P3999|wdt:P582 ?ended. }}
  OPTIONAL {{ ?item p:P2197/psv:P2197 [wikibase:quantityAmount ?capacity; wikibase:quantityUnit ?capacityUnit]. }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,zh,ja,ko". }}
}}"""
    download(f"https://query.wikidata.org/sparql?format=json&query={quote(query)}", CACHE / "wikidata" / f"{kind}.json")


def wikipedia(lang: str, title: str) -> Path:
    dest = CACHE / ("wikipedia" if lang == "en" else f"wikipedia-{lang}") / (title.replace(" ", "_").replace("'", "").replace("/", "_") + ".wikitext")
    if not dest.exists():
        time.sleep(2)  # Wikimedia rate-limits bursts from the shared proxy
        download(f"https://{lang}.wikipedia.org/w/index.php?title={quote(title)}&action=raw", dest)
    return dest


# Pages that place the Korean and Taiwanese formations; the Japanese ones are on the JGSDF page.
WIKIPEDIA_FORMATIONS = [
    "Ground Operations Command (South Korea)", "I Corps (South Korea)", "II Corps (South Korea)", "III Corps (South Korea)",
    "VII Corps (South Korea)", "Republic of Korea Marine Corps", "Republic of Korea Army Special Warfare Command",
    "Pyongyang Defense Command", "I Corps (North Korea)", "II Corps (North Korea)", "IV Corps (North Korea)", "V Corps (North Korea)",
    "6th Army Corps (Republic of China)", "8th Army Corps (Republic of China)", "10th Army Corps (Republic of China)",
    "Republic of China Marine Corps",
]
ZH_NUMERALS = ["七十一", "七十二", "七十三", "七十四", "七十五", "七十六", "七十七", "七十八", "七十九", "八十", "八十一", "八十二", "八十三"]


def pla_brigades() -> None:
    """Each PLA group army's zh.wikipedia page, then the page of every brigade it links, for its garrison city."""
    for n in ZH_NUMERALS:
        page = wikipedia("zh", f"中国人民解放军陆军第{n}集团军").read_text()
        for title in sorted(set(re.findall(r"\[\[(中国人民解放军陆军[^\]|]*旅)[|\]]", page))):
            try:
                wikipedia("zh", title)
            except requests.HTTPError as e:
                print(f"skip {title}: {e}", file=sys.stderr)
    from formations import garrison
    places = sorted({g for f in (CACHE / "wikipedia-zh").glob("*旅.wikitext") if (g := garrison(f.read_text()))})
    values = " ".join(f'"{t}"@zh' for t in places)
    query = f"""SELECT ?title ?coord WHERE {{
  VALUES ?title {{ {values} }}
  ?article schema:about ?item; schema:isPartOf <https://zh.wikipedia.org/>; schema:name ?title.
  ?item wdt:P625 ?coord.
}}"""
    download(f"https://query.wikidata.org/sparql?format=json&query={quote(query)}", CACHE / "wikidata" / "pla_garrisons.json")


def main() -> None:
    for iso in COUNTRIES:
        geoboundaries(iso, "ADM2")
        geoboundaries(iso, "ADM1")
        download(
            f"https://data.worldpop.org/GIS/Population/Global_2000_2020_1km/2020/{iso}/{iso.lower()}_ppp_2020_1km_Aggregated.tif",
            CACHE / "worldpop" / f"{iso}.tif",
        )
    download(
        "https://zenodo.org/api/records/18429133/files/rast_gdpTot_1990_2024_5arcmin.tif/content",
        CACHE / "kummu" / "gdpTot_5arcmin.tif",
    )
    for name in ["cultural/ne_10m_roads", "cultural/ne_10m_railroads", "cultural/ne_10m_ports",
                 "cultural/ne_10m_admin_0_countries", "physical/ne_10m_land", "cultural/ne_10m_populated_places_simple",
                 "physical/ne_10m_geography_marine_polys"]:
        download(f"https://naciscdn.org/naturalearth/10m/{name}.zip", CACHE / "naturalearth" / f"{name.split('/')[1]}.zip")
    economies = ";".join(WORLD_BANK_ECONOMIES)
    for ind in WORLD_BANK_INDICATORS:
        download(
            f"https://api.worldbank.org/v2/country/{economies}/indicator/{ind}?format=json&date=2015:2025&per_page=2000",
            CACHE / "worldbank" / f"{ind}.json",
        )
    for ind in AGE_INDICATORS:
        download(
            f"https://api.worldbank.org/v2/country/{';'.join(AGE_ECONOMIES)}/indicator/{ind}?format=json&date=2015:2025&per_page=2000",
            CACHE / "worldbank" / f"{ind}.json",
        )
    download("https://download.geonames.org/export/dump/cities15000.zip", CACHE / "geonames" / "cities15000.zip")
    download("https://msi.nga.mil/api/publications/download?type=view&key=16920959/SFH00000/UpdatedPub150.csv", CACHE / "wpi" / "UpdatedPub150.csv")
    download("https://wri-dataportal-prod.s3.amazonaws.com/manual/global_power_plant_database_v_1_3.zip", CACHE / "wri" / "global_power_plant_database_v_1_3.zip")
    download("https://davidmegginson.github.io/ourairports-data/airports.csv", CACHE / "ourairports" / "airports.csv")
    download("https://davidmegginson.github.io/ourairports-data/runways.csv", CACHE / "ourairports" / "runways.csv")
    for kind, cls in WIKIDATA_SITES.items():
        wikidata_sites(kind, cls)
    wikipedia("en", "List of oil refineries")
    for title in WIKIPEDIA_FORMATIONS:
        try:
            wikipedia("en", title)
        except requests.HTTPError as e:
            print(f"skip {title}: {e}", file=sys.stderr)
    pla_brigades()
    # ETOPO1 relief at 2 arc-minutes over the box, for terrain ruggedness.
    download("https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.nc?altitude%5B(4.0):2:(55.0)%5D%5B(72.0):2:(150.0)%5D",
             CACHE / "etopo" / "etopo180_2min.nc")
    # SIPRI Top 100 arms-producing companies 2023 fact sheet, read by hand for national arms revenue.
    download("https://www.sipri.org/sites/default/files/2024-11/fs_2412_top_100_2023_0.pdf", CACHE / "sipri" / "fs_2412_top_100_2023.pdf")
    download("https://nyc3.digitaloceanspaces.com/owid-public/data/energy/owid-energy-data.csv", CACHE / "owid" / "energy.csv")
    # Goods trade by partner for every economy that reports it among the nations in play (UN Comtrade, 2023).
    for reporter in COMTRADE_REPORTERS:
        download(
            f"https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode={reporter}&period=2023&flowCode=X,M&cmdCode=TOTAL",
            CACHE / "comtrade" / f"{reporter}.json",
        )


if __name__ == "__main__":
    main()
