"""Off-map homes: the United States and Russia beyond the map's edge, joined to it by real routes.

A home is one region of kind "home" holding the nation's people (so its polls, elections and casualties
run through the same beliefs and politics laws as every mapped nation) and its forces at home
(orbat.ts places them there). It has no outline. Its links run along the route its forces take, with
the great-circle km of each leg summed (measured), so a surge is an ordinary move that arrives at the
pace sail, flight or march give it.

build.py calls add() last. Run this file alone to rewrite only the homes of out/world.json and
out/geometry.json, without the rest of the build:

    python3 data-build/scripts/homes.py
"""

import json
import math
from pathlib import Path

from us_forces import geometry_locator

OUT = Path(__file__).resolve().parent.parent / "out"

# Where ferry flights land on the way: Hawaii and Guam on the southern route, Alaska on the northern.
HICKAM, ANDERSEN, ELMENDORF = ("Hickam", -157.92, 21.32), ("Andersen", 144.93, 13.58), ("Elmendorf", -149.80, 61.25)

# Each home stands at the place its forces set out from; each route lists the waypoints it runs through,
# ending at a point on the map that `to` locates (a sea zone, a land region, or the owner's outside region).
# An air route is flown by aircraft alone.
HOMES = [
    {
        "owner": "USA", "name": "United States", "point": ("San Diego", -117.16, 32.72),
        "why": "Naval Base San Diego, home of the Pacific Fleet's carrier groups (v1 orbat); the west coast, Hawaii and Alaska bases the surge sets out from are folded into it",
        "routes": [{
            "kind": "sea", "to": ("sea", 144.75, 13.45),
            "via": [("San Diego", -117.16, 32.72), ("Pearl Harbor", -157.95, 21.35), ("Guam", 144.75, 13.45)],
            "why": "the Pacific route ships sail by Pearl Harbor to Guam",
        }] + [{
            "kind": "air", "to": ("land", lon, lat), "via": [("San Diego", -117.16, 32.72), *stops, (base, lon, lat)],
            "why": f"aircraft ferry to {base} with tankers, landing at {' and '.join(x[0] for x in stops)}",
        } for base, lon, lat, stops in [
            ("Kadena", 127.77, 26.35, [HICKAM, ANDERSEN]),
            ("Iwakuni", 132.25, 34.15, [ELMENDORF]), ("Yokota", 139.35, 35.75, [ELMENDORF]), ("Misawa", 141.37, 40.70, [ELMENDORF]),
            ("Osan", 127.03, 37.09, [ELMENDORF]), ("Kunsan", 126.62, 35.90, [ELMENDORF]),
        ]],
    },
    {
        "owner": "RUS", "name": "Russia west of Lake Baikal", "point": ("Novosibirsk", 82.92, 55.03),
        "why": "Central Military District headquarters' region (Yekaterinburg to Baikal), the forces that could move east",
        "routes": [{
            "kind": "land", "rails": 1, "to": ("outside", "RUS"),
            "via": [("Novosibirsk", 82.92, 55.03), ("Krasnoyarsk", 92.87, 56.01), ("Irkutsk", 104.28, 52.29),
                    ("Chita", 113.50, 52.03), ("Khabarovsk", 135.07, 48.48)],
            "why": "the Trans-Siberian Railway's stations; the line itself runs longer than the great circles between them",
        }],
    },
]


def km(a: tuple, b: tuple) -> float:
    """Great-circle km between two (name, lon, lat) points, on a sphere of 6,371 km."""
    (_, lon1, lat1), (_, lon2, lat2) = a, b
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lon2 - lon1)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def route_km(via: list) -> float:
    return sum(km(a, b) for a, b in zip(via, via[1:]))


def population(world: dict, iso: str) -> int:
    return round(next(o for o in world["owners"] if o["id"] == iso)["facts"]["population"]["value"])


def add(world: dict, geometry: dict) -> None:
    """Appends the homes after every other region, so no other region's id moves; drops any added before."""
    keep = [r for r in world["regions"] if r["kind"] != "home"]
    first = len(keep)
    world["links"] = [l for l in world["links"] if l["a"] < first and l["b"] < first]
    world["regions"] = keep
    geometry["features"] = geometry["features"][:first]
    locate = geometry_locator(world, geometry)
    for h in HOMES:
        i = len(world["regions"])
        _, lon, lat = h["point"]
        world["regions"].append({
            "id": i, "name": h["name"], "province": h["name"], "owner": h["owner"], "kind": "home", "districts": 0,
            "areaKm2": 0, "lon": lon, "lat": lat, "people": population(world, h["owner"]), "gdpUsd": 0, "ports": 0, "arms": 0, "rugged": 0,
        })
        geometry["features"].append({"type": "Feature", "id": i, "geometry": {"type": "MultiPolygon", "coordinates": []}})
        for r in h["routes"]:
            kind, *at = r["to"]
            to = (next(x["id"] for x in keep if x["kind"] == "outside" and x["owner"] == at[0]) if kind == "outside"
                  else locate(at[0], at[1], kind == "sea"))
            world["links"].append({"a": i, "b": to, "kind": r["kind"], "borderKm": 0, "roads": 0, "rails": r.get("rails", 0),
                                   "km": round(route_km(r["via"]), 1)})
    world["labels"]["homes"] = "; ".join(
        f"{h['name']}: off the map at {h['point'][0]} ({h['why']}), people the World Bank SP.POP.TOTL total (sourced); "
        + ", ".join(f"route {' - '.join(p[0] for p in r['via'])}, {route_km(r['via']):,.0f} km of great circles (measured), {r['why']}" for r in h["routes"])
        for h in HOMES)


def main() -> None:
    world = json.loads((OUT / "world.json").read_text())
    geometry = json.loads((OUT / "geometry.json").read_text())
    add(world, geometry)
    (OUT / "world.json").write_text(json.dumps(world, separators=(",", ":")))
    (OUT / "geometry.json").write_text(json.dumps(geometry, separators=(",", ":")))
    for r in world["regions"][-len(HOMES):]:
        links = [l for l in world["links"] if l["a"] == r["id"]]
        print(r["id"], r["name"], f"{r['people']:,}", [(world["regions"][l["b"]]["name"], l["km"]) for l in links])


if __name__ == "__main__":
    main()
