"""United States forces in the box, and the reinforcements that can reach them.

build.py stations these with its own geometry. Run this file alone to rewrite only the USA force rows
and USA facts of out/world.json from out/geometry.json, without the rest of the build (which needs the
GIS stack and the full cache):

    python3 data-build/scripts/us_forces.py

Units, as for every nation: troops are ground forces (Army and Marines), ships are naval personnel
afloat and ashore, planes are air force and naval or Marine aviation personnel.
"""

import json
import math
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "out"

DMDC = "US Department of Defense personnel reports, 2024, rounded; the split between bases is a guess"

# The Japan rows add up to the 57,000 and the Korea rows to the 28,500 the earlier build placed (USFK's
# stated strength is 28,500). Where each unit is based is sourced; how many people each base holds is a guess.
BASES = [
    {"name": "Kadena Air Base, III Marine Expeditionary Force and White Beach, Okinawa", "lon": 127.7, "lat": 26.3,
     "troops": 18000, "ships": 2000, "planes": 9000, "armour": 60, "artillery": 24, "airDefence": 24,
     "label": "sourced", "source": DMDC},
    {"name": "Yokosuka, 7th Fleet and the forward-deployed carrier George Washington; Camp Zama", "lon": 139.6, "lat": 35.4,
     "troops": 2000, "ships": 12000, "planes": 0, "label": "sourced", "source": DMDC},
    {"name": "Yokota Air Base, 374th Airlift Wing and US Forces Japan headquarters", "lon": 139.348, "lat": 35.749,
     "troops": 0, "ships": 0, "planes": 3000, "label": "sourced", "source": DMDC},
    {"name": "Misawa Air Base, 35th Fighter Wing", "lon": 141.368, "lat": 40.703,
     "troops": 0, "ships": 0, "planes": 3500, "label": "sourced", "source": DMDC},
    {"name": "Marine Corps Air Station Iwakuni, Marine Aircraft Group 12 and Carrier Air Wing 5", "lon": 132.247, "lat": 34.146,
     "troops": 0, "ships": 0, "planes": 3500, "label": "sourced", "source": DMDC},
    {"name": "Sasebo, Amphibious Squadron 11", "lon": 129.72, "lat": 33.16,
     "troops": 1000, "ships": 3000, "planes": 0, "label": "sourced", "source": DMDC},
    {"name": "Camp Humphreys and Osan Air Base, 2nd Infantry Division and 51st Fighter Wing", "lon": 127.0, "lat": 37.0,
     "troops": 20000, "ships": 500, "planes": 5500, "armour": 300, "artillery": 50, "airDefence": 54,
     "label": "sourced", "source": DMDC},
    {"name": "Kunsan Air Base, 8th Fighter Wing", "lon": 126.616, "lat": 35.904,
     "troops": 0, "ships": 0, "planes": 2500, "label": "sourced", "source": DMDC},
    # Guam has no land region of its own (the map's land is the five deep nations and the neighbours), so its
    # forces stand in the sea zone around it, as a fleet would.
    {"name": "Guam: Andersen Air Force Base and Naval Base Guam (Submarine Squadron 15)", "lon": 144.79, "lat": 13.45, "sea": True,
     "troops": 500, "ships": 3500, "planes": 2500,
     "label": "guess", "source": "about 6,500 active duty on Guam (DoD personnel reports, 2024, as recalled); the split a guess"},
    {"name": "Carrier strike group deployed in the Philippine Sea", "lon": 127.75, "lat": 21.25, "sea": True,
     "troops": 0, "ships": 6000, "planes": 2000,
     "label": "guess", "source": "one carrier group from the 3rd Fleet is usually deployed in the western Pacific besides the one at Yokosuka; a carrier carries about 5,000 with its air wing, its escorts about 1,500; where it sails a guess"},
]

# Kit not listed is none: the air and naval bases field no heavy ground equipment. See build.py US_EQUIPMENT's
# earlier note: Okinawa has the Marines' amphibious vehicles and artillery and the Army's Patriot battalion at
# Kadena; Korea one rotational armoured brigade, its Paladins and rocket launchers, and Patriot and THAAD.
KIT = ("armour", "artillery", "airDefence")

ARRIVAL = next(b for b in BASES if b["name"].startswith("Guam"))


def fact(value, unit, label, source):
    return {"value": value, "unit": unit, "label": label, "source": source}


def facts(locate) -> dict:
    """The far reinforcement pool: forces the United States can send from Hawaii, Alaska and its west coast,
    arriving at Guam at the pace sea and air lift allow."""
    return {
        "reinforcements": fact(80_000, "people", "guess",
                               "the naval and air forces the Indo-Pacific Command could add within months: two or three more carrier groups, "
                               "submarines, and fighter and bomber wings from Hawaii, Alaska and the west coast"),
        "liftPerDay": fact(2_000, "people a day", "guess",
                           "near the pace of Operation Desert Shield, which moved about 240,000 to the Gulf in its first three months (1990), over a longer ocean"),
        "liftTroops": fact(0, "share of arrivals", "guess", "no ground forces: nations' habits send no troops overseas, so troops landed at Guam would only wait there"),
        "liftShips": fact(0.5, "share of arrivals", "guess", "the carrier groups' and submarines' crews; the rest air wings"),
        "arrivalRegion": fact(locate(ARRIVAL["lon"], ARRIVAL["lat"], True), "region id", "sourced", "Guam, the US forward hub in the western Pacific"),
    }


def rows(locate) -> list[dict]:
    return [{"owner": "USA", "region": locate(b["lon"], b["lat"], b.get("sea", False)),
             "troops": b["troops"], "ships": b["ships"], "planes": b["planes"],
             **{k: b.get(k, 0) for k in KIT}, "base": b["name"], "label": b["label"], "source": b["source"]} for b in BASES]


# ---------------------------------------------------------------------------------------------
# Locating from out/geometry.json, for a rewrite without the full build.

def _rings(geom):
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    return [ring for poly in polys for ring in poly]


def _inside(rings, x, y) -> bool:
    hit = False
    for ring in rings:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
            if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                hit = not hit
    return hit


def _km_to_ring(rings, x, y) -> float:
    k = math.cos(math.radians(y))
    return min(math.hypot((px - x) * k, py - y) * 111 for ring in rings for px, py in ring)


def geometry_locator(world: dict, geometry: dict):
    kinds = [r["kind"] for r in world["regions"]]
    rings = [_rings(f["geometry"]) for f in geometry["features"]]

    def locate(lon: float, lat: float, sea: bool) -> int:
        want = "sea" if sea else "land"
        idx = [i for i, k in enumerate(kinds) if k == want]
        inside = [i for i in idx if _inside(rings[i], lon, lat)]
        if inside:
            return inside[0]
        return min(idx, key=lambda i: _km_to_ring(rings[i], lon, lat))
    return locate


def main() -> None:
    world = json.loads((OUT / "world.json").read_text())
    locate = geometry_locator(world, json.loads((OUT / "geometry.json").read_text()))
    # The bases the full build placed must land where they did, or this locator disagrees with build.py's.
    for lon, lat, region in ((127.7, 26.3, 975), (139.6, 35.4, 932), (127.0, 37.0, 992)):
        assert locate(lon, lat, False) == region, (lon, lat, locate(lon, lat, False), region)
    world["forces"] = [f for f in world["forces"] if f["owner"] != "USA"] + rows(locate)
    usa = next(o for o in world["owners"] if o["id"] == "USA")
    usa["facts"].update(facts(locate))
    world["labels"]["forces"] = world["labels"]["forces"].replace(
        "US bases sourced from DoD reports", "US bases, Guam and a deployed carrier group as data-build/scripts/us_forces.py lists them")
    (OUT / "world.json").write_text(json.dumps(world, separators=(",", ":")))
    for r in rows(locate):
        print(f"{r['region']:5d} {world['regions'][r['region']]['name']:24s} {r['troops']:6d} {r['ships']:6d} {r['planes']:6d}  {r['base']}")


if __name__ == "__main__":
    main()
