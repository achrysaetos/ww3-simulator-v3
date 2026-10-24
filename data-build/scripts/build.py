"""Build the East Asia world snapshot from the cached inputs.

Writes out/world.json (facts per region, link and owner, each labelled) and out/geometry.json
(simplified outlines for the map). Rerun after scripts/fetch.py.
"""

import datetime
import json
import math
import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
from rasterio.mask import mask
from shapely.geometry import box, mapping
from shapely.ops import unary_union
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "cache"
OUT = ROOT / "out"

DEEP = {"CHN": "China", "TWN": "Taiwan", "JPN": "Japan", "KOR": "South Korea", "PRK": "North Korea"}
# Neighbouring countries enter as one outside region each, owned by a thin power.
OUTSIDE = {
    "RUS": "Russia", "MNG": "Mongolia", "KAZ": "Kazakhstan", "KGZ": "Kyrgyzstan", "TJK": "Tajikistan",
    "AFG": "Afghanistan", "PAK": "Pakistan", "IND": "India", "NPL": "Nepal", "BTN": "Bhutan",
    "MMR": "Myanmar", "LAO": "Laos", "VNM": "Vietnam", "PHL": "Philippines",
}
# Thin powers with no land in the box reach East Asia by sea.
OVERSEAS = {"USA": "United States", "EUU": "Europe", "WLD": "Rest of world"}
BBOX = (72.0, 4.0, 150.0, 55.0)
EQUAL_AREA = "+proj=laea +lat_0=35 +lon_0=115 +datum=WGS84 +units=m"
MIN_REGION_KM2 = 4000.0  # guess: about 63 km across, inside the agreed 20 to 150 km band
SEA_CELL_DEG = 1.5       # guess: sea zones about 150 km across
SNAP_YEAR = 2024         # latest year every World Bank series below has


def read_zip(name: str) -> gpd.GeoDataFrame:
    return gpd.read_file(f"zip://{CACHE / 'naturalearth' / name}.zip")


def world_bank(indicator: str) -> dict[str, tuple[int, float]]:
    """Latest non-null value per economy at or before SNAP_YEAR."""
    rows = json.loads((CACHE / "worldbank" / f"{indicator}.json").read_text())[1]
    best: dict[str, tuple[int, float]] = {}
    for r in rows:
        if r["value"] is None or int(r["date"]) > SNAP_YEAR:
            continue
        iso, year = r["countryiso3code"], int(r["date"])
        if iso not in best or year > best[iso][0]:
            best[iso] = (year, float(r["value"]))
    return best


def districts() -> gpd.GeoDataFrame:
    frames = []
    for iso in DEEP:
        adm2 = gpd.read_file(CACHE / "geoboundaries" / f"{iso}-ADM2.geojson")[["shapeName", "geometry"]]
        adm1 = gpd.read_file(CACHE / "geoboundaries" / f"{iso}-ADM1.geojson")[["shapeName", "geometry"]]
        adm2 = adm2.rename(columns={"shapeName": "name"})
        adm1 = adm1.rename(columns={"shapeName": "province"})
        pts = adm2.copy()
        pts["geometry"] = adm2.geometry.representative_point()
        joined = gpd.sjoin(pts, adm1, how="left", predicate="within")
        adm2["province"] = joined["province"].values
        adm2["province"] = adm2["province"].fillna(adm2["name"])
        adm2["owner"] = iso
        frames.append(adm2)
    g = pd.concat(frames, ignore_index=True)
    # China's county layer also draws Taiwan as a Chinese province. The game follows who governs
    # the land today, so those counties are dropped in favour of Taiwan's own districts.
    taiwan = unary_union(list(g[g["owner"] == "TWN"].geometry)).buffer(0)
    claimed = (g["owner"] == "CHN") & g.geometry.representative_point().within(taiwan.buffer(0.05))
    g = g[~claimed].reset_index(drop=True)
    g = gpd.GeoDataFrame(g, geometry="geometry", crs="EPSG:4326").to_crs(EQUAL_AREA)
    g["geometry"] = g.geometry.buffer(0)
    return g


def merge_small(g: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Greedily merge districts under MIN_REGION_KM2 into the same-province neighbour sharing the longest border."""
    parts = [{"names": [r.name], "province": r.province, "owner": r.owner, "geom": r.geometry} for r in g.itertuples()]
    alive = set(range(len(parts)))
    while True:
        small = sorted((i for i in alive if parts[i]["geom"].area / 1e6 < MIN_REGION_KM2), key=lambda i: parts[i]["geom"].area)
        if not small:
            break
        geoms = [parts[i]["geom"] for i in sorted(alive)]
        ids = sorted(alive)
        tree = STRtree(geoms)
        merged_any = False
        used: set[int] = set()
        for i in small:
            if i in used or i not in alive:
                continue
            gi = parts[i]["geom"]
            best, best_len = None, 0.0
            for k in tree.query(gi.buffer(50)):
                j = ids[k]
                if j == i or j in used or j not in alive:
                    continue
                if parts[j]["province"] != parts[i]["province"]:
                    continue
                shared = gi.buffer(50).intersection(parts[j]["geom"].boundary).length
                if shared > best_len:
                    best, best_len = j, shared
            if best is None:
                # An island with no neighbour in its province joins the nearest same-province region within 150 km.
                near = [ids[k] for k in tree.query(gi.buffer(150_000))]
                near = [j for j in near if j != i and j not in used and j in alive and parts[j]["province"] == parts[i]["province"]]
                if not near:
                    continue
                best = min(near, key=lambda j: gi.distance(parts[j]["geom"]))
            parts[best]["geom"] = unary_union([parts[best]["geom"], gi]).buffer(0)
            parts[best]["names"] += parts[i]["names"]
            alive.discard(i)
            used.add(best)
            merged_any = True
        if not merged_any:
            break
    rows = []
    for i in sorted(alive):
        p = parts[i]
        names = p["names"]
        rows.append({
            "name": names[0],
            "province": p["province"], "owner": p["owner"], "districts": len(names), "geometry": p["geom"],
        })
    return gpd.GeoDataFrame(rows, geometry="geometry", crs=EQUAL_AREA)


def name_after_cities(g: gpd.GeoDataFrame) -> None:
    """A merged region takes the name of the largest Natural Earth city inside it."""
    cities = read_zip("ne_10m_populated_places_simple").to_crs(EQUAL_AREA)
    tree = STRtree(list(cities.geometry))
    for i, geom in enumerate(g.geometry):
        current = g.iat[i, g.columns.get_loc("name")]
        if not isinstance(current, str) or "?" in current:
            g.iat[i, g.columns.get_loc("name")] = g.iat[i, g.columns.get_loc("province")]
        inside = [int(k) for k in tree.query(geom) if geom.contains(cities.geometry.iloc[int(k)])]
        if inside:
            best = max(inside, key=lambda k: cities.iloc[k]["pop_max"])
            g.iat[i, g.columns.get_loc("name")] = cities.iloc[best]["name"]


def outside_regions() -> gpd.GeoDataFrame:
    countries = read_zip("ne_10m_admin_0_countries")
    countries = countries[countries["ADM0_A3"].isin(OUTSIDE)]
    clip = box(*BBOX)
    rows = []
    for r in countries.itertuples():
        geom = r.geometry.intersection(clip)
        if geom.is_empty:
            continue
        rows.append({"name": OUTSIDE[r.ADM0_A3], "province": OUTSIDE[r.ADM0_A3], "owner": r.ADM0_A3, "districts": 0, "geometry": geom})
    return gpd.GeoDataFrame(rows, geometry="geometry", crs="EPSG:4326").to_crs(EQUAL_AREA)


def sea_zones(land_regions: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    land = read_zip("ne_10m_land").clip(box(*BBOX)).to_crs(EQUAL_AREA)
    land_union = unary_union(list(land.geometry) + list(land_regions.geometry)).buffer(0)
    rows = []
    x0, y0, x1, y1 = 100.0, 4.0, 150.0, 47.0  # guess: the seas around East Asia, west of 150 E
    lat = y0
    while lat < y1:
        lon = x0
        while lon < x1:
            cell = gpd.GeoSeries([box(lon, lat, lon + SEA_CELL_DEG, lat + SEA_CELL_DEG)], crs="EPSG:4326").to_crs(EQUAL_AREA).iloc[0]
            water = cell.difference(land_union)
            if water.area / 1e6 > 2000:
                rows.append({"name": f"Sea {lat + SEA_CELL_DEG / 2:.1f}N {lon + SEA_CELL_DEG / 2:.1f}E", "province": "sea",
                             "owner": "", "districts": 0, "geometry": water})
            lon += SEA_CELL_DEG
        lat += SEA_CELL_DEG
    return gpd.GeoDataFrame(rows, geometry="geometry", crs=EQUAL_AREA)


def zonal_sum(raster: Path, geoms_wgs84: list, band: int = 1) -> list[float]:
    out = []
    with rasterio.open(raster) as src:
        nodata = src.nodata
        for geom in geoms_wgs84:
            try:
                data, _ = mask(src, [mapping(geom)], crop=True, indexes=band, filled=True, nodata=np.nan if nodata is None or np.isnan(nodata) else nodata)
            except ValueError:
                out.append(0.0)
                continue
            data = data.astype("float64")
            if nodata is not None and not np.isnan(nodata):
                data[data == nodata] = np.nan
            out.append(float(np.nansum(data)))
    return out


def links(regions: gpd.GeoDataFrame) -> list[dict]:
    roads = read_zip("ne_10m_roads").clip(box(*BBOX)).to_crs(EQUAL_AREA)
    rails = read_zip("ne_10m_railroads").clip(box(*BBOX)).to_crs(EQUAL_AREA)
    road_tree, rail_tree = STRtree(list(roads.geometry)), STRtree(list(rails.geometry))
    geoms = list(regions.geometry)
    tree = STRtree(geoms)
    out = []
    for i, gi in enumerate(geoms):
        grown = gi.buffer(3000)  # 3 km: simplified outlines leave small gaps between neighbours
        for j in tree.query(grown):
            j = int(j)
            if j <= i:
                continue
            border = grown.intersection(geoms[j].buffer(3000))
            if border.is_empty or border.area < 1e6:
                continue
            ki, kj = regions.iloc[i]["kind"], regions.iloc[j]["kind"]
            kind = "sea" if ki == "sea" and kj == "sea" else "coast" if "sea" in (ki, kj) else "land"
            border_km = border.area / 6000.0 / 1000.0  # strip area / strip width
            crossing = {"roads": 0, "rails": 0}
            if kind == "land":
                crossing["roads"] = sum(1 for k in road_tree.query(border) if roads.geometry.iloc[int(k)].intersects(border))
                crossing["rails"] = sum(1 for k in rail_tree.query(border) if rails.geometry.iloc[int(k)].intersects(border))
            out.append({"a": i, "b": j, "kind": kind, "borderKm": round(border_km, 1), **crossing})
    return out


def border_lines(regions: gpd.GeoDataFrame, link_rows: list[dict]) -> list[dict]:
    """The drawn line between two land neighbours, so the map can mark frontiers exactly."""
    geoms = list(regions.geometry)
    rows, lines = [], []
    for k, l in enumerate(link_rows):
        if l["kind"] != "land":
            continue
        line = geoms[l["a"]].boundary.intersection(geoms[l["b"]].buffer(3000))
        if line.is_empty:
            continue
        rows.append(k)
        lines.append(line)
    wgs = gpd.GeoSeries(lines, crs=EQUAL_AREA).to_crs("EPSG:4326").simplify(0.02)
    return [{"link": k, "geometry": mapping(g)} for k, g in zip(rows, wgs) if not g.is_empty]


def ports(regions: gpd.GeoDataFrame) -> list[int]:
    p = read_zip("ne_10m_ports").to_crs(EQUAL_AREA)
    counts = [0] * len(regions)
    tree = STRtree(list(regions.geometry))
    for pt in p.geometry:
        for k in tree.query(pt.buffer(5000)):
            if regions.geometry.iloc[int(k)].distance(pt) < 5000 and regions.iloc[int(k)]["kind"] == "land":
                counts[int(k)] += 1
                break
    return counts


def owners() -> list[dict]:
    series = {
        "population": ("SP.POP.TOTL", "people"),
        "gdpUsd": ("NY.GDP.MKTP.CD", "US$"),
        "gdpGrowthPct": ("NY.GDP.MKTP.KD.ZG", "%"),
        "popGrowthPct": ("SP.POP.GROW", "%"),
        "exportsUsd": ("NE.EXP.GNFS.CD", "US$"),
        "importsUsd": ("NE.IMP.GNFS.CD", "US$"),
        "militaryUsd": ("MS.MIL.XPND.CD", "US$"),
        "armedForces": ("MS.MIL.TOTL.P1", "people"),
        "revenuePctGdp": ("GC.REV.XGRT.GD.ZS", "%"),
        "manufacturingPctGdp": ("NV.IND.MANF.ZS", "%"),
        "birthsPer1000": ("SP.DYN.CBRT.IN", "per 1,000"),
        "deathsPer1000": ("SP.DYN.CDRT.IN", "per 1,000"),
        "inflationPct": ("FP.CPI.TOTL.ZG", "%"),
    }
    loaded = {}
    for key, (ind, _) in series.items():
        path = CACHE / "worldbank" / f"{ind}.json"
        loaded[key] = world_bank(ind) if path.exists() else {}
    out = []
    every = {**DEEP, **OUTSIDE, **OVERSEAS}
    for iso, name in every.items():
        facts = {}
        for key, (ind, unit) in series.items():
            if iso in loaded[key]:
                year, value = loaded[key][iso]
                facts[key] = {"value": value, "unit": unit, "label": "sourced", "source": f"World Bank {ind} {year}"}
        depth = "deep" if iso in DEEP else "thin"
        out.append({"id": iso, "name": name, "depth": depth, "facts": facts})
    # The World Bank publishes no series for Taiwan; these figures are quoted from Taiwan's own statistics.
    twn = next(o for o in out if o["id"] == "TWN")
    twn["facts"].update({
        "population": {"value": 23_400_000, "unit": "people", "label": "sourced", "source": "Taiwan Ministry of the Interior, end of 2024"},
        "gdpUsd": {"value": 7.95e11, "unit": "US$", "label": "sourced", "source": "Taiwan DGBAS national accounts 2024"},
        "gdpGrowthPct": {"value": 4.6, "unit": "%", "label": "sourced", "source": "Taiwan DGBAS national accounts 2024"},
        "militaryUsd": {"value": 1.9e10, "unit": "US$", "label": "sourced", "source": "Taiwan 2024 defence budget, about NT$607 billion"},
        "armedForces": {"value": 215_000, "unit": "people", "label": "sourced", "source": "IISS Military Balance as reported on Wikipedia, active personnel"},
        "birthsPer1000": {"value": 5.8, "unit": "per 1,000", "label": "sourced", "source": "Taiwan Ministry of the Interior, 2024 births about 135,000"},
        "deathsPer1000": {"value": 8.6, "unit": "per 1,000", "label": "sourced", "source": "Taiwan Ministry of the Interior, 2024 deaths about 201,000"},
        "exportsUsd": {"value": 5.0e11, "unit": "US$", "label": "sourced", "source": "Taiwan Ministry of Finance, 2024 merchandise and service exports, rounded"},
        "revenuePctGdp": {"value": 12.0, "unit": "%", "label": "guess", "source": "central government revenue is low by OECD standards"},
    })
    # The World Bank publishes no GDP for North Korea.
    prk = next(o for o in out if o["id"] == "PRK")
    prk["facts"].setdefault("gdpUsd", {"value": 3.1e10, "unit": "US$", "label": "sourced", "source": "Bank of Korea estimate of North Korea's 2023 nominal GNI, 40.2 trillion won"})
    prk["facts"].setdefault("gdpGrowthPct", {"value": 3.1, "unit": "%", "label": "sourced", "source": "Bank of Korea estimate of North Korea's 2023 growth"})
    prk["facts"].setdefault("militaryUsd", {"value": 4.0e9, "unit": "US$", "label": "guess", "source": "order of magnitude from US State Department WMEAT estimates"})
    # Trained reservists a nation can call up, for the nations modelled whole.
    for o in out:
        if o["id"] in RESERVISTS:
            o["facts"]["reservists"] = {"value": RESERVISTS[o["id"]], "unit": "people", "label": "sourced",
                                        "source": "IISS Military Balance as reported on Wikipedia's list of countries by military personnel, reserve personnel (read 2026-10-24)"}
        if o["id"] in ELECTIONS:
            when, term, source = ELECTIONS[o["id"]]
            day = (datetime.date.fromisoformat(when) - datetime.date(2025, 1, 1)).days
            o["facts"]["nextElectionDay"] = {"value": day, "unit": "days after 1 January 2025", "label": "guess" if o["id"] == "TWN" else "sourced", "source": f"{when}: {source}"}
            o["facts"]["electionTermYears"] = {"value": term, "unit": "years", "label": "sourced", "source": source}
        if o["id"] in IMAGING_SATELLITES:
            o["facts"]["imagingSatellites"] = {"value": 1, "unit": "yes", "label": "sourced", "source": IMAGING_SATELLITES[o["id"]]}
    return out


CAPITALS = {"CHN": "Beijing", "TWN": "Taipei", "JPN": "Tokyo", "KOR": "Seoul", "PRK": "Pyongyang"}

RESERVISTS = {"CHN": 510_000, "TWN": 1_657_000, "JPN": 55_900, "KOR": 3_100_000, "PRK": 600_000}

# The next national election that decides who governs, as scheduled on 1 January 2025, and the term.
ELECTIONS = {
    "JPN": ("2025-07-20", 3, "House of Councillors election, half the chamber every three years (Ministry of Internal Affairs); the lower house names the prime minister, but a ruling party routed in the upper house replaces its leader, so it stands in for the vote that decides who governs"),
    "KOR": ("2027-03-03", 5, "presidential election, single five-year term (Public Official Election Act); President Yoon had been impeached on 14 December 2024 and his removal was pending"),
    "TWN": ("2028-01-15", 4, "presidential and legislative elections, four-year terms; the Central Election Commission had not yet fixed the January 2028 day (guess for the day)"),
}

# Nations that ran their own military or government imaging satellites on 1 January 2025. North
# Korea's Malligyong-1 (November 2023) is left out: South Korea's military judged it was not working.
IMAGING_SATELLITES = {
    "USA": "UCS Satellite Database (2023): NRO KH-11 and radar constellations",
    "CHN": "UCS Satellite Database (2023): Yaogan series, over 100 satellites",
    "RUS": "UCS Satellite Database (2023): Persona, Bars-M and Kondor-FKA",
    "JPN": "UCS Satellite Database (2023): Information Gathering Satellites (IGS)",
    "KOR": "Korea's 425 Project: three military reconnaissance satellites launched by December 2024",
    "IND": "UCS Satellite Database (2023): Cartosat and RISAT series",
    "EUU": "UCS Satellite Database (2023): France CSO, Germany SARah, Italy COSMO-SkyMed",
    "PAK": "UCS Satellite Database (2023): PRSS-1 (2018)",
}


# UN M49 codes for the nations in play; the European Union is the sum of its members.
M49 = {"CHN": [156], "TWN": [490], "JPN": [392], "KOR": [410], "PRK": [408], "USA": [842], "RUS": [643],
       "MNG": [496], "KAZ": [398], "KGZ": [417], "TJK": [762], "AFG": [4], "PAK": [586], "IND": [699],
       "NPL": [524], "BTN": [64], "MMR": [104], "LAO": [418], "VNM": [704], "PHL": [608],
       "EUU": [40, 56, 100, 191, 196, 203, 208, 233, 246, 251, 276, 300, 348, 372, 381, 428, 440, 442, 470, 528,
               616, 620, 642, 703, 705, 724, 752]}
COMTRADE_REPORTER = {"CHN": 156, "JPN": 392, "KOR": 410, "USA": 842, "EUU": 97}
# Taiwan does not report to UN Comtrade. Partners' reported imports from it are valued with freight and
# re-exports and overstate its exposure, so its own customs shares are used, as recalled (not fetched),
# with Hong Kong counted as China since a war or embargo with China cuts both.
TWN_EXPORT_SHARES_2023 = {"CHN": 0.352, "USA": 0.176, "JPN": 0.072, "KOR": 0.046, "EUU": 0.085}


def comtrade(reporter: int) -> dict[tuple[str, int], float]:
    """Total goods trade in 2023 by (flow, partner code), from one reporter."""
    rows = json.loads((CACHE / "comtrade" / f"{reporter}.json").read_text())["data"]
    out: dict[tuple[str, int], float] = {}
    for r in rows:
        if r["partner2Code"] == 0 and r["customsCode"] == "C00" and r["motCode"] == 0:
            out[(r["flowCode"], r["partnerCode"])] = out.get((r["flowCode"], r["partnerCode"]), 0.0) + float(r["primaryValue"])
    return out


def trade_rows() -> list[dict]:
    """Each deep nation's goods exports by partner, as a share of all its goods exports."""
    data = {iso: comtrade(code) for iso, code in COMTRADE_REPORTER.items()}
    rows = []
    for a in DEEP:
        shares: dict[str, tuple[float, str]] = {}
        if a in data:
            world = data[a][("X", 0)]
            for b, codes in M49.items():
                if b != a:
                    shares[b] = (sum(data[a].get(("X", c), 0.0) for c in codes) / world, f"UN Comtrade 2023, {a}'s reported exports")
        elif a == "TWN":
            for b, share in TWN_EXPORT_SHARES_2023.items():
                shares[b] = (share, "Taiwan Ministry of Finance 2023 export shares, recalled; China includes Hong Kong")
        else:
            # Mirror: what the reporters say they bought from North Korea, over the sum of those imports.
            # Russia does not report, so its share is missing and China's is overstated.
            bought = {b: sum(data[b].get(("M", c), 0.0) for c in M49[a]) for b in data}
            world = sum(bought.values())
            for b, usd in bought.items():
                shares[b] = (usd / world, f"UN Comtrade 2023, {b}'s reported imports from {a}, over the sum of those imports")
        label = "sourced" if a in data else "guess"
        for b, (share, source) in shares.items():
            if share >= 0.001:
                rows.append({"a": a, "b": b, "share": round(share, 4), "label": label, "source": source})
    return rows


# Standing ties between nations at the snapshot date. Allies fight for each other; partners arm each other short of that.
TIES = [
    {"a": "USA", "b": "JPN", "kind": "ally", "label": "sourced", "source": "US-Japan Treaty of Mutual Cooperation and Security, 1960"},
    {"a": "USA", "b": "KOR", "kind": "ally", "label": "sourced", "source": "US-ROK Mutual Defense Treaty, 1953"},
    {"a": "CHN", "b": "PRK", "kind": "ally", "label": "sourced", "source": "Sino-North Korean Treaty of Friendship, 1961"},
    {"a": "RUS", "b": "PRK", "kind": "ally", "label": "sourced", "source": "Russia-DPRK Comprehensive Strategic Partnership Treaty, 2024"},
    {"a": "USA", "b": "TWN", "kind": "partner", "label": "sourced", "source": "Taiwan Relations Act, 1979"},
]


# Hand-entered national facts. Each carries its label and where the number comes from.
def fact(value, unit, label, source):
    return {"value": value, "unit": unit, "label": label, "source": source}


FOOD_SELF_SUFFICIENCY = {
    "CHN": fact(0.90, "share of calories", "guess", "China grows most of its grain but imports most of its soybeans"),
    "TWN": fact(0.31, "share of calories", "sourced", "Taiwan Ministry of Agriculture, 2023 calorie self-sufficiency about 31%"),
    "JPN": fact(0.38, "share of calories", "sourced", "Japan MAFF, FY2023 calorie self-sufficiency 38%"),
    "KOR": fact(0.33, "share of calories", "guess", "Korean calorie self-sufficiency is reported in the low to mid 30s"),
    "PRK": fact(0.85, "share of calories", "guess", "chronic shortfall covered by imports and aid"),
}
FOOD_STOCK_DAYS = {
    "CHN": fact(365, "days", "guess", "China states its grain reserves cover more than a year"),
    "TWN": fact(90, "days", "guess", "rice and grain reserves of a few months"),
    "JPN": fact(60, "days", "guess", "about 1 million tonnes of reserve rice plus commercial stocks"),
    "KOR": fact(60, "days", "guess", "government and commercial grain stocks"),
    "PRK": fact(30, "days", "guess", "thin reserves"),
}
ENERGY_STOCK_DAYS = {
    "CHN": fact(60, "days", "guess", "oil reserves of about 100 days but most energy is coal held for weeks"),
    "TWN": fact(40, "days", "guess", "oil stocks of about 90 days but LNG of about 11 days"),
    "JPN": fact(120, "days", "guess", "oil reserves of about 240 days; gas and coal for weeks"),
    "KOR": fact(90, "days", "guess", "oil reserves of about 200 days; gas and coal for weeks"),
    "PRK": fact(30, "days", "guess", "thin reserves"),
}
NON_FOSSIL_PRIMARY_FACTOR = 2.6  # guess: OWID's substitution method counts a TWh of clean electricity as about 2.6 TWh of primary energy
# guess: army, navy and air force personnel rounded from the IISS Military Balance 2024 as
# recalled, not checked against the book; used only as shares of each nation's sourced total.
SERVICES = {
    "CHN": {"troops": 965_000, "ships": 252_000, "planes": 403_000},
    "TWN": {"troops": 94_000, "ships": 40_000, "planes": 35_000},
    "JPN": {"troops": 150_000, "ships": 45_000, "planes": 47_000},
    "KOR": {"troops": 365_000, "ships": 70_000, "planes": 65_000},
    "PRK": {"troops": 1_100_000, "ships": 60_000, "planes": 110_000},
}
QUALITY = {  # guess: combat value per person relative to China, from training, kit and spending per soldier
    "CHN": 1.0, "TWN": 1.0, "JPN": 1.3, "KOR": 1.2, "PRK": 0.4, "USA": 1.6, "RUS": 0.8,
}
FLEETS = 4  # guess: a navy's ships are split between its four biggest ports in different provinces

US_BASES = [  # sourced: US Department of Defense personnel reports, 2024, rounded
    {"name": "Okinawa", "lon": 127.7, "lat": 26.3, "troops": 18000, "ships": 2000, "planes": 9000},
    {"name": "Yokosuka and Kanto", "lon": 139.6, "lat": 35.4, "troops": 2000, "ships": 12000, "planes": 7000},
    {"name": "Iwakuni and Sasebo", "lon": 130.0, "lat": 33.5, "troops": 1000, "ships": 3000, "planes": 3000},
    {"name": "Pyeongtaek and Osan", "lon": 127.0, "lat": 37.0, "troops": 20000, "ships": 500, "planes": 8000},
]


def energy_facts() -> dict[str, dict]:
    import csv
    rows = list(csv.DictReader(open(CACHE / "owid" / "energy.csv")))
    out = {}
    for iso in DEEP:
        have = [r for r in rows if r["iso_code"] == iso and r["primary_energy_consumption"]]
        r = have[-1]
        num = lambda k: float(r[k]) if r.get(k) else 0.0
        use = num("primary_energy_consumption")
        domestic = num("oil_production") + num("gas_production") + num("coal_production") + \
            NON_FOSSIL_PRIMARY_FACTOR * (num("nuclear_electricity") + num("renewables_electricity"))
        src = f"Our World in Data energy dataset, {r['year']}"
        out[iso] = {
            "energyUseTWh": fact(use, "TWh per year", "sourced", src),
            "energyDomesticTWh": fact(domestic, "TWh per year", "measured", src + ", fossil production plus clean electricity times 2.6"),
        }
    out["PRK"]["energyDomesticTWh"] = fact(out["PRK"]["energyUseTWh"]["value"] * 0.9, "TWh per year", "guess", "mostly domestic coal and hydro")
    return out


def force_rows(regions: gpd.GeoDataFrame, wgs: gpd.GeoDataFrame, owner_rows: list[dict], people: list[float], port_counts: list[int], coastal: set[int]) -> list[dict]:
    """Station each deep owner's armed forces: troops in every region, weighted by the square root
    of its people, since every city has its garrison and its reserve units; air wings at one base per
    province in its most populous region, weighted by the square root of the province's people;
    fleets at its biggest ports."""
    by_owner = {o["id"]: o for o in owner_rows}
    rows = []
    for iso in DEEP:
        total = by_owner[iso]["facts"]["armedForces"]["value"]
        idx = [i for i in range(len(regions)) if regions.iloc[i]["owner"] == iso and regions.iloc[i]["kind"] == "land"]
        provinces: dict[str, list[int]] = {}
        for i in idx:
            provinces.setdefault(regions.iloc[i]["province"], []).append(i)
        garrisons = {max(members, key=lambda k: people[k]): math.sqrt(sum(max(people[k], 0.0) for k in members)) for members in provinces.values()}
        wsum = sum(garrisons.values())
        towns = {i: math.sqrt(max(people[i], 0.0)) for i in idx}
        tsum = sum(towns.values())
        split = {k: v / sum(SERVICES[iso].values()) for k, v in SERVICES[iso].items()}
        harbours = [i for i in idx if port_counts[i] > 0 and i in coastal] or [i for i in idx if i in coastal]
        ports_by_people = sorted(harbours, key=lambda k: -people[k])
        fleets: list[int] = []
        for i in ports_by_people:
            if len(fleets) == FLEETS and fleets:
                break
            if all(regions.iloc[i]["province"] != regions.iloc[f]["province"] for f in fleets):
                fleets.append(i)
        fleets = fleets or idx[:1]
        for i in sorted(set(garrisons) | set(fleets) | {k for k, v in towns.items() if v > 0}):
            w = garrisons.get(i, 0.0)
            rows.append({"owner": iso, "region": i,
                         "troops": round(total * split["troops"] * towns.get(i, 0.0) / tsum),
                         "planes": round(total * split["planes"] * w / wsum),
                         "ships": round(total * split["ships"] / len(fleets)) if i in fleets else 0})
    for base in US_BASES:
        pt = gpd.GeoSeries.from_xy([base["lon"]], [base["lat"]], crs="EPSG:4326").iloc[0]
        land_idx = [i for i in range(len(wgs)) if regions.iloc[i]["kind"] == "land"]
        i = min(land_idx, key=lambda k: wgs.geometry.iloc[k].distance(pt))
        rows.append({"owner": "USA", "region": i, "troops": base["troops"], "ships": base["ships"], "planes": base["planes"], "base": base["name"]})
    rus = [i for i in range(len(regions)) if regions.iloc[i]["owner"] == "RUS"]
    if rus:
        rows.append({"owner": "RUS", "region": rus[0], "troops": 80000, "ships": 15000, "planes": 20000,
                     "base": "Eastern Military District in the box (guess)"})
    return rows


def main() -> None:
    OUT.mkdir(exist_ok=True)
    land = merge_small(districts())
    name_after_cities(land)
    land["kind"] = "land"
    outside = outside_regions()
    outside["kind"] = "outside"
    sea = sea_zones(pd.concat([land, outside]))
    sea["kind"] = "sea"
    regions = gpd.GeoDataFrame(pd.concat([land, outside, sea], ignore_index=True), geometry="geometry", crs=EQUAL_AREA)
    regions["areaKm2"] = regions.geometry.area / 1e6
    wgs = regions.to_crs("EPSG:4326")

    pop_raw = [0.0] * len(regions)
    for iso in DEEP:
        idx = [i for i in range(len(regions)) if regions.iloc[i]["owner"] == iso and regions.iloc[i]["kind"] == "land"]
        sums = zonal_sum(CACHE / "worldpop" / f"{iso}.tif", [wgs.geometry.iloc[i] for i in idx])
        for i, s in zip(idx, sums):
            pop_raw[i] = s
    with rasterio.open(CACHE / "kummu" / "gdpTot_5arcmin.tif") as src:
        band = list(src.descriptions).index(f"gdp_tot_{SNAP_YEAR}") + 1
    gdp_raw = zonal_sum(CACHE / "kummu" / "gdpTot_5arcmin.tif", list(wgs.geometry), band)

    owner_rows = owners()
    by_owner = {o["id"]: o for o in owner_rows}
    pop, gdp = [0.0] * len(regions), [0.0] * len(regions)
    for iso in DEEP:
        idx = [i for i in range(len(regions)) if regions.iloc[i]["owner"] == iso and regions.iloc[i]["kind"] == "land"]
        pop_total = by_owner[iso]["facts"]["population"]["value"]
        gdp_total = by_owner[iso]["facts"]["gdpUsd"]["value"]
        ps, gs = sum(pop_raw[i] for i in idx), sum(gdp_raw[i] for i in idx)
        for i in idx:
            pop[i] = pop_raw[i] / ps * pop_total
            gdp[i] = gdp_raw[i] / gs * gdp_total if gs > 0 else pop[i] / pop_total * gdp_total
    port_counts = ports(regions)
    link_rows = links(regions)
    energy = energy_facts()
    for iso in DEEP:
        o = by_owner[iso]["facts"]
        o.update(energy[iso])
        o["foodSelfSufficiency"] = FOOD_SELF_SUFFICIENCY[iso]
        o["foodStockDays"] = FOOD_STOCK_DAYS[iso]
        o["energyStockDays"] = ENERGY_STOCK_DAYS[iso]
    for o in owner_rows:
        if o["id"] in QUALITY:
            o["facts"]["quality"] = fact(QUALITY[o["id"]], "relative to China", "guess", "training, kit and spending per soldier")
    for iso, city in CAPITALS.items():
        i = next(i for i in range(len(regions)) if regions.iloc[i]["name"] == city and regions.iloc[i]["owner"] == iso)
        by_owner[iso]["facts"]["capitalRegion"] = fact(i, "region id", "sourced", f"{city}, seat of government")
    coastal = {l[e] for l in link_rows if l["kind"] == "coast" for e in ("a", "b")}
    forces = force_rows(regions, wgs, owner_rows, pop, port_counts, coastal)

    region_rows = []
    for i, r in enumerate(wgs.itertuples()):
        c = r.geometry.representative_point()
        region_rows.append({
            "id": i, "name": r.name, "province": r.province, "owner": r.owner, "kind": r.kind,
            "districts": int(r.districts), "areaKm2": round(float(regions.iloc[i]["areaKm2"]), 1),
            "lon": round(c.x, 3), "lat": round(c.y, 3),
            "people": round(pop[i]), "gdpUsd": round(gdp[i]), "ports": port_counts[i],
        })
    labels = {
        "regions": "measured: geoBoundaries ADM2 (CHN, TWN, JPN, KOR, PRK) merged within provinces to at least 4,000 km2; Natural Earth admin-0 for outside countries; sea cells of 1.5 degrees clipped by Natural Earth land",
        "people": "measured: WorldPop 2020 1 km sums per region, scaled to each nation's 2024 total (sourced)",
        "gdpUsd": "measured: Kummu et al. 2026 gridded GDP 2024 shares per region, scaled to each nation's 2024 GDP in current US$ (sourced)",
        "links": "measured: shared borders of 3 km grown outlines; roads and rails are Natural Earth 10m lines crossing the border",
        "ports": "measured: Natural Earth 10m ports within 5 km",
        "forces": "guess: each nation's active personnel (sourced); troops in every region by the square root of its people, air wings in one base per province, ships at the four biggest ports; US bases sourced from DoD reports",
    }
    world = {"date": "2025-01-01", "labels": labels, "owners": owner_rows, "regions": region_rows, "links": link_rows, "forces": forces, "ties": TIES, "trade": trade_rows()}
    (OUT / "world.json").write_text(json.dumps(world, separators=(",", ":")))

    simple = wgs.copy()
    simple["geometry"] = simple.geometry.simplify(0.02, preserve_topology=True)
    features = [{"type": "Feature", "id": i, "geometry": mapping(g)} for i, g in enumerate(simple.geometry)]
    geo = {"type": "FeatureCollection", "features": features, "borders": border_lines(regions, link_rows)}
    text = json.dumps(geo, separators=(",", ":"))
    import re
    text = re.sub(r"(\d+\.\d{3})\d+", r"\1", text)
    (OUT / "geometry.json").write_text(text)

    kinds = regions["kind"].value_counts().to_dict()
    land_area = regions[regions["kind"] == "land"]["areaKm2"]
    print(f"regions {len(regions)} {kinds}; land area km2 median {land_area.median():.0f} min {land_area.min():.0f} max {land_area.max():.0f}")
    print(f"links {len(link_rows)}; ports {sum(port_counts)}")
    for iso in DEEP:
        n = sum(1 for r in region_rows if r["owner"] == iso and r["kind"] == "land")
        print(f"{iso}: {n} regions, people {sum(r['people'] for r in region_rows if r['owner'] == iso):,.0f}")


if __name__ == "__main__":
    main()
