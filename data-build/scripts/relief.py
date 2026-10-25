"""Writes out/relief.jpg: a shading layer for the map, multiplied over land and sea.

Land is hill-shaded from ETOPO1 elevation (NOAA, 2 arc-minutes), lit from the north-west as on a printed
atlas; the sea darkens with depth. White leaves the map's colour as it is. The image covers BBOX on the
ETOPO grid, so the map draws it as one rectangle in longitude and latitude.

    python data-build/scripts/relief.py
"""
from pathlib import Path

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "cache" / "etopo" / "etopo180_2min.nc"
OUT = ROOT / "out" / "relief.jpg"

SUN_AZIMUTH = 315.0      # degrees from north: the atlas convention, light from the upper left
SUN_ALTITUDE = 40.0      # degrees above the horizon (guess, chosen by eye)
EXAGGERATION = 3.0       # 2 arc-minute cells smooth mountains flat; this restores their read (guess, chosen by eye)
SHADE_FLOOR = 0.74       # the darkest a shadowed slope gets, as a share of the paper's colour (guess)
DEEP_M = 5000.0          # depth at which the sea reaches its darkest
DEEP_RGB = (0.86, 0.90, 0.93)  # the sea's darkest multiplier, a cool grey-blue (guess, chosen by eye)


def main() -> None:
    with rasterio.open(SRC) as src:
        z = src.read(1).astype("float64")
        top = src.bounds.top
        res = src.res[0]
    rows = np.arange(z.shape[0])
    lat = top - (rows + 0.5) * res
    dy = res * 111_320.0
    dx = dy * np.cos(np.radians(lat))[:, None]
    land = np.clip(z, 0, None) * EXAGGERATION
    gy, gx = np.gradient(land)
    gx = gx / dx
    gy = -gy / dy
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    az, alt = np.radians(SUN_AZIMUTH), np.radians(SUN_ALTITUDE)
    shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    light = np.clip(shade / np.sin(alt), 0, 1)
    shaded = SHADE_FLOOR + (1 - SHADE_FLOOR) * light
    depth = np.clip(-z / DEEP_M, 0, 1) ** 0.6
    rgb = np.empty((3, *z.shape))
    for band in range(3):
        sea = 1 - (1 - DEEP_RGB[band]) * depth
        rgb[band] = np.where(z > 0, shaded, sea)
    img = np.round(rgb * 255).astype("uint8")
    profile = {"driver": "JPEG", "height": z.shape[0], "width": z.shape[1], "count": 3, "dtype": "uint8", "quality": 90}
    with rasterio.open(OUT, "w", **profile) as dst:
        dst.write(img)
    print(f"wrote {OUT} {z.shape[1]}x{z.shape[0]}, bounds {src.bounds}")


if __name__ == "__main__":
    main()
