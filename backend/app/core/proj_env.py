"""Keep rasterio on a PROJ database it can read.

On machines with PostGIS installed, PROJ_LIB / PROJ_DATA often point at PostGIS's own
proj.db, which is older than the PROJ inside rasterio's wheels. rasterio then cannot resolve
any EPSG code ("proj.db contains DATABASE.LAYOUT.VERSION.MINOR = 2 whereas a number >= 6 is
expected"), and everything that clips or reprojects a raster fails (topography, tree canopy,
the wind raster fallback). When the configured database is older than rasterio's bundled one,
point PROJ at the bundled data. A compatible or unset configuration is left alone.
"""

from __future__ import annotations

import logging
import os
import sqlite3
from typing import Optional, Tuple

logger = logging.getLogger(__name__)


def _layout_version(proj_dir: Optional[str]) -> Optional[Tuple[int, int]]:
    path = os.path.join(proj_dir, "proj.db") if proj_dir else None
    if not path or not os.path.isfile(path):
        return None
    try:
        with sqlite3.connect(f"file:{path}?mode=ro", uri=True) as conn:
            rows = dict(conn.execute(
                "SELECT key, value FROM metadata WHERE key LIKE 'DATABASE.LAYOUT.VERSION.%'").fetchall())
        return int(rows["DATABASE.LAYOUT.VERSION.MAJOR"]), int(rows["DATABASE.LAYOUT.VERSION.MINOR"])
    except Exception:
        return None


def bundled_proj_dir() -> Optional[str]:
    try:
        import importlib.util

        spec = importlib.util.find_spec("rasterio")
    except Exception:
        return None
    if not spec or not spec.origin:
        return None
    path = os.path.join(os.path.dirname(spec.origin), "proj_data")
    return path if os.path.isdir(path) else None


def ensure_compatible_proj_data() -> Optional[str]:
    """Point PROJ at rasterio's data when the configured proj.db is older. Returns the dir used, if changed."""
    bundled = bundled_proj_dir()
    bundled_version = _layout_version(bundled)
    if not bundled_version:
        return None
    configured = os.environ.get("PROJ_DATA") or os.environ.get("PROJ_LIB")
    configured_version = _layout_version(configured)
    if configured is None or configured_version is None or configured_version >= bundled_version:
        return None
    os.environ["PROJ_DATA"] = bundled
    os.environ["PROJ_LIB"] = bundled
    try:  # rasterio may already be imported; tell its PROJ context too
        import sys

        if "rasterio" in sys.modules:
            from rasterio.env import set_proj_data_search_path

            set_proj_data_search_path(bundled)
    except Exception:
        pass
    logger.warning("PROJ data at %s (layout %s) is older than rasterio's (%s); using %s",
                   configured, configured_version, bundled_version, bundled)
    return bundled
