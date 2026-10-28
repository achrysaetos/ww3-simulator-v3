"""Names for the sea zones, as a player reads them on a battle card or a fleet: "Taiwan Strait",
"Yellow Sea off Haeju", "northern Philippine Sea", "Philippine Sea southeast of Naha".

Called from build.py, which owns the regions and links. The sea is the Natural Earth marine area that
covers most of the zone (sourced); the town it lies off is the largest town on the coast it touches
most, or the nearest towns for open water (measured).
"""

import math
from collections import Counter

import geopandas as gpd
from shapely.geometry import Point
from shapely.strtree import STRtree

COMPASS = ["east", "northeast", "north", "northwest", "west", "southwest", "south", "southeast"]
NOT_A_SEA = {"river", "generic"}
DEEP_OR_HELD = {"CHN", "TWN", "JPN", "KOR", "PRK", "HKG", "MAC"}  # GeoNames, through sites.json, covers these
COAST_TOWN_KM = 8.0   # guess: a coast is named for its largest town this close to the zone, so a port, not the inland capital
FAR_TOWN_KM = 100.0   # guess: a coast with no town by the water is named for its nearest town this close
SNAP_KM = 5.0         # a town on the shore can sit just outside its region's outline
BEARING_ONLY_KM = 300.0  # guess: further out a name says how far, "Philippine Sea 600 km south of Naha"
TOWNS_TRIED = 6       # nearest towns an open-water zone may be named from before its name is unique


def _bearing(frm, to) -> str:
    return COMPASS[round(math.degrees(math.atan2(to.y - frm.y, to.x - frm.x)) % 360 / 45) % 8]


def _third(v: float, lo: float, hi: float, words: tuple[str, str, str]) -> str:
    third = (hi - lo) / 3
    return words[0] if v < lo + third else words[2] if v > hi - third else words[1]


def town_layer(cities: list[dict], places: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """The towns a sea is named from: the map's own cities in the five deep nations (GeoNames, as
    sites.json lists them) and Natural Earth populated places everywhere else, in WGS84."""
    abroad = places[~places["adm0_a3"].isin(DEEP_OR_HELD)]
    rows = [{"name": c["name"], "people": c["population"], "geometry": Point(c["lon"], c["lat"])} for c in cities]
    rows += [{"name": r.name, "people": r.pop_max, "geometry": r.geometry} for r in abroad.itertuples()]
    count = Counter(r["name"] for r in rows)
    # Two towns of one name (Chaozhou in Guangdong and in Pingtung) would point a player at the wrong coast.
    return gpd.GeoDataFrame([r for r in rows if count[r["name"]] == 1], geometry="geometry", crs="EPSG:4326")


def names(regions: gpd.GeoDataFrame, link_rows: list[dict], marine: gpd.GeoDataFrame, towns: gpd.GeoDataFrame) -> dict[int, tuple[str, str]]:
    """Every sea zone's name, unique among them, and the sea it lies in. `regions`, the marine areas and the towns (name, people)
    share one equal-area CRS.

    Each zone has a list of names it could go by, best first. Level by level, a name wanted by one
    zone is given to it; a name wanted by several goes to the zone it fits best (nearest its town),
    and the rest try their next name.
    """
    marine = marine[~marine["featurecla"].isin(NOT_A_SEA) & marine["name_en"].notna()].reset_index(drop=True)
    marine["geometry"] = marine.geometry.buffer(0)
    sea_ids = [i for i in range(len(regions)) if regions.iloc[i]["kind"] == "sea"]
    geoms, points = regions.geometry, regions.geometry.representative_point()
    marine_tree, town_tree = STRtree(list(marine.geometry)), STRtree(list(towns.geometry))

    base = {}
    for i in sea_ids:
        overlap = {int(k): geoms.iloc[i].intersection(marine.geometry.iloc[int(k)]).area for k in marine_tree.query(geoms.iloc[i])}
        best = max(sorted(overlap), key=lambda k: overlap[k]) if overlap and max(overlap.values()) > 0 else int(marine_tree.nearest(geoms.iloc[i]))
        base[i] = marine.iloc[best]["name_en"]
    group: dict[str, list[int]] = {}
    for i in sea_ids:
        group.setdefault(base[i], []).append(i)

    coasts: dict[int, list[tuple[float, int]]] = {i: [] for i in sea_ids}
    for l in link_rows:
        if l["kind"] == "coast":
            s, c = (l["a"], l["b"]) if regions.iloc[l["a"]]["kind"] == "sea" else (l["b"], l["a"])
            coasts[s].append((l["borderKm"], c))

    def coast_town(c: int, i: int) -> tuple[str, object] | None:
        """The largest town on coast region c right by zone i, else its nearest town; and where it is."""
        shore = geoms.iloc[c].buffer(SNAP_KM * 1000)
        near = [int(k) for k in town_tree.query(geoms.iloc[i].buffer(FAR_TOWN_KM * 1000)) if shore.contains(towns.geometry.iloc[int(k)])]
        km = {k: geoms.iloc[i].distance(towns.geometry.iloc[k]) / 1000 for k in near}
        near = [k for k in near if km[k] < FAR_TOWN_KM]
        by = [k for k in near if km[k] < COAST_TOWN_KM]
        if by:
            k = max(by, key=lambda k: (towns.iloc[k]["people"], towns.iloc[k]["name"]))
        elif near:
            k = min(near, key=lambda k: (km[k], towns.iloc[k]["name"]))
        else:
            return None
        return towns.iloc[k]["name"], towns.geometry.iloc[k]

    def part(i: int) -> str:
        """"northern", "southeastern" or "central" within the box the open water of its sea spans."""
        mates = [j for j in group[base[i]] if not coasts[j]]
        xs, ys = [points.iloc[j].x for j in mates], [points.iloc[j].y for j in mates]
        ns = _third(points.iloc[i].y, min(ys), max(ys), ("south", "", "north"))
        ew = _third(points.iloc[i].x, min(xs), max(xs), ("west", "", "east"))
        return f"{ns}{ew}ern" if ns or ew else "central"

    def wants(i: int) -> list[tuple[str, float]]:
        """The names zone i could take, best first, each with how well it fits (smaller is better)."""
        sea, here = base[i], points.iloc[i]
        if len(group[sea]) == 1:
            return [(sea, 0.0)]
        out = []
        for km, c in sorted(coasts[i], key=lambda t: (-t[0], t[1])):
            if not (found := coast_town(c, i)):
                continue
            town, where = found
            out += [(f"{sea} off {town}", -km), (f"{sea} {_bearing(where, here)} of {town}", here.distance(where))]
        if not coasts[i]:
            out.append((f"{part(i)} {sea}", 0.0))
        near = sorted((int(k) for k in town_tree.query(here.buffer(3_000_000))), key=lambda k: (here.distance(towns.geometry.iloc[k]), k))
        for k in (k for k in near[:TOWNS_TRIED] if here.distance(towns.geometry.iloc[k]) < BEARING_ONLY_KM * 1000):
            out.append((f"{sea} {_bearing(towns.geometry.iloc[k], here)} of {towns.iloc[k]['name']}", here.distance(towns.geometry.iloc[k])))
        for k in near[:TOWNS_TRIED]:
            km = round(here.distance(towns.geometry.iloc[k]) / 100_000) * 100
            out.append((f"{sea} {km} km {_bearing(towns.geometry.iloc[k], here)} of {towns.iloc[k]['name']}", here.distance(towns.geometry.iloc[k])))
        return out

    options = {i: wants(i) for i in sea_ids}
    named: dict[int, str] = {}
    for level in range(max(len(o) for o in options.values())):
        claims: dict[str, list[tuple[float, int]]] = {}
        for i in sea_ids:
            if i not in named and level < len(options[i]):
                name, fit = options[i][level]
                if name not in named.values():
                    claims.setdefault(name, []).append((fit, i))
        for name, who in claims.items():
            named[min(who)[1]] = name
    missing = [i for i in sea_ids if i not in named]
    assert not missing, f"sea zones left without a unique name: {missing}"
    return {i: (named[i], base[i]) for i in sea_ids}
