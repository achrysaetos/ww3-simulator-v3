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
from shapely.geometry import LineString, box, mapping
from shapely.ops import unary_union
from shapely.strtree import STRtree

import sites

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
        "youngShare": ("SP.POP.0014.TO.ZS", "share of people aged 0-14"),
        "oldShare": ("SP.POP.65UP.TO.ZS", "share of people aged 65 and over"),
    }
    percent_as_share = {"youngShare", "oldShare"}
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
                if key in percent_as_share:
                    facts[key] = {"value": value / 100, "unit": unit, "label": "sourced", "source": f"World Bank {ind} {year}, percent divided by 100"}
                else:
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
        # Wikipedia's Demographics of Taiwan table (read 2026-10-25) gives 12.6% and 16.0% for 2020; the
        # end-2024 shares below follow that trend but were not fetched from the Ministry itself.
        "youngShare": {"value": 0.114, "unit": "share of people aged 0-14", "label": "guess", "source": "as recalled from Taiwan Ministry of the Interior household registration, end of 2024, about 11.4%"},
        "oldShare": {"value": 0.192, "unit": "share of people aged 65 and over", "label": "guess", "source": "as recalled from Taiwan Ministry of the Interior household registration, end of 2024, about 19.2%"},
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
# Ground equipment per nation, in systems. Armour is tanks plus armoured fighting vehicles (IFVs, APCs,
# fire support and reconnaissance vehicles; not recovery, engineer, mortar or anti-tank carriers, nor
# unarmoured light vehicles). Artillery is tube and rocket artillery, not mortars. Air defence is
# surface-to-air missile launchers (fire-unit vehicles) of the army and air force, not MANPADS or guns.
# "Wikipedia list" means the per-system counts on Wikipedia's "List of equipment of the ..." page for that
# army, read 2026-10-25, which mostly cite the IISS Military Balance; we add them up.
EQUIPMENT = {
    "CHN": {
        "armour": fact(22_620, "systems", "measured", "Wikipedia list (PLA Ground Force): 5,370 tanks, 8,800 IFVs, 8,450 APCs"),
        "artillery": fact(6_510, "systems", "measured", "Wikipedia list (PLA Ground Force): 2,940 self-propelled and 900 towed guns, 2,670 rocket launchers"),
        "airDefence": fact(1_652, "SAM launchers", "measured", "Wikipedia list (PLA Ground Force) 754 HQ-7/16/17, HQ-6D and Tor launchers; Wikipedia's PLA Air Force page, IISS Military Balance 2025: 898 HQ-9/22/12/6/11 and S-300/400 launchers"),
    },
    "TWN": {
        "armour": fact(3_766, "systems", "measured", "Wikipedia list (ROC Army): 1,018 tanks; 683 CM32/33/34, 1,025 CM21, 650 M113, 300 V-150, 90 AAV-7"),
        "artillery": fact(1_609, "systems", "measured", "Wikipedia list (ROC Army): 1,203 towed and 295 self-propelled guns, 111 rocket launchers"),
        "airDefence": fact(430, "SAM launchers", "guess", "Wikipedia list (ROC Army): 219 TC-2, Avenger and Stinger DMS launchers; plus about 210 for the air force's roughly 42 Patriot, Hawk, Tien Kung and Skyguard batteries (Wikipedia's ROC Air Force page) at about 5 launchers each"),
    },
    "JPN": {
        "armour": fact(1_917, "systems", "measured", "Wikipedia list (JGSDF): 479 Type 10 and Type 90 tanks, 255 Type 16, 70 Type 89, 111 Type 87, 52 AAV-7, 719 Type 73 and 96 APCs, 231 Type 82; Komatsu LAV light vehicles left out"),
        "artillery": fact(772, "systems", "measured", "Wikipedia list (JGSDF): 480 FH-70, 135 Type 99, 58 Type 19, 99 M270"),
        "airDefence": fact(416, "SAM launchers", "guess", "Wikipedia list (JGSDF): 196 Type 81, 93 and 11 launchers; Type 03 (about 100) and the air force's Patriot (about 120, as recalled from the IISS Military Balance) not listed there"),
    },
    "KOR": {
        "armour": fact(5_337, "systems", "measured", "Wikipedia list (ROK Army): 1,771 K1, K1A2 and K2 tanks; 1,700 K200, 466 K21, about 800 K200 variants, 600 K806 and K808"),
        "artillery": fact(8_338, "systems", "measured", "Wikipedia list (ROK Army): 5,800 towed and 2,480 self-propelled guns, 58 M270; K239 Chunmoo launchers listed without a count"),
        "airDefence": fact(244, "SAM launchers", "guess", "Wikipedia list (ROK Army): 120 Chunma; Wikipedia's ROK Air Force page: 8 Patriot and 19 Cheongung batteries, at about 6 and 4 launchers each"),
    },
    "PRK": {
        "armour": fact(6_560, "systems", "sourced", "IISS Military Balance 2024 as reported on Wikipedia's list of equipment of the KPA Ground Force: over 3,500 tanks, 560 light tanks, 2,500 APCs"),
        "artillery": fact(14_100, "systems", "sourced", "IISS Military Balance 2024 as reported on Wikipedia's list of equipment of the KPA Ground Force: over 8,600 towed and self-propelled guns, 5,500 rocket launchers"),
        "airDefence": fact(350, "SAM launchers", "guess", "as recalled from the IISS Military Balance: a few hundred S-75, S-125 and S-200 launchers, many of them old"),
    },
}
# Arms production per year. SIPRI Top 100 arms-producing companies 2023 (fact sheet, December 2024,
# fetched): combined arms revenues of each country's companies in the Top 100. Exports are included; the
# figure is what was made in 2023, not a surge to full wartime output.
ARMS_REVENUE = {
    "CHN": fact(103e9, "US$ per year", "sourced", "SIPRI Top 100 2023: nine Chinese companies, $103 billion"),
    "TWN": fact(3.22e9, "US$ per year", "sourced", "SIPRI Top 100 2023: NCSIST, $3.22 billion"),
    "JPN": fact(10.0e9, "US$ per year", "sourced", "SIPRI Top 100 2023: five Japanese companies, $10.0 billion"),
    "KOR": fact(11.0e9, "US$ per year", "sourced", "SIPRI Top 100 2023: four South Korean companies, $11.0 billion"),
    "PRK": fact(1.5e9, "US$ per year", "guess", "about two fifths of its guessed $4 billion military spending, raised by shell and missile sales to Russia since 2023"),
}
ARMS_GDP_SHARE = 0.8  # guess: arms plants sit in the regions holding the top 80% of a nation's GDP; poorer, rural regions get none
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
# guess: equipment at the US bases and with the Russian group, as recalled, not checked. Okinawa: the
# Marines' amphibious vehicles and artillery, and the Army's Patriot battalion at Kadena (4 batteries).
# Korea: one rotational armoured brigade (about 87 tanks and 150 Bradleys plus carriers), its Paladins
# and the 210th Field Artillery's rocket launchers, and the 35th Air Defense Artillery's Patriot and THAAD.
US_EQUIPMENT = {
    "Okinawa": {"armour": 60, "artillery": 24, "airDefence": 24},
    "Yokosuka and Kanto": {"armour": 0, "artillery": 0, "airDefence": 0},
    "Iwakuni and Sasebo": {"armour": 0, "artillery": 0, "airDefence": 0},
    "Pyeongtaek and Osan": {"armour": 300, "artillery": 50, "airDefence": 54},
}
# guess: the Eastern Military District's forces in the box after losses in Ukraine, about half their 2021 kit.
RUS_EQUIPMENT = {"armour": 1500, "artillery": 800, "airDefence": 150}

# Where China's army stands: its 13 group armies and the two big frontier districts. HQ cities are
# from each formation's Wikipedia page (read 2026-10-25); coordinates are the city's. Strengths are a
# guess: a group army has about a dozen brigades of 3,000 to 5,000 (IISS Military Balance 2024 lists 13
# for the 73rd, as reported on Wikipedia), so about 45,000; Xinjiang and Tibet hold several divisions.
PLA_ARMIES = [
    ("71st Group Army", "Xuzhou", 117.18, 34.26, 45_000),
    ("72nd Group Army", "Huzhou", 120.09, 30.89, 45_000),
    ("73rd Group Army", "Xiamen", 118.10, 24.58, 45_000),
    ("74th Group Army", "Huizhou", 114.42, 23.11, 45_000),
    ("75th Group Army", "Kunming", 102.71, 25.04, 45_000),
    ("76th Group Army", "Xining", 101.78, 36.62, 45_000),
    ("77th Group Army", "Chongzhou", 103.67, 30.63, 45_000),
    ("78th Group Army", "Harbin", 126.63, 45.75, 45_000),
    ("79th Group Army", "Liaoyang", 123.17, 41.27, 45_000),
    ("80th Group Army", "Weifang", 119.16, 36.71, 45_000),
    ("81st Group Army", "Zhangjiakou", 114.88, 40.82, 45_000),
    ("82nd Group Army", "Baoding", 115.46, 38.87, 45_000),
    ("83rd Group Army", "Xinxiang", 113.93, 35.30, 45_000),
    ("Xinjiang Military District", "Urumqi", 87.62, 43.83, 70_000),
    ("Tibet Military District", "Lhasa", 91.13, 29.65, 40_000),
]
ARMY_AT_HQ = 0.5          # guess: half of a formation sits in its HQ region, the rest in brigades in the cities around it
ARMY_SPREAD_KM = 300.0    # guess: brigades within about 300 km of the HQ (the 75th's sit up to 600 km away)
# Every province-level unit has a military district or garrison command at its capital, with its
# reserve, coastal and border defence units, and the People's Armed Police contingent beside it.
PROVINCIAL_GARRISON = 15_000  # guess: both together, a division's worth per province
PROVINCIAL_SEATS = [
    ("Beijing", 116.40, 39.90), ("Tianjin", 117.20, 39.13), ("Shanghai", 121.47, 31.23), ("Chongqing", 106.55, 29.56),
    ("Shijiazhuang", 114.51, 38.04), ("Taiyuan", 112.55, 37.87), ("Hohhot", 111.75, 40.84), ("Shenyang", 123.43, 41.80),
    ("Changchun", 125.32, 43.82), ("Harbin", 126.63, 45.75), ("Nanjing", 118.80, 32.06), ("Hangzhou", 120.16, 30.27),
    ("Hefei", 117.23, 31.82), ("Fuzhou", 119.30, 26.08), ("Nanchang", 115.86, 28.68), ("Jinan", 117.12, 36.65),
    ("Zhengzhou", 113.63, 34.75), ("Wuhan", 114.31, 30.59), ("Changsha", 112.94, 28.23), ("Guangzhou", 113.26, 23.13),
    ("Nanning", 108.37, 22.82), ("Haikou", 110.35, 20.02), ("Chengdu", 104.07, 30.57), ("Guiyang", 106.63, 26.65),
    ("Kunming", 102.71, 25.04), ("Lhasa", 91.13, 29.65), ("Xi'an", 108.94, 34.34), ("Lanzhou", 103.83, 36.06),
    ("Xining", 101.78, 36.62), ("Yinchuan", 106.23, 38.49), ("Urumqi", 87.62, 43.83),
]
# The Korean armies face the DMZ. Points along the line, west to east.
DMZ = [(126.1, 37.75), (126.7, 37.95), (127.1, 38.25), (127.6, 38.3), (128.1, 38.3), (128.4, 38.6)]
FRONT_KM = 100.0
FRONT_SHARE = {  # share of the army within FRONT_KM of the DMZ
    "PRK": fact(0.7, "share of troops", "guess", "as recalled from South Korea's Defense White Paper: about 70% of the North's ground forces south of the Pyongyang-Wonsan line, within about 100 km of the DMZ"),
    "KOR": fact(0.6, "share of troops", "guess", "the Ground Operations Command's forward corps hold the DMZ and Seoul; the Second Operations Command holds the south"),
}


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


def troop_shares(iso: str, regions: gpd.GeoDataFrame, idx: list[int], people: list[float], troops: float) -> dict[int, float]:
    """Each region's share of a nation's army. China's group armies stand at their headquarters and the
    regions around them; the Korean armies stand near the DMZ; what is left garrisons every region by
    the square root of its people, since every city has its garrison and its reserve units."""
    towns = {i: math.sqrt(max(people[i], 0.0)) for i in idx}
    tsum = sum(towns.values())
    shares = {i: 0.0 for i in idx}
    centre = {i: regions.geometry.iloc[i].representative_point() for i in idx}

    def spread(weight: float, members: list[int], by: dict[int, float]) -> None:
        msum = sum(by[i] for i in members)
        for i in members:
            shares[i] += weight * by[i] / msum

    def home(lon: float, lat: float):
        hq = gpd.GeoSeries.from_xy([lon], [lat], crs="EPSG:4326").to_crs(EQUAL_AREA).iloc[0]
        return min(idx, key=lambda i: regions.geometry.iloc[i].distance(hq)), hq

    placed = 0.0
    if iso == "CHN":
        cities = {i: max(people[i], 0.0) for i in idx}
        for _, _, lon, lat, strength in PLA_ARMIES:
            seat, hq = home(lon, lat)
            near = [i for i in idx if centre[i].distance(hq) <= ARMY_SPREAD_KM * 1000] or [seat]
            share = strength / troops
            shares[seat] += share * ARMY_AT_HQ
            spread(share * (1 - ARMY_AT_HQ), near, cities)
            placed += share
        for _, lon, lat in PROVINCIAL_SEATS:
            shares[home(lon, lat)[0]] += PROVINCIAL_GARRISON / troops
            placed += PROVINCIAL_GARRISON / troops
    elif iso in FRONT_SHARE:
        line = LineString(DMZ)
        line = gpd.GeoSeries([line], crs="EPSG:4326").to_crs(EQUAL_AREA).iloc[0]
        front = [i for i in idx if centre[i].distance(line) <= FRONT_KM * 1000]
        placed = FRONT_SHARE[iso]["value"]
        spread(placed, front, towns)
    assert placed < 1, f"{iso}: placed armies exceed its troops"
    for i in idx:
        shares[i] += (1 - placed) * towns[i] / tsum
    return shares


def force_rows(regions: gpd.GeoDataFrame, wgs: gpd.GeoDataFrame, owner_rows: list[dict], people: list[float], port_counts: list[int], coastal: set[int]) -> list[dict]:
    """Station each deep owner's armed forces: troops per troop_shares; air wings at one base per
    province in its most populous region, weighted by the square root of the province's people;
    fleets at its biggest ports. Equipment follows the troops."""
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
        split = {k: v / sum(SERVICES[iso].values()) for k, v in SERVICES[iso].items()}
        army = troop_shares(iso, regions, idx, people, total * split["troops"])
        kit = {k: EQUIPMENT[iso][k]["value"] for k in ("armour", "artillery", "airDefence")}
        harbours = [i for i in idx if port_counts[i] > 0 and i in coastal] or [i for i in idx if i in coastal]
        ports_by_people = sorted(harbours, key=lambda k: -people[k])
        fleets: list[int] = []
        for i in ports_by_people:
            if len(fleets) == FLEETS and fleets:
                break
            if all(regions.iloc[i]["province"] != regions.iloc[f]["province"] for f in fleets):
                fleets.append(i)
        fleets = fleets or idx[:1]
        for i in sorted(set(garrisons) | set(fleets) | {k for k, v in army.items() if v > 0}):
            w = garrisons.get(i, 0.0)
            rows.append({"owner": iso, "region": i,
                         "troops": round(total * split["troops"] * army.get(i, 0.0)),
                         "planes": round(total * split["planes"] * w / wsum),
                         "ships": round(total * split["ships"] / len(fleets)) if i in fleets else 0,
                         **{k: round(v * army.get(i, 0.0)) for k, v in kit.items()}})
    for base in US_BASES:
        pt = gpd.GeoSeries.from_xy([base["lon"]], [base["lat"]], crs="EPSG:4326").iloc[0]
        land_idx = [i for i in range(len(wgs)) if regions.iloc[i]["kind"] == "land"]
        i = min(land_idx, key=lambda k: wgs.geometry.iloc[k].distance(pt))
        rows.append({"owner": "USA", "region": i, "troops": base["troops"], "ships": base["ships"], "planes": base["planes"],
                     **US_EQUIPMENT[base["name"]], "base": base["name"]})
    rus = [i for i in range(len(regions)) if regions.iloc[i]["owner"] == "RUS"]
    if rus:
        rows.append({"owner": "RUS", "region": rus[0], "troops": 80000, "ships": 15000, "planes": 20000, **RUS_EQUIPMENT,
                     "base": "Eastern Military District in the box (guess)"})
    return rows


RUGGED_FULL_M = 400.0  # guess: a mean local relief of 400 m over 18 km is high mountain country, rugged 1


def ruggedness(geoms_wgs84: list) -> list[float]:
    """Mean local relief per region: the standard deviation of ETOPO1 elevation (sea floor counted as sea
    level) in a 5 by 5 window of 2 arc-minute cells, about 18 km across, averaged over the region and
    divided by RUGGED_FULL_M."""
    path = CACHE / "etopo" / "etopo180_2min.nc"
    with rasterio.open(path) as src:
        z = np.clip(src.read(1).astype("float64"), 0, None)
        transform = src.transform
    k = 2

    def box_mean(a: np.ndarray) -> np.ndarray:
        c = np.pad(np.pad(a, k, mode="edge").cumsum(0).cumsum(1), ((1, 0), (1, 0)))
        n = 2 * k + 1
        return (c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]) / (n * n)

    relief = np.sqrt(np.clip(box_mean(z * z) - box_mean(z) ** 2, 0, None))
    profile = {"driver": "GTiff", "height": relief.shape[0], "width": relief.shape[1], "count": 1,
               "dtype": "float64", "crs": "EPSG:4326", "transform": transform, "nodata": np.nan}
    out = []
    with rasterio.MemoryFile() as mem:
        with mem.open(**profile) as dst:
            dst.write(relief, 1)
        with mem.open() as src:
            for geom in geoms_wgs84:
                try:
                    data, _ = mask(src, [mapping(geom)], crop=True, all_touched=True, filled=True, nodata=np.nan)
                except ValueError:
                    out.append(0.0)
                    continue
                mean = float(np.nanmean(data)) if np.isfinite(data).any() else 0.0
                out.append(min(1.0, mean / RUGGED_FULL_M))
    return out


def arms_per_day(regions: gpd.GeoDataFrame, gdp: list[float]) -> list[float]:
    """Each nation's yearly arms output, per day, shared among its richest regions by GDP (manufacturing's
    share of GDP is national, so it does not change the split within a nation)."""
    out = [0.0] * len(regions)
    for iso in DEEP:
        idx = sorted((i for i in range(len(regions)) if regions.iloc[i]["owner"] == iso and regions.iloc[i]["kind"] == "land"), key=lambda i: -gdp[i])
        total, running, makers = sum(gdp[i] for i in idx), 0.0, []
        for i in idx:
            if running >= ARMS_GDP_SHARE * total:
                break
            makers.append(i)
            running += gdp[i]
        msum = sum(gdp[i] for i in makers)
        for i in makers:
            out[i] = ARMS_REVENUE[iso]["value"] / 365 * gdp[i] / msum
    return out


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
    sites.build(wgs)
    sites.popgrid({iso: by_owner[iso]["facts"]["population"]["value"] for iso in DEEP})
    port_counts = ports(regions)
    link_rows = links(regions)
    energy = energy_facts()
    for iso in DEEP:
        o = by_owner[iso]["facts"]
        o.update(energy[iso])
        o["foodSelfSufficiency"] = FOOD_SELF_SUFFICIENCY[iso]
        o["foodStockDays"] = FOOD_STOCK_DAYS[iso]
        o["energyStockDays"] = ENERGY_STOCK_DAYS[iso]
        o.update(EQUIPMENT[iso])
        o["armsRevenueUsd"] = ARMS_REVENUE[iso]
    for o in owner_rows:
        if o["id"] in QUALITY:
            o["facts"]["quality"] = fact(QUALITY[o["id"]], "relative to China", "guess", "training, kit and spending per soldier")
    for iso, city in CAPITALS.items():
        i = next(i for i in range(len(regions)) if regions.iloc[i]["name"] == city and regions.iloc[i]["owner"] == iso)
        by_owner[iso]["facts"]["capitalRegion"] = fact(i, "region id", "sourced", f"{city}, seat of government")
    coastal = {l[e] for l in link_rows if l["kind"] == "coast" for e in ("a", "b")}
    forces = force_rows(regions, wgs, owner_rows, pop, port_counts, coastal)
    arms = arms_per_day(regions, gdp)
    on_land = [i for i in range(len(regions)) if regions.iloc[i]["kind"] != "sea"]
    rugged = [0.0] * len(regions)
    for i, v in zip(on_land, ruggedness([wgs.geometry.iloc[i] for i in on_land])):
        rugged[i] = v

    region_rows = []
    for i, r in enumerate(wgs.itertuples()):
        c = r.geometry.representative_point()
        region_rows.append({
            "id": i, "name": r.name, "province": r.province, "owner": r.owner, "kind": r.kind,
            "districts": int(r.districts), "areaKm2": round(float(regions.iloc[i]["areaKm2"]), 1),
            "lon": round(c.x, 3), "lat": round(c.y, 3),
            "people": round(pop[i]), "gdpUsd": round(gdp[i]), "ports": port_counts[i],
            **({"arms": round(arms[i]), "rugged": round(rugged[i], 3)} if r.kind != "sea" else {}),
        })
    labels = {
        "regions": "measured: geoBoundaries ADM2 (CHN, TWN, JPN, KOR, PRK) merged within provinces to at least 4,000 km2; Natural Earth admin-0 for outside countries; sea cells of 1.5 degrees clipped by Natural Earth land",
        "people": "measured: WorldPop 2020 1 km sums per region, scaled to each nation's 2024 total (sourced)",
        "gdpUsd": "measured: Kummu et al. 2026 gridded GDP 2024 shares per region, scaled to each nation's 2024 GDP in current US$ (sourced)",
        "links": "measured: shared borders of 3 km grown outlines; roads and rails are Natural Earth 10m lines crossing the border",
        "ports": "measured: Natural Earth 10m ports within 5 km",
        "forces": "guess: each nation's active personnel (sourced); China's group armies at their HQ cities (sourced) and within 300 km, 15,000 at each provincial capital, the Korean armies within 100 km of the DMZ, the rest of each army in every region by the square root of its people; air wings in one base per province, ships at the four biggest ports; US bases sourced from DoD reports; armour, artillery and air defence split in proportion to troops from each nation's totals (see owner facts)",
        "arms": "measured: SIPRI Top 100 2023 arms revenue per nation (sourced; North Korea a guess) per day, split by GDP among the regions holding the top 80% of national GDP (guess); others 0",
        "rugged": "measured: ETOPO1 elevation at 2 arc-minutes (NOAA, via ERDDAP), standard deviation in an 18 km window, averaged per region, 400 m of relief = 1 (guess)",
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
