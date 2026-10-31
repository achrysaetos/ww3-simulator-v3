"""Cut the theatre for the continuous prototype out of the snapshot.

    python3 prototypes/continuous/build_data.py

Reads data-build/out (geometry, world, sites, orbat, relief) and writes
prototypes/continuous/src/theatre.json and src/relief.jpg. Rerunnable.
"""
import json
import math
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data-build" / "out"
DEST = Path(__file__).resolve().parent / "src"

LON0, LON1, LAT0, LAT1 = 115.0, 129.0, 20.5, 31.5
SIDES = {"CHN", "TWN", "USA"}
RELIEF_NW, RELIEF_SE = (71.9833, 55.0167), (150.0167, 3.9833)
US_SHIP_KMH = 30


def km(a, b):
    la = math.radians((a[1] + b[1]) / 2)
    return math.hypot((a[0] - b[0]) * 111.32 * math.cos(la), (a[1] - b[1]) * 110.57)


def great_km(a, b):
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    dl = math.radians(b[0] - a[0])
    return 6371 * math.acos(min(1, math.sin(p1) * math.sin(p2) + math.cos(p1) * math.cos(p2) * math.cos(dl)))


def in_box(lon, lat, pad=0.0):
    return LON0 - pad <= lon <= LON1 + pad and LAT0 - pad <= lat <= LAT1 + pad


def hash01(s):
    h = 2166136261
    for c in s.encode():
        h = ((h ^ c) * 16777619) & 0xFFFFFFFF
    return h / 2**32


def land(geometry, regions):
    out = []
    for f in geometry["features"]:
        r = regions[f["id"]]
        if r["kind"] not in ("land", "outside"):
            continue
        polys = [f["geometry"]["coordinates"]] if f["geometry"]["type"] == "Polygon" else f["geometry"]["coordinates"]
        rings = []
        for poly in polys:
            for ring in poly:
                if not any(in_box(lon, lat, 1.0) for lon, lat in ring):
                    continue
                rings.append([round(v, 3) for p in ring for v in p])
        if rings:
            out.append({"owner": r["owner"], "rug": round(r.get("rugged") or 0, 3), "rings": rings})
    return out


def sites(raw):
    keep = []
    for s in raw:
        if s["owner"] not in SIDES and s.get("operator") != "USA":
            continue
        if not in_box(s["lon"], s["lat"]):
            continue
        k = s["kind"]
        row = {"kind": k, "name": s["name"], "owner": s["owner"], "lon": s["lon"], "lat": s["lat"]}
        if k == "city":
            if s.get("population", 0) < 300000 and not s.get("seat"):
                continue
            row["pop"] = s.get("population", 0)
            if s.get("seat"):
                row["seat"] = s["seat"]
        elif k == "power":
            if s.get("mw", 0) < 1500:
                continue
            row["mw"] = s["mw"]
            row["fuel"] = s.get("fuel")
        elif k == "port":
            if s.get("harbour") not in ("large", "medium"):
                continue
            row["harbour"] = s["harbour"]
        elif k == "airport":
            if not s.get("military") or s.get("class") == "small":
                continue
        elif k not in ("naval_base",):
            continue
        keep.append(row)
    return keep


def is_support(row):
    k = row["kit"]
    if row["arm"] != "army":
        return False
    return k.get("armour", 0) < 40 and row["people"] < 5000


def place(row, region, site_rows, idx):
    lon, lat = region["lon"], region["lat"]
    want = {"air": ("airport",), "fleet": ("naval_base", "port")}.get(row["arm"])
    if want and region["kind"] != "sea":
        best, bd = None, 250
        for s in site_rows:
            if s["kind"] in want and s["owner"] == row["owner"]:
                d = km((lon, lat), (s["lon"], s["lat"]))
                if d < bd:
                    best, bd = s, d
        if best:
            return best["lon"], best["lat"]
    a = hash01(row["name"]) * 2 * math.pi
    r = 0.06 + 0.05 * (idx % 3)
    return lon + r * math.cos(a), lat + r * math.sin(a)


def units(orbat, regions, site_rows, all_sites):
    rows = [dict(r) for r in orbat["rows"] if r["owner"] in SIDES]
    out, support = [], []
    per_region = {}
    yokosuka = (139.67, 35.29)
    home = (-117.16, 32.72)
    for r in rows:
        reg = regions[r["region"]]
        if r.get("source", "").find("DF") >= 0 or "Strategic Strike" in r["name"] or "(Base 6" in r["name"]:
            continue
        kit = r["kit"]
        if r["arm"] == "fleet" and not kit.get("warships") and not r.get("whiteHulls"):
            if r["owner"] == "CHN" and in_box(reg["lon"], reg["lat"]):
                out.append({"owner": "CHN", "arm": "lift", "name": r["name"], "lift": kit.get("lift", 0), "label": r["label"], "source": r["source"]})
            continue
        if r["owner"] == "USA" and r["arm"] == "fleet" and not in_box(reg["lon"], reg["lat"]):
            if "Carrier" not in r["name"] and "Destroyer Squadron 15" not in r["name"]:
                continue
            start = yokosuka if reg["kind"] != "home" else home
            hours = round(great_km(start, (128.5, 25.0)) / US_SHIP_KMH)
            enter_lat = 27.5 if reg["kind"] != "home" else 24.0 + hash01(r["name"]) * 2
            row = base_row(r)
            row.update({"lon": LON1 - 0.05, "lat": enter_lat, "enterHours": hours})
            out.append(row)
            continue
        if not in_box(reg["lon"], reg["lat"]):
            continue
        if r["owner"] == "USA" and r["arm"] == "army":
            continue
        if is_support(r) and "Coastal Defense" not in r["name"] and "Defense Command" not in r["name"]:
            support.append(r)
            continue
        i = per_region.get((r["owner"], r["region"], r["arm"]), 0)
        per_region[(r["owner"], r["region"], r["arm"])] = i + 1
        lon, lat = place(r, reg, site_rows, i)
        row = base_row(r)
        row.update({"lon": round(lon, 4), "lat": round(lat, 4)})
        if "Coastal Defense" in r["name"]:
            row["role"] = "coastal"
        out.append(row)
    out = merge_air(out)
    for s in support:
        reg = regions[s["region"]]
        here = (reg["lon"], reg["lat"])
        mates = [u for u in out if u["owner"] == s["owner"] and u["arm"] == "army" and u.get("role") != "coastal"]
        if not mates:
            continue
        m = min(mates, key=lambda u: km(here, (u["lon"], u["lat"])))
        m["people"] += s["people"]
        for k in ("armour", "artillery", "airDefence"):
            m[k] += s["kit"].get(k, 0)
        m.setdefault("folded", []).append(s["name"])
    return out


def merge_air(rows):
    """Air rows on one field fly as one wing: one token per base."""
    kept, by_field = [], {}
    for u in rows:
        if u["arm"] != "air":
            kept.append(u)
            continue
        key = (u["owner"], u["lon"], u["lat"])
        if key not in by_field:
            by_field[key] = u
            kept.append(u)
            continue
        m = by_field[key]
        m["people"] += u["people"]
        m["aircraft"] += u["aircraft"]
        m.setdefault("folded", []).append(u["name"])
    return kept


def base_row(r):
    k = r["kit"]
    return {
        "owner": r["owner"], "arm": r["arm"], "name": r["name"], "people": r["people"],
        "armour": k.get("armour", 0), "artillery": k.get("artillery", 0), "airDefence": k.get("airDefence", 0),
        "aircraft": k.get("aircraft", 0), "warships": k.get("warships", 0), "lift": k.get("lift", 0),
        "hulls": r.get("whiteHulls", 0), "label": r["label"], "source": r["source"],
    }


def relief():
    im = Image.open(OUT / "relief.jpg")
    w, h = im.size
    fx = lambda lon: (lon - RELIEF_NW[0]) / (RELIEF_SE[0] - RELIEF_NW[0]) * w
    fy = lambda lat: (RELIEF_NW[1] - lat) / (RELIEF_NW[1] - RELIEF_SE[1]) * h
    x0, x1, y0, y1 = int(fx(LON0 - 1)), int(math.ceil(fx(LON1 + 1))), int(fy(LAT1 + 1)), int(math.ceil(fy(LAT0 - 1)))
    crop = im.crop((x0, y0, x1, y1))
    crop.save(DEST / "relief.jpg", quality=88)
    lon_of = lambda x: RELIEF_NW[0] + x / w * (RELIEF_SE[0] - RELIEF_NW[0])
    lat_of = lambda y: RELIEF_NW[1] - y / h * (RELIEF_NW[1] - RELIEF_SE[1])
    return [round(lon_of(x0), 4), round(lat_of(y0), 4), round(lon_of(x1), 4), round(lat_of(y1), 4)]


def main():
    geometry = json.loads((OUT / "geometry.json").read_text())
    world = json.loads((OUT / "world.json").read_text())
    raw_sites = json.loads((OUT / "sites.json").read_text())["sites"]
    orbat = json.loads((OUT / "orbat.json").read_text())
    regions = {r["id"]: r for r in world["regions"]}
    site_rows = sites(raw_sites)
    theatre = {
        "box": [LON0, LON1, LAT0, LAT1],
        "relief": relief(),
        "land": land(geometry, regions),
        "sites": site_rows,
        "units": units(orbat, regions, site_rows, raw_sites),
        "labels": {
            "land": "measured: geometry.json land regions, rugged from world.json (ETOPO1 relief, 400 m = 1)",
            "sites": "sourced: sites.json (GeoNames cities of 300k+, WPI large and medium ports, GPPD plants of 1.5 GW+, OurAirports military fields)",
            "units": "sourced: orbat.json rows in the box; support rows (artillery, air defence, small units) folded into the nearest manoeuvre brigade (guess); rocket force rows dropped; US ships outside the box enter at the east edge after great-circle km at 30 km/h (measured distance, guess speed)",
        },
    }
    DEST.mkdir(parents=True, exist_ok=True)
    (DEST / "theatre.json").write_text(json.dumps(theatre, separators=(",", ":"), ensure_ascii=False))
    n = {}
    for u in theatre["units"]:
        n[(u["owner"], u["arm"])] = n.get((u["owner"], u["arm"]), 0) + 1
    print(len(theatre["land"]), "land regions", len(site_rows), "sites", n)


main()
