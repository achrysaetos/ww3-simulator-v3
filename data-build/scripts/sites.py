"""Real places on the map: cities, ports, power plants, refineries, airports, naval bases and rail lines
in the five deep nations, each tied to the region it stands in; and a gridded population layer.

Called from build.py, which owns the regions. Writes out/sites.json and out/popgrid.json.
"""

import csv
import io
import json
import math
import re
import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from shapely.geometry import Point
from shapely.ops import unary_union
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "cache"
OUT = ROOT / "out"

ISO2 = {"CN": "CHN", "HK": "CHN", "MO": "CHN", "TW": "TWN", "JP": "JPN", "KR": "KOR", "KP": "PRK"}
WPI_COUNTRY = {"China": "CHN", "Hong Kong": "CHN", "Macau": "CHN", "Taiwan": "TWN", "Japan": "JPN", "Korea, South": "KOR", "Korea, North": "PRK"}
WIKIDATA_COUNTRY = {"Q148": "CHN", "Q865": "TWN", "Q17": "JPN", "Q884": "KOR", "Q423": "PRK"}

CITY_MIN_PEOPLE = 50_000     # guess: keeps about 2,100 cities, every town a player would look for
POWER_MIN_MW = 100.0         # guess: drops rooftop-scale solar and small hydro
SNAP_KM = 25.0               # a coastal site just off its region's simplified outline still belongs to it
SAME_SITE_KM = 3.0           # an airport within this distance of a Wikidata air base is that air base
POP_CELL_DEG = 0.1           # about 10 km cells
POP_MIN_CELL = 50            # cells with fewer people are left out
RAIL_SIMPLIFY_DEG = 0.01

SOURCES = {
    "geonames": {"name": "GeoNames cities15000", "url": "https://download.geonames.org/export/dump/cities15000.zip",
                 "license": "CC BY 4.0", "vintage": "downloaded 2026-10-25", "label": "sourced",
                 "size": "population as GeoNames records it; Chinese entries often count the whole prefecture-level city"},
    "wpi": {"name": "NGA World Port Index (Pub. 150)", "url": "https://msi.nga.mil/Publications/WPI",
            "license": "US government work, public domain", "vintage": "downloaded 2026-10-25", "label": "sourced",
            "size": "harbour size as the WPI rates it (large, medium, small), a physical rating, not cargo throughput"},
    "gppd": {"name": "WRI Global Power Plant Database v1.3.0", "url": "https://datasets.wri.org/dataset/globalpowerplantdatabase",
             "license": "CC BY 4.0", "vintage": "2021 release; capacities mostly 2017-2019", "label": "sourced",
             "size": "installed capacity in MW and primary fuel"},
    "wiki-refineries": {"name": "Wikipedia, List of oil refineries", "url": "https://en.wikipedia.org/wiki/List_of_oil_refineries",
                        "license": "CC BY-SA 4.0", "vintage": "read 2026-10-25", "label": "sourced",
                        "size": "crude capacity in barrels per day; placed at the city the entry names (GeoNames), not the plant gate"},
    "wikidata-refineries": {"name": "Wikidata, instances of oil refinery (Q12353044)", "url": "https://query.wikidata.org/",
                            "license": "CC0", "vintage": "queried 2026-10-25", "label": "sourced", "size": "none"},
    "hand-refineries": {"name": "Large Chinese and North Korean refineries missing from the Wikipedia list", "url": "",
                        "license": "", "vintage": "as recalled, not fetched", "label": "guess",
                        "size": "crude capacity in barrels per day as recalled; placed at the named city"},
    "ourairports": {"name": "OurAirports airports and runways", "url": "https://ourairports.com/data/",
                    "license": "public domain", "vintage": "downloaded 2026-10-25", "label": "sourced",
                    "size": "OurAirports class (large, medium, small) and longest runway in metres; military when the name says air base or a Wikidata air base stands within 3 km"},
    "wikidata-airbases": {"name": "Wikidata, instances of air base (Q695850)", "url": "https://query.wikidata.org/",
                          "license": "CC0", "vintage": "queried 2026-10-25", "label": "sourced",
                          "size": "none; only air bases not already in OurAirports, closed ones left out"},
    "wikidata-naval": {"name": "Wikidata, instances of naval base (Q1324633)", "url": "https://query.wikidata.org/",
                       "license": "CC0", "vintage": "queried 2026-10-25", "label": "sourced", "size": "none"},
    "hand-naval": {"name": "Fleet headquarters and main bases of each navy", "url": "https://en.wikipedia.org/wiki/People%27s_Liberation_Army_Navy",
                   "license": "", "vintage": "as recalled from Wikipedia's pages on each navy, not fetched", "label": "guess",
                   "size": "weight: 3 fleet headquarters, 2 main base, 1 base; coordinates within a few km"},
    "naturalearth-rail": {"name": "Natural Earth 10m railroads", "url": "https://www.naturalearthdata.com/downloads/10m-cultural-vectors/railroads/",
                          "license": "public domain", "vintage": "version 5.x", "label": "sourced",
                          "size": f"lines clipped to each nation and simplified to {RAIL_SIMPLIFY_DEG} degrees"},
}

# The city holding a refinery the Wikipedia list names after a district, company or region (as recalled).
REFINERY_TOWNS = {
    "Jinling": "Nanjing", "WEPEC": "Dalian", "Qilu": "Zibo", "Germu": "Golmud", "Huabei": "Renqiu", "Majiatan": "Shizuishan",
    "Fujian": "Quanzhou", "Mizushima": "Kurashiki", "Marifu": "Iwakuni", "Keihin": "Kawasaki", "Shikoku": "Imabari",
    "Ohita": "Oita", "Hokkaido": "Tomakomai", "Onsan": "Ulsan", "Daesan": "Seosan", "Dalin": "Kaohsiung", "Mailiao": "Douliu",
}
# Not on the Wikipedia list, which says its China section is incomplete. Capacities in barrels per day.
HAND_REFINERIES = [
    ("Zhejiang Petrochemical (Rongsheng)", "CHN", "Zhoushan", 800_000),
    ("Zhenhai Refinery (Sinopec)", "CHN", "Ningbo", 460_000),
    ("Hengli Petrochemical, Changxing Island", "CHN", "Dalian", 400_000),
    ("Shenghong Refinery", "CHN", "Lianyungang", 320_000),
    ("Huizhou Refinery (CNOOC)", "CHN", "Huizhou", 440_000),
    ("Guangdong Petrochemical (PetroChina)", "CHN", "Jieyang", 400_000),
    ("Yulong Petrochemical", "CHN", "Yantai", 400_000),
    ("Shanghai Petrochemical, Jinshan", "CHN", "Shanghai", 280_000),
    ("Gaoqiao Refinery (Sinopec)", "CHN", "Shanghai", 220_000),
    ("Tianjin Refinery (Sinopec)", "CHN", "Tianjin", 250_000),
    ("Yangzi Petrochemical (Sinopec)", "CHN", "Nanjing", 250_000),
    ("Zhanjiang Dongxing and Zhongke (Sinopec)", "CHN", "Zhanjiang", 300_000),
    ("Qingdao Refinery (Sinopec)", "CHN", "Qingdao", 200_000),
    ("Dushanzi Refinery (PetroChina)", "CHN", "Karamay", 200_000),
    ("Hainan Refinery (Sinopec), Yangpu", "CHN", "Danzhou", 200_000),
    ("Sichuan Petrochemical, Pengzhou", "CHN", "Chengdu", 200_000),
    ("Sungri Refinery, Rajin-Sonbong", "PRK", "Rason", 40_000),
    ("Ponghwa Refinery, Paegam", "PRK", "Sinuiju", 30_000),
]

# (name, owner, lon, lat, weight). Weight 3: fleet or theatre navy headquarters; 2: main base; 1: base.
HAND_NAVAL = [
    ("Qingdao, Northern Theatre Navy HQ", "CHN", 120.32, 36.07, 3),
    ("Lushun", "CHN", 121.25, 38.81, 2),
    ("Ningbo, Eastern Theatre Navy HQ", "CHN", 121.55, 29.87, 3),
    ("Zhoushan", "CHN", 122.10, 30.02, 2),
    ("Zhanjiang, Southern Theatre Navy HQ", "CHN", 110.40, 21.20, 3),
    ("Yulin, Sanya", "CHN", 109.55, 18.22, 2),
    ("Shanghai base, Wusong", "CHN", 121.50, 31.38, 1),
    ("Fujian base, Fuzhou", "CHN", 119.43, 26.00, 1),
    ("Xiamen", "CHN", 118.07, 24.48, 1),
    ("Guangzhou base, Huangpu", "CHN", 113.45, 23.08, 1),
    ("Beihai", "CHN", 109.12, 21.47, 1),
    ("Huludao", "CHN", 120.90, 40.70, 1),
    ("Yokosuka, Self-Defense Fleet HQ", "JPN", 139.67, 35.29, 3),
    ("Kure", "JPN", 132.55, 34.24, 2),
    ("Sasebo", "JPN", 129.72, 33.16, 2),
    ("Maizuru", "JPN", 135.38, 35.47, 2),
    ("Ominato", "JPN", 141.15, 41.25, 1),
    ("Busan, ROK Fleet HQ", "KOR", 129.08, 35.10, 3),
    ("Jinhae", "KOR", 128.67, 35.14, 2),
    ("Donghae, 1st Fleet", "KOR", 129.12, 37.49, 2),
    ("Pyeongtaek, 2nd Fleet", "KOR", 126.83, 36.96, 2),
    ("Mokpo, 3rd Fleet", "KOR", 126.38, 34.79, 2),
    ("Jeju naval base, Gangjeong", "KOR", 126.48, 33.23, 1),
    ("Zuoying, Kaohsiung", "TWN", 120.28, 22.70, 3),
    ("Keelung", "TWN", 121.74, 25.15, 2),
    ("Suao", "TWN", 121.87, 24.59, 2),
    ("Magong, Penghu", "TWN", 119.56, 23.55, 1),
    ("Nampo, West Sea Fleet HQ", "PRK", 125.40, 38.73, 3),
    ("Haeju", "PRK", 125.70, 38.03, 1),
    ("Toejo-dong, East Sea Fleet HQ", "PRK", 127.65, 39.86, 3),
    ("Wonsan", "PRK", 127.43, 39.17, 2),
    ("Sinpo and Mayang-do", "PRK", 128.18, 40.03, 2),
    ("Rajin", "PRK", 130.30, 42.25, 1),
]

# Bases run by the United States inside Japan and South Korea. They are drawn, but carry no national air wing.
US_RUN = re.compile(r"kadena|yokota|futenma|iwakuni|misawa|osan|kunsan|humphreys|fleet activities", re.I)
MILITARY_NAME = re.compile(r"air ?base|air force|air station|naval air|military|highway strip|airstrip|\bAB\b|\bAFB\b", re.I)


def _wikidata(kind: str) -> list[dict]:
    rows = json.loads((CACHE / "wikidata" / f"{kind}.json").read_text())["results"]["bindings"]
    items: dict[str, dict] = {}
    for r in rows:
        x = items.setdefault(r["item"]["value"], r)
        if "ended" in r:
            x["ended"] = r["ended"]
    out = []
    for r in items.values():
        if "ended" in r:
            continue
        lon, lat = map(float, re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", r["coord"]["value"]).groups())
        out.append({"name": r["itemLabel"]["value"], "owner": WIKIDATA_COUNTRY[r["country"]["value"].split("/")[-1]], "lon": lon, "lat": lat})
    return out


def _km(a: tuple[float, float], b: tuple[float, float]) -> float:
    dx = (a[0] - b[0]) * math.cos(math.radians((a[1] + b[1]) / 2))
    return 111.2 * math.hypot(dx, a[1] - b[1])


class Gazetteer:
    """GeoNames cities by every name they carry, for placing entries that name only a city."""

    def __init__(self) -> None:
        self.rows = []
        with zipfile.ZipFile(CACHE / "geonames" / "cities15000.zip") as z:
            for line in io.TextIOWrapper(z.open("cities15000.txt"), encoding="utf-8"):
                f = line.rstrip("\n").split("\t")
                if f[8] in ISO2:
                    self.rows.append({"name": f[1], "ascii": f[2], "alt": f[3].split(",") if f[3] else [],
                                      "lat": float(f[4]), "lon": float(f[5]), "code": f[7],
                                      "owner": ISO2[f[8]], "hkmo": f[8] in ("HK", "MO"), "population": int(f[14] or 0)})
        self.by_name: dict[tuple[str, str], dict] = {}
        for r in self.rows:
            for n in {r["name"], r["ascii"], *r["alt"]}:
                key = (r["owner"], n.strip().lower())
                if key not in self.by_name or self.by_name[key]["population"] < r["population"]:
                    self.by_name[key] = r

    def find(self, owner: str, name: str) -> dict | None:
        n = name.strip().lower()
        for cand in (n, re.sub(r"(市|县|區|区|縣|省|自治州|地区)$", "", n), n.split(",")[0].strip(), n + "-si", n + "-gun"):
            hit = self.by_name.get((owner, cand))
            if hit:
                return hit
        return None


def cities(gaz: Gazetteer) -> list[dict]:
    out = []
    for r in gaz.rows:
        if r["population"] < CITY_MIN_PEOPLE:
            continue
        # Hong Kong's and Macau's districts are first-order divisions in GeoNames; only the city itself is a seat.
        seat = {"PPLC": "capital", "PPLA": "province"}.get(r["code"]) if not r["hkmo"] else ("province" if r["code"] == "PPLC" else None)
        out.append({"kind": "city", "name": r["name"], "owner": r["owner"], "lon": r["lon"], "lat": r["lat"], "src": "geonames",
                    "population": r["population"], **({"seat": seat} if seat else {})})
    return out


def ports() -> list[dict]:
    out = []
    for r in csv.DictReader(open(CACHE / "wpi" / "UpdatedPub150.csv", encoding="utf-8-sig")):
        owner = WPI_COUNTRY.get(r["Country Code"])
        size = r["Harbor Size"].strip().lower()
        if owner and size in ("large", "medium", "small"):
            out.append({"kind": "port", "name": r["Main Port Name"], "owner": owner, "lon": float(r["Longitude"]), "lat": float(r["Latitude"]),
                        "src": "wpi", "harbour": size})
    return out


def power_plants() -> list[dict]:
    out = []
    with zipfile.ZipFile(CACHE / "wri" / "global_power_plant_database_v_1_3.zip") as z:
        for r in csv.DictReader(io.TextIOWrapper(z.open("global_power_plant_database.csv"), encoding="utf-8")):
            if r["country"] in ("CHN", "TWN", "JPN", "KOR", "PRK") and float(r["capacity_mw"]) >= POWER_MIN_MW:
                out.append({"kind": "power", "name": r["name"], "owner": r["country"], "lon": float(r["longitude"]), "lat": float(r["latitude"]),
                            "src": "gppd", "mw": round(float(r["capacity_mw"])), "fuel": r["primary_fuel"].lower()})
    return out


def refineries(gaz: Gazetteer) -> tuple[list[dict], list[str]]:
    """The Wikipedia list's entries for the four nations it covers, placed at the first city they name;
    then Wikidata's refineries and the hand list, skipping any within 10 km of one already placed."""
    text = (CACHE / "wikipedia" / "List_of_oil_refineries.wikitext").read_text()
    sections = {"China": "CHN", "Japan": "JPN", "South Korea": "KOR", "Taiwan": "TWN"}
    out, missed = [], []
    for title, owner in sections.items():
        body = re.search(rf"^==={re.escape(title)}===\n(.*?)(?=^==)", text, re.M | re.S).group(1)
        for line in body.splitlines():
            if not line.startswith("*") or re.search(r"closed|ceased|formerly|previously|mothball", line, re.I):
                continue
            line = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", line)
            cap = re.search(r"\{\{cvt\|([\d,]+)\|oilbbl/d\}\}", line)
            plain = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", line).lstrip("* ").strip()
            name = re.split(r"\s*[(,{]", plain)[0].strip()
            places = [m.split("|")[0].split(",")[0] for m in re.findall(r"\[\[([^\]]+)\]\]", line)]
            places += re.findall(r"[A-Z][a-z]+", name)
            places += [city for key, city in REFINERY_TOWNS.items() if key in name]
            hit = next((h for h in (gaz.find(owner, p) for p in places) if h), None)
            if not hit:
                missed.append(f"{owner} {name}")
                continue
            out.append({"kind": "refinery", "name": name, "owner": owner, "lon": hit["lon"], "lat": hit["lat"], "src": "wiki-refineries",
                        **({"bpd": int(cap.group(1).replace(",", ""))} if cap else {})})

    def near(lon: float, lat: float) -> bool:
        return any(_km((lon, lat), (s["lon"], s["lat"])) < 10 for s in out)

    for r in _wikidata("refinery"):
        if not near(r["lon"], r["lat"]):
            out.append({"kind": "refinery", **r, "src": "wikidata-refineries"})
    for name, owner, city, bpd in HAND_REFINERIES:
        hit = gaz.find(owner, city)
        if not hit:
            missed.append(f"{owner} {name} ({city})")
            continue
        out.append({"kind": "refinery", "name": name, "owner": owner, "lon": hit["lon"], "lat": hit["lat"], "src": "hand-refineries", "bpd": bpd})
    return out, missed


def airports() -> list[dict]:
    runway: dict[str, float] = {}
    for r in csv.DictReader(open(CACHE / "ourairports" / "runways.csv", encoding="utf-8")):
        if r["length_ft"] and r["closed"] != "1":
            runway[r["airport_ref"]] = max(runway.get(r["airport_ref"], 0.0), float(r["length_ft"]) * 0.3048)
    bases = _wikidata("airbase")
    out, matched = [], set()
    for r in csv.DictReader(open(CACHE / "ourairports" / "airports.csv", encoding="utf-8")):
        owner = ISO2.get(r["iso_country"])
        if not owner or r["type"] not in ("large_airport", "medium_airport", "small_airport"):
            continue
        at = (float(r["longitude_deg"]), float(r["latitude_deg"]))
        base = next((k for k, b in enumerate(bases) if b["owner"] == owner and _km(at, (b["lon"], b["lat"])) < SAME_SITE_KM), None)
        military = base is not None or bool(MILITARY_NAME.search(r["name"] + " " + r["keywords"]))
        if r["type"] == "small_airport" and not military:
            continue
        if base is not None:
            matched.add(base)
        out.append({"kind": "airport", "name": r["name"], "owner": owner, "lon": at[0], "lat": at[1], "src": "ourairports",
                    "class": r["type"].split("_")[0], "military": military,
                    **({"runwayM": round(runway[r["id"]])} if r["id"] in runway else {}),
                    **({"iata": r["iata_code"]} if r["iata_code"] else {})})
    for k, b in enumerate(bases):
        if k not in matched:
            out.append({"kind": "airport", **b, "src": "wikidata-airbases", "class": "base", "military": True})
    for s in out:
        if US_RUN.search(s["name"]):
            s["operator"] = "USA"
    return out


def naval_bases() -> list[dict]:
    out = [{"kind": "naval_base", "name": n, "owner": o, "lon": lon, "lat": lat, "src": "hand-naval", "weight": w}
           for n, o, lon, lat, w in HAND_NAVAL]
    for r in _wikidata("naval_base"):
        if all(_km((r["lon"], r["lat"]), (s["lon"], s["lat"])) > 8 for s in out):
            out.append({"kind": "naval_base", **r, "src": "wikidata-naval"})
    for s in out:
        if US_RUN.search(s["name"]):
            s["operator"] = "USA"
    return out


def locate(sites: list[dict], regions_wgs: gpd.GeoDataFrame) -> list[dict]:
    """Give each site the land region of its own nation that holds it, or the nearest within SNAP_KM."""
    land = regions_wgs[regions_wgs["kind"] == "land"]
    by_owner = {iso: (STRtree(list(g.geometry)), list(g.index)) for iso, g in land.groupby("owner")}
    kept = []
    for s in sites:
        tree, ids = by_owner[s["owner"]]
        pt = Point(s["lon"], s["lat"])
        hits = [ids[k] for k in tree.query(pt, predicate="within")]
        if not hits:
            k = tree.nearest(pt)
            # Degrees to km along the meridian; east-west degrees are shorter, so this errs towards dropping.
            if regions_wgs.geometry.loc[ids[k]].distance(pt) * 111.2 > SNAP_KM:
                continue
            hits = [ids[k]]
        kept.append({**s, "region": int(hits[0]), "lon": round(s["lon"], 4), "lat": round(s["lat"], 4)})
    return kept


def rails(regions_wgs: gpd.GeoDataFrame) -> list[dict]:
    lines = gpd.read_file(f"zip://{CACHE / 'naturalearth' / 'ne_10m_railroads.zip'}")
    land = regions_wgs[regions_wgs["kind"] == "land"]
    out = []
    for iso, g in land.groupby("owner"):
        area = unary_union(list(g.geometry)).buffer(0.01)
        clipped = lines.clip(area)
        for geom in clipped.geometry.simplify(RAIL_SIMPLIFY_DEG):
            for part in getattr(geom, "geoms", [geom]):
                if part.geom_type != "LineString" or part.length < 0.05:
                    continue
                out.append({"owner": iso, "points": [[round(x, 3), round(y, 3)] for x, y in part.coords]})
    return out


def build(regions_wgs: gpd.GeoDataFrame) -> list[dict]:
    """Write out/sites.json and return the located sites, for placing forces."""
    gaz = Gazetteer()
    refs, missed = refineries(gaz)
    raw = cities(gaz) + ports() + power_plants() + refs + airports() + naval_bases()
    sites = locate(raw, regions_wgs)
    rail = rails(regions_wgs)
    doc = {"date": "2025-01-01", "sources": SOURCES, "sites": sites, "rails": rail,
           "notes": {"region": "id of the land region holding the site in world.json, by point in region on the unsimplified outlines, or the nearest within 25 km",
                     "owner": "the nation whose land the site stands on; operator USA marks bases the United States runs",
                     "unplaced": missed, "dropped": len(raw) - len(sites)}}
    (OUT / "sites.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    counts: dict[str, int] = {}
    for s in sites:
        counts[s["kind"]] = counts.get(s["kind"], 0) + 1
    print(f"sites {counts}; rails {len(rail)}; dropped {len(raw) - len(sites)}; refineries unplaced {missed}")
    return sites


def popgrid(totals: dict[str, float]) -> None:
    """WorldPop 2020 1 km people summed into POP_CELL_DEG cells over the deep nations, each nation scaled
    to its snapshot total, so the dots on the map add up to the regions' people."""
    x0, y0 = 72.0, 4.0
    nx = int(round((150.0 - x0) / POP_CELL_DEG))
    grid: dict[int, float] = {}
    for iso, total in totals.items():
        with rasterio.open(CACHE / "worldpop" / f"{iso}.tif") as src:
            a = src.read(1).astype("float64")
            if src.nodata is not None:
                a[a == src.nodata] = 0
            a[~np.isfinite(a) | (a < 0)] = 0
            t = src.transform
        rows, cols = np.nonzero(a)
        vals = a[rows, cols]
        lon = t.c + (cols + 0.5) * t.a
        lat = t.f + (rows + 0.5) * t.e
        ci = np.floor((lon - x0) / POP_CELL_DEG).astype(np.int64)
        cj = np.floor((lat - y0) / POP_CELL_DEG).astype(np.int64)
        key = cj * nx + ci
        sums = np.bincount(key - key.min(), weights=vals)
        scale = total / vals.sum()
        for k in np.nonzero(sums)[0]:
            kk = int(k + key.min())
            grid[kk] = grid.get(kk, 0.0) + float(sums[k]) * scale
    keys = sorted(k for k, v in grid.items() if v >= POP_MIN_CELL)
    kept = sum(grid[k] for k in keys)
    doc = {
        "source": "WorldPop Global_2000_2020_1km, people per pixel, unconstrained, 2020 (https://www.worldpop.org), CC BY 4.0",
        "vintage": "2020 grid, each nation scaled to its 2024 total in world.json (World Bank SP.POP.TOTL; Taiwan from its Ministry of the Interior)",
        "label": "measured",
        "cellDeg": POP_CELL_DEG, "originLon": x0, "originLat": y0, "columns": nx,
        "note": f"cell index = row * columns + column, from the south-west corner; people per cell rounded to 10; cells under {POP_MIN_CELL} people left out ({sum(grid.values()) - kept:,.0f} people)",
        "cells": keys,
        "people": [int(round(grid[k], -1)) for k in keys],
    }
    (OUT / "popgrid.json").write_text(json.dumps(doc, separators=(",", ":")))
    print(f"popgrid {len(keys)} cells, {kept:,.0f} people")
