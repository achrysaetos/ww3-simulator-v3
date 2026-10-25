"""Download every input into data-build/cache. Safe to rerun: existing files are kept."""

import json
import sys
from pathlib import Path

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
                 "cultural/ne_10m_admin_0_countries", "physical/ne_10m_land", "cultural/ne_10m_populated_places_simple"]:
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
