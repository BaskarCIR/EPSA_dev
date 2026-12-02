"""Stack the four ASCE 7-22 basic wind speed rasters into one 4-band GeoTIFF.

Band n = Risk Category n (I-IV), 3-second gust in mph at 33 ft, Exposure C:

    band 1  RC I    MRI   300 yr
    band 2  RC II   MRI   700 yr
    band 3  RC III  MRI 1,700 yr
    band 4  RC IV   MRI 3,000 yr

The source rasters share a 999.9 m pixel and west edge but not their north
edge (they are offset by fractions of a pixel), and their CRS is a LOCAL_CS
only named "WGS 84 / Pseudo-Mercator". Each band is therefore resampled
(nearest) onto one grid snapped to the RC II raster over the union extent,
and written with a real EPSG:3857 definition so GeoServer needs no forced SRS.

Usage (backend venv, needs rasterio):
    python scripts/geoserver/build_asce722_wind_stack.py <input_dir> <output.tif>
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import rasterio
from rasterio.enums import Resampling
from rasterio.transform import Affine
from rasterio.vrt import WarpedVRT
from rasterio.windows import Window

BANDS = (
    ("RC_I", "ASCE722_Wind_RC_I_MRI300_Vmph.tif", "Risk Category I (MRI 300 yr)"),
    ("RC_II", "ASCE722_Wind_RC_II_MRI700_Vmph.tif", "Risk Category II (MRI 700 yr)"),
    ("RC_III", "ASCE722_Wind_RC_III_MRI1700_Vmph.tif", "Risk Category III (MRI 1,700 yr)"),
    ("RC_IV", "ASCE722_Wind_RC_IV_MRI3000_Vmph.tif", "Risk Category IV (MRI 3,000 yr)"),
)
CRS = "EPSG:3857"
NODATA = 0.0
BLOCK = 512


def _target_grid(sources: list[Path]) -> tuple[Affine, int, int]:
    """Union extent of all sources, snapped to the RC II pixel grid."""
    with rasterio.open(sources[1]) as ref:
        res, origin_x, origin_y = ref.transform.a, ref.transform.c, ref.transform.f
    lefts, bottoms, rights, tops = [], [], [], []
    for path in sources:
        with rasterio.open(path) as src:
            b = src.bounds
            lefts.append(b.left), bottoms.append(b.bottom), rights.append(b.right), tops.append(b.top)
    left = origin_x + math.floor((min(lefts) - origin_x) / res) * res
    top = origin_y + math.ceil((max(tops) - origin_y) / res) * res
    width = math.ceil((max(rights) - left) / res)
    height = math.ceil((top - min(bottoms)) / res)
    return Affine(res, 0.0, left, 0.0, -res, top), width, height


def build(input_dir: Path, output: Path) -> None:
    sources = [input_dir / name for _, name, _ in BANDS]
    transform, width, height = _target_grid(sources)
    profile = {
        "driver": "GTiff",
        "dtype": "float32",
        "count": len(BANDS),
        "width": width,
        "height": height,
        "crs": CRS,
        "transform": transform,
        "nodata": NODATA,
        "tiled": True,
        "blockxsize": BLOCK,
        "blockysize": BLOCK,
        "compress": "deflate",
        "predictor": 3,
        "interleave": "band",
        "BIGTIFF": "IF_SAFER",
    }
    with rasterio.open(output, "w", **profile) as dst:
        for band_index, ((key, _, description), path) in enumerate(zip(BANDS, sources), start=1):
            with rasterio.open(path) as src, WarpedVRT(
                src,
                src_crs=CRS,
                crs=CRS,
                transform=transform,
                width=width,
                height=height,
                resampling=Resampling.nearest,
                nodata=NODATA,
                src_nodata=NODATA,
            ) as vrt:
                for row in range(0, height, BLOCK):
                    for col in range(0, width, BLOCK):
                        window = Window(col, row, min(BLOCK, width - col), min(BLOCK, height - row))
                        dst.write(vrt.read(1, window=window), band_index, window=window)
            dst.set_band_description(band_index, key)
            dst.update_tags(band_index, description=description, units="mph",
                            standard="ASCE 7-22 basic wind speed, 3-s gust at 33 ft, Exposure C")
            print(f"band {band_index}: {key} <- {path.name}")
        dst.update_tags(source="ASCE 7-22 Hazard Tool wind rasters", bands="RC_I,RC_II,RC_III,RC_IV")
    with rasterio.open(output, "r+") as dst:
        dst.build_overviews([2, 4, 8, 16, 32], Resampling.nearest)
        dst.update_tags(ns="rio_overview", resampling="nearest")
    print(f"wrote {output} ({width} x {height}, 4 bands)")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    build(Path(sys.argv[1]), Path(sys.argv[2]))
