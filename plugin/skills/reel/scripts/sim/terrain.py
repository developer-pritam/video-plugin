# /// script
# requires-python = ">=3.11"
# dependencies = ["rasterio>=1.4", "numpy>=1.26", "scipy>=1.11", "pillow>=10"]
# ///
"""Cut a terrain patch for sim.mjs out of any planetary DEM (+ optional orthoimage) GeoTIFF.

    uv run sim/terrain.py --dem dem.tif [--ortho ortho.tif] --center 77.4509,18.4447 --size-km 12 \
        --grid 768 --tex 4096 --out site/far [--tint mars|moon|none]

Writes into --out:
    height.bin   float32, grid x grid, row 0 = north edge, metres relative to the centre elevation
    texture.jpg  tex x tex colour texture (greyscale orthos are tinted with --tint)
    meta.json    { center:[lon,lat], elev0, sizeM, grid, tex, radius, hMin, hMax, dem, ortho }

The patch is a local east/north frame in metres around --center (spherical approximation, fine for
patches up to ~100 km). sim.mjs projects lon/lat paths (rover traverses, landing points) the same way.
"""

from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from rasterio.crs import CRS
from rasterio.warp import transform as warp_transform
from scipy.ndimage import map_coordinates

TINTS = {
    # dark → mid → light, linear RGB-ish stops for a greyscale orbital image
    "mars": [(0.24, 0.14, 0.09), (0.68, 0.46, 0.31), (0.94, 0.80, 0.64)],
    "moon": [(0.10, 0.10, 0.10), (0.48, 0.47, 0.45), (0.86, 0.85, 0.83)],
}


def body_radius(crs: CRS) -> float:
    wkt = crs.to_wkt()
    m = re.search(r'(?:SPHEROID|ELLIPSOID)\["[^"]*",\s*([0-9.]+)', wkt)
    if not m:
        raise SystemExit(f"cannot read the body radius from the DEM's CRS: {wkt[:200]}")
    return float(m.group(1))


def lonlat_grid(center, size_m, n, radius):
    """Lon/lat of an n[0] x n[1] grid spanning size_m (w, h) around center; row 0 = north."""
    lon0, lat0 = center
    w, h = size_m
    east = np.linspace(-w / 2, w / 2, n[0])
    north = np.linspace(h / 2, -h / 2, n[1])
    E, N = np.meshgrid(east, north)
    lat = lat0 + np.degrees(N / radius)
    lon = lon0 + np.degrees(E / (radius * math.cos(math.radians(lat0))))
    return lon, lat


def sample(path, center, size_m, n, order=1):
    """Sample band 1 of a GeoTIFF on the local grid. Returns (values, nodata_mask, radius, crs_name)."""
    with rasterio.open(path) as src:
        radius = body_radius(src.crs)
        geo = CRS.from_proj4(f"+proj=longlat +R={radius} +no_defs")
        lon, lat = lonlat_grid(center, size_m, n, radius)
        xs, ys = warp_transform(geo, src.crs, lon.ravel().tolist(), lat.ravel().tolist())
        cols, rows = ~src.transform * (np.array(xs), np.array(ys))
        cols = np.asarray(cols).reshape(lon.shape)
        rows = np.asarray(rows).reshape(lon.shape)
        # Read only the window we need, decimated so it is never much bigger than the output grid.
        r0, r1 = int(max(0, math.floor(rows.min()) - 2)), int(min(src.height, math.ceil(rows.max()) + 3))
        c0, c1 = int(max(0, math.floor(cols.min()) - 2)), int(min(src.width, math.ceil(cols.max()) + 3))
        if r1 <= r0 or c1 <= c0:
            raise SystemExit(f"{path}: --center/--size-km fall outside the raster")
        win_h, win_w = r1 - r0, c1 - c0
        step = max(1.0, min(win_h / (n[1] * 1.5), win_w / (n[0] * 1.5)))
        out_h, out_w = max(2, int(win_h / step)), max(2, int(win_w / step))
        window = rasterio.windows.Window(c0, r0, win_w, win_h)
        data = src.read(1, window=window, out_shape=(out_h, out_w), masked=True).astype("float64")
        mask = np.ma.getmaskarray(data)
        vals = np.ma.filled(data, np.nan)
        if src.nodata is not None:
            vals[vals == src.nodata] = np.nan
        vals[np.abs(vals) > 1e30] = np.nan
        # raster coords put pixel centres at i + 0.5; the decimated array's index i covers [i, i+1) * scale
        rr = (rows - r0) * (out_h / win_h) - 0.5
        cc = (cols - c0) * (out_w / win_w) - 0.5
        holes = np.isnan(vals) | mask
        if holes.all():
            raise SystemExit(f"{path}: no data in this patch")
        fill = np.where(holes, np.nanmedian(vals), vals)
        out = map_coordinates(fill, [rr, cc], order=order, mode="nearest")
        bad = map_coordinates(holes.astype("float32"), [rr, cc], order=0, mode="constant", cval=1.0) > 0.5
        return out, bad, radius


def raster_stretch(path):
    """Contrast limits from ~200 rows spread over the WHOLE raster, so neighbouring patches match.
    (Row samples, not an overview: big strip-organised mosaics are read over HTTP.)"""
    with rasterio.open(path) as src:
        step = max(1, src.width // 2048)
        vals = []
        for r in np.linspace(0, src.height - 1, 200).astype(int):
            row = src.read(1, window=rasterio.windows.Window(0, int(r), src.width, 1), out_shape=(1, max(1, src.width // step)), masked=True)
            vals.append(np.ma.filled(row.astype("float64"), np.nan).ravel())
        v = np.concatenate(vals)
        if src.nodata is not None:
            v[v == src.nodata] = np.nan
        v[v <= 0] = np.nan  # orthomosaic fill
        return tuple(np.nanpercentile(v, [0.5, 99.5]))


def tint(gray: np.ndarray, name: str, limits=None) -> np.ndarray:
    lo, hi = limits or np.nanpercentile(gray, [0.5, 99.5])
    v = np.clip((gray - lo) / max(hi - lo, 1e-6), 0, 1) ** 0.72
    if name == "none":
        return np.repeat(v[..., None], 3, axis=2)
    a, b, c = (np.array(s) for s in TINTS[name])
    t = v[..., None]
    lower = a + (b - a) * np.clip(t * 2, 0, 1)
    upper = b + (c - b) * np.clip(t * 2 - 1, 0, 1)
    return np.where(t < 0.5, lower, upper)


def fractal(grid, size_m, amp, seed):
    """Seeded relief at 2-40 m wavelengths, so close-ups aren't glass-smooth between DEM posts."""
    from scipy.ndimage import gaussian_filter

    rng = np.random.default_rng(seed)
    cell = size_m[0] / grid[0]
    out = np.zeros((grid[1], grid[0]))
    for wl, w in ((40, 1.0), (14, 0.5), (5, 0.25), (2, 0.12)):
        sigma = wl / cell / 2.5
        if sigma < 0.6:
            continue
        n = gaussian_filter(rng.standard_normal((grid[1], grid[0])), sigma, mode="wrap")
        out += w * n / (n.std() + 1e-9)
    return amp * out / 1.5


def ripples(grid, size_m, amp, wavelength, azimuth, seed=5):
    """Asymmetric sand ripples (gentle stoss side, steep lee side), crests wandering a little."""
    from scipy.ndimage import gaussian_filter

    rng = np.random.default_rng(seed + 1)
    e = np.linspace(-size_m[0] / 2, size_m[0] / 2, grid[0])
    n = np.linspace(size_m[1] / 2, -size_m[1] / 2, grid[1])
    E, N = np.meshgrid(e, n)
    az = math.radians(azimuth)
    cell = size_m[0] / grid[0]
    warp = gaussian_filter(rng.standard_normal(E.shape), 25 / cell, mode="wrap")
    warp /= warp.std() + 1e-9
    mod = gaussian_filter(rng.standard_normal(E.shape), 40 / cell, mode="wrap")
    mod = 0.65 + 0.35 * np.tanh(mod / (mod.std() + 1e-9))
    phase = (E * math.cos(az) + N * math.sin(az)) / wavelength + 0.35 * warp
    f = phase - np.floor(phase)
    prof = np.where(f < 0.72, f / 0.72, (1 - f) / 0.28)
    return amp * (prof - 0.5) * mod


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--dem", required=True)
    p.add_argument("--ortho")
    p.add_argument("--center", required=True, help="lon,lat (degrees, positive east)")
    p.add_argument("--size-km", required=True, help="side, or WxH")
    p.add_argument("--grid", type=int, default=768, help="vertices per side")
    p.add_argument("--tex", type=int, default=4096)
    p.add_argument("--tint", default="mars", choices=["mars", "moon", "none"])
    p.add_argument("--detail", type=float, default=0.0, help="metres of seeded fractal relief added below DEM resolution (close-up shots)")
    p.add_argument("--seed", type=int, default=5)
    p.add_argument("--ripples", help="amp_m,wavelength_m,azimuth_deg: procedural sand ripples (sim shots over dune fields)")
    p.add_argument("--out", required=True)
    a = p.parse_args()

    center = tuple(float(x) for x in a.center.split(","))
    size = [float(x) * 1000 for x in a.size_km.lower().split("x")]
    size_m = (size[0], size[-1])
    aspect = size_m[1] / size_m[0]
    grid = (a.grid, max(2, round(a.grid * aspect)))
    tex = (a.tex, max(2, round(a.tex * aspect)))
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    h, bad, radius = sample(a.dem, center, size_m, grid, order=3)
    if a.detail > 0:
        h = h + fractal(grid, size_m, a.detail, a.seed)
    if a.ripples:
        h = h + ripples(grid, size_m, *[float(v) for v in a.ripples.split(",")], seed=a.seed)
    ci, cj = grid[1] // 2, grid[0] // 2
    elev0 = float(h[ci, cj])
    rel = (h - elev0).astype("float32")
    rel.tofile(out / "height.bin")

    if a.ortho:
        g, gbad, _ = sample(a.ortho, center, size_m, tex, order=1)
        g[gbad] = np.nan
        g = np.where(np.isnan(g), np.nanmedian(g), g)
        rgb = tint(g, a.tint, raster_stretch(a.ortho))
    else:
        # No ortho: shade the DEM itself (hillshade from the north-west) so the texture still reads.
        hy, hx = np.gradient(h, size_m[1] / grid[1], size_m[0] / grid[0])
        shade = np.clip(0.55 + (-hx * 0.7 + hy * 0.7) * 2.0, 0, 1)
        img = Image.fromarray((shade * 255).astype("uint8")).resize(tex, Image.BICUBIC)
        rgb = tint(np.asarray(img).astype("float64"), a.tint)
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype("uint8")).save(out / "texture.jpg", quality=92)

    meta = {
        "center": list(center),
        "elev0": round(elev0, 2),
        "sizeM": [round(size_m[0], 2), round(size_m[1], 2)],
        "grid": list(grid),
        "tex": list(tex),
        "radius": radius,
        "hMin": round(float(rel.min()), 2),
        "hMax": round(float(rel.max()), 2),
        "noDataShare": round(float(bad.mean()), 4),
        "dem": str(a.dem),
        "ortho": str(a.ortho) if a.ortho else None,
    }
    (out / "meta.json").write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta))


if __name__ == "__main__":
    main()
