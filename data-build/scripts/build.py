"""Build the East Asia world snapshot from the cached inputs.

Writes out/world.json (facts per region, link and owner, each labelled) and out/geometry.json
(simplified outlines for the map). Rerun after scripts/fetch.py.
"""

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
    })
    # The World Bank publishes no GDP for North Korea.
    prk = next(o for o in out if o["id"] == "PRK")
    prk["facts"].setdefault("gdpUsd", {"value": 3.1e10, "unit": "US$", "label": "sourced", "source": "Bank of Korea estimate of North Korea's 2023 nominal GNI, 40.2 trillion won"})
    prk["facts"].setdefault("gdpGrowthPct", {"value": 3.1, "unit": "%", "label": "sourced", "source": "Bank of Korea estimate of North Korea's 2023 growth"})
    prk["facts"].setdefault("militaryUsd", {"value": 4.0e9, "unit": "US$", "label": "guess", "source": "order of magnitude from US State Department WMEAT estimates"})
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
    port_counts = ports(regions)
    link_rows = links(regions)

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
    }
    world = {"date": "2025-01-01", "labels": labels, "owners": owner_rows, "regions": region_rows, "links": link_rows}
    (OUT / "world.json").write_text(json.dumps(world, separators=(",", ":")))

    simple = wgs.copy()
    simple["geometry"] = simple.geometry.simplify(0.02, preserve_topology=True)
    features = [{"type": "Feature", "id": i, "geometry": mapping(g)} for i, g in enumerate(simple.geometry)]
    geo = {"type": "FeatureCollection", "features": features}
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
