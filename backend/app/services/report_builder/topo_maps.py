"""USGS topographic maps of a given year around a site (Appendix C "Historical Topographic Maps").

Two USGS collections cover the years:

- the Historical Topographic Map Collection (scanned maps, 1880s to about 2006), served by
  Esri's "USA Historical Topographic Maps" image service, which can draw one chosen sheet;
- US Topo (2009 on), published only as GeoPDF files on The National Map. The PDF's
  geospatial viewport gives the latitude and longitude of the map frame's corners, so the
  part of the sheet around the site can be cut out and placed on the report map.

Each result is a picture (data URL) with the longitude/latitude of its four corners
(top-left, top-right, bottom-right, bottom-left), as a Mapbox image source takes them.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import logging
import os
import tempfile
from collections import OrderedDict
from typing import Any, Dict, List, Optional, Sequence, Tuple

import httpx
import numpy as np

logger = logging.getLogger(__name__)

HISTORICAL_SERVICE = "https://historical1.arcgis.com/arcgis/rest/services/USA_Historical_Topographic_Maps/ImageServer"
TNM_PRODUCTS = "https://tnmaccess.nationalmap.gov/api/v1/products"
US_TOPO_DATASETS = "US Topo Historical,US Topo Current"

# Longest side of a cut-out, in pixels.
_MAX_PIXELS = 2400

Bbox = Tuple[float, float, float, float]  # west, south, east, north
Corners = List[List[float]]  # [[lng, lat] x4]: top-left, top-right, bottom-right, bottom-left


class TopoMapsUnavailable(Exception):
    """No map of that year, or the map services could not be reached."""


# --------------------------------------------------------------------------- choosing maps


def _year_of(value: Any) -> Optional[int]:
    try:
        return int(str(value)[:4])
    except (TypeError, ValueError):
        return None


def pick_historical(records: Sequence[Dict[str, Any]], year: int) -> List[Dict[str, Any]]:
    """Sheets of the year (map date, else print year) at the most detailed scale, one per map name."""
    for field in ("DateCurrent", "Imprint_Year"):
        dated = [r for r in records if _year_of(r.get(field)) == year]
        if dated:
            scale = min(int(r.get("Map_Scale") or 10**9) for r in dated)
            best: Dict[str, Dict[str, Any]] = {}
            for r in dated:
                if int(r.get("Map_Scale") or 10**9) != scale:
                    continue
                name = str(r.get("Map_Name") or "")
                if name not in best or (r.get("Imprint_Year") or 0) > (best[name].get("Imprint_Year") or 0):
                    best[name] = r
            return list(best.values())
    return []


def pick_us_topo(items: Sequence[Dict[str, Any]], year: int) -> List[Dict[str, Any]]:
    """The latest US Topo edition of the year for each quadrangle."""
    best: Dict[str, Dict[str, Any]] = {}
    for item in items:
        if _year_of(item.get("publicationDate")) != year or not str(item.get("downloadURL", "")).lower().endswith(".pdf"):
            continue
        quad = _quad_name(item)
        if quad not in best or str(item.get("publicationDate")) > str(best[quad].get("publicationDate")):
            best[quad] = item
    return list(best.values())


def _quad_name(item: Dict[str, Any]) -> str:
    """"Abbott, TX" from "USGS US Topo 7.5-minute map for Abbott, TX 2019"."""
    title = str(item.get("title") or "")
    name = title.split(" for ", 1)[-1]
    parts = name.rsplit(" ", 1)
    return parts[0] if len(parts) == 2 and parts[1].isdigit() else name


def available_years(records: Sequence[Dict[str, Any]], items: Sequence[Dict[str, Any]]) -> List[int]:
    years = {_year_of(r.get("DateCurrent")) for r in records} | {_year_of(i.get("publicationDate")) for i in items}
    return sorted(y for y in years if y)


def _sheet_names(names: Sequence[str]) -> str:
    """'Abbott, Malone and Peoria, TX' rather than repeating the state after each sheet."""
    names = sorted(dict.fromkeys(names))
    states = {n.rsplit(", ", 1)[1] for n in names if ", " in n}
    if len(names) > 1 and len(states) == 1 and all(", " in n for n in names):
        bare = [n.rsplit(", ", 1)[0] for n in names]
        return f"{', '.join(bare[:-1])} and {bare[-1]}, {states.pop()}"
    return " and ".join(names)


def describe(maps: Sequence[Dict[str, Any]], year: int) -> str:
    """'USGS US Topo 7.5-minute map, Abbott, TX (2019), 1:24,000' for the note."""
    if not maps:
        return ""
    names = _sheet_names([m["name"] for m in maps])
    if maps[0]["kind"] == "us-topo":
        return f"USGS US Topo 7.5-minute map{'s' if len(maps) > 1 else ''}, {names} ({year}), 1:24,000"
    scale = f"1:{maps[0]['scale']:,}"
    return f"USGS historical topographic map{'s' if len(maps) > 1 else ''}, {names} ({year}), {scale}"


# --------------------------------------------------------------------------- geometry


def fit_affine(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """3x2 affine matrix A with [x, y, 1] @ A ~ dst, by least squares."""
    ones = np.ones((len(src), 1))
    matrix, *_ = np.linalg.lstsq(np.hstack([src, ones]), dst, rcond=None)
    return matrix


def apply_affine(matrix: np.ndarray, points: np.ndarray) -> np.ndarray:
    return np.hstack([points, np.ones((len(points), 1))]) @ matrix


def geo_viewport(page: Any, doc: Any) -> Optional[Tuple[np.ndarray, np.ndarray]]:
    """The map frame's corners as (lng/lat points, PyMuPDF page points) from the PDF's geospatial viewport."""
    import re

    kind, value = doc.xref_get_key(page.xref, "VP")
    if kind != "array":
        return None
    height = page.mediabox.height
    best = None
    # Each viewport: /BBox [x0 y0 x1 y1] then /Measure n 0 R; the largest one is the map.
    for bbox_text, measure in re.findall(r"/BBox\s*\[([^\]]+)\]\s*/Measure\s+(\d+)\s+0\s+R", value):
        x0, y0, x1, y1 = (float(v) for v in bbox_text.split())
        obj = doc.xref_object(int(measure))
        gpts = re.search(r"/GPTS\s*\[([^\]]+)\]", obj)
        lpts = re.search(r"/LPTS\s*\[([^\]]+)\]", obj)
        if not gpts or not lpts:
            continue
        g = np.array([float(v) for v in gpts.group(1).split()]).reshape(-1, 2)[:, ::-1]  # lat,lng -> lng,lat
        l = np.array([float(v) for v in lpts.group(1).split()]).reshape(-1, 2)
        # LPTS are fractions of the viewport box; PDF y runs up, PyMuPDF's down.
        px = x0 + l[:, 0] * (x1 - x0)
        py = height - (y0 + l[:, 1] * (y1 - y0))
        area = abs((x1 - x0) * (y1 - y0))
        if best is None or area > best[0]:
            best = (area, g, np.column_stack([px, py]))
    return (best[1], best[2]) if best else None


def lgi_viewport(page: Any, doc: Any) -> Optional[Tuple[np.ndarray, np.ndarray]]:
    """The page's corners as (lng/lat points, PyMuPDF page points) from an older GeoPDF's LGIDict.

    US Topo sheets made before about 2017 give a matrix (CTM) taking PDF points to UTM metres
    (NAD83) instead of corner coordinates.
    """
    import re

    from pyproj import Transformer

    kind, value = doc.xref_get_key(page.xref, "LGIDict")
    if kind == "null":
        return None
    # A sheet has one LGIDict per georeferenced part: the map ("Map Layers", "UTM Grid and
    # Projection") and small insets ("Quadrangle Location" …). Use the map's: labelled
    # "Map Layers" if there is one, else any at map scale (about 8.5 m per PDF point at 1:24,000).
    chosen = None
    for part in re.split(r"(?=<<\s*/Type\s*/LGIDict)", value):
        ctm = re.search(r"/CTM\s*\[((?:\s*\(?[-\d.eE]+\)?){6})\s*\]", part)
        zone = re.search(r"/Zone\s+(\d+)", part)
        if not ctm or not zone:
            continue
        numbers = [float(v) for v in re.findall(r"[-\d.eE]+", ctm.group(1))]
        if not 1 <= abs(numbers[0]) <= 100:
            continue
        if chosen is None or "/Description(Map Layers)" in part:
            chosen = (numbers, int(zone.group(1)), part)
    if chosen is None:
        return None
    (a, b, c, d, e, f), zone, value = chosen
    south = "/Hemisphere(S)" in value
    epsg = (32700 if south else 26900 if zone <= 23 else 32600) + zone
    to_geo = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
    width, height = page.mediabox.width, page.mediabox.height
    pdf = np.array([[0, 0], [width, 0], [width, height], [0, height], [width / 2, height / 2]])
    utm_x = a * pdf[:, 0] + c * pdf[:, 1] + e
    utm_y = b * pdf[:, 0] + d * pdf[:, 1] + f
    lng, lat = to_geo.transform(utm_x, utm_y)
    geo = np.column_stack([lng, lat])
    if not np.isfinite(geo).all():
        return None
    return geo, np.column_stack([pdf[:, 0], height - pdf[:, 1]])


def _clip(a: Bbox, b: Bbox) -> Optional[Bbox]:
    w, s, e, n = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    return (w, s, e, n) if w < e and s < n else None


def _drop_orthoimage(doc: Any, page: Any) -> None:
    """Leave out the aerial photo under a US Topo map.

    The photo is drawn as many same-size pieces: full-width strips (9600 x 55 pixels) on
    recent sheets, 1024-pixel tiles inside a form on older ones. MuPDF ignores the
    "Orthoimage" layer's off switch when rendering, so those pieces' draw commands are removed
    from whatever draws them. A one-off image (the shaded relief) stays.
    """
    import re
    from collections import Counter, defaultdict

    images = doc.get_page_images(page.number, full=True)
    sizes = Counter((im[2], im[3]) for im in images)
    pieces: Dict[int, set] = defaultdict(set)  # drawing xref (0: the page) -> image names
    for im in images:
        if sizes[(im[2], im[3])] >= 5 and max(im[2], im[3]) >= 500:
            pieces[im[-1]].add(im[7])
    # Edge tiles are a different size from the rest but drawn by the same form.
    for im in images:
        if im[-1] in pieces and im[-1] != 0 and max(im[2], im[3]) >= 500:
            pieces[im[-1]].add(im[7])
    if sum(len(names) for names in pieces.values()) < 5:
        return
    for referencer, names in pieces.items():
        if referencer == 0:
            page.clean_contents()
            xref = page.get_contents()[0]
        else:
            xref = referencer
        pattern = re.compile(rb"/(" + b"|".join(re.escape(n.encode()) for n in names) + rb")\s+Do\b")
        doc.update_stream(xref, pattern.sub(b"", doc.xref_stream(xref)))


def render_us_topo(pdf: bytes, bbox: Bbox, quad: Bbox) -> Optional[Tuple[bytes, Corners]]:
    """The part of a US Topo sheet within ``bbox`` (and its own quadrangle) as JPEG, with its corners."""
    import fitz  # PyMuPDF

    area = _clip(bbox, quad)
    if not area:
        return None
    doc = fitz.open(stream=pdf, filetype="pdf")
    try:
        page = doc[0]
        _drop_orthoimage(doc, page)
        viewport = geo_viewport(page, doc) or lgi_viewport(page, doc)
        if viewport is None:
            return None
        geo, pts = viewport
        to_page = fit_affine(geo, pts)
        to_geo = fit_affine(pts, geo)
        w, s, e, n = area
        corners = apply_affine(to_page, np.array([[w, n], [e, n], [e, s], [w, s]]))
        x0, y0 = corners.min(axis=0)
        x1, y1 = corners.max(axis=0)
        rect = fitz.Rect(x0, y0, x1, y1) & page.rect
        if rect.is_empty:
            return None
        zoom = min(4.0, _MAX_PIXELS / max(rect.width, rect.height))
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=rect, alpha=False)
        image = pix.tobytes("jpeg", jpg_quality=85)
        box = np.array([[rect.x0, rect.y0], [rect.x1, rect.y0], [rect.x1, rect.y1], [rect.x0, rect.y1]])
        return image, apply_affine(to_geo, box).round(7).tolist()
    finally:
        doc.close()


# --------------------------------------------------------------------------- fetching

_PDF_DIR = os.path.join(tempfile.gettempdir(), "epsa-us-topo")
_PDF_LOCKS: Dict[str, asyncio.Lock] = {}
_RESULTS: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()


async def _us_topo_pdf(client: httpx.AsyncClient, url: str) -> bytes:
    """A US Topo PDF (30–60 MB), kept on disk after the first download."""
    os.makedirs(_PDF_DIR, exist_ok=True)
    path = os.path.join(_PDF_DIR, hashlib.sha1(url.encode()).hexdigest() + ".pdf")
    lock = _PDF_LOCKS.setdefault(path, asyncio.Lock())
    async with lock:
        if os.path.exists(path):
            with open(path, "rb") as f:
                return f.read()
        response = await client.get(url, timeout=300)
        response.raise_for_status()
        data = response.content
        tmp = path + ".part"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, path)
        return data


async def _historical_records(client: httpx.AsyncClient, bbox: Bbox) -> List[Dict[str, Any]]:
    response = await client.get(
        f"{HISTORICAL_SERVICE}/query",
        params={
            "where": "1=1",
            "geometry": ",".join(f"{v:.5f}" for v in bbox),
            "geometryType": "esriGeometryEnvelope",
            "inSR": "4326",
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": "OBJECTID,Map_Name,Primary_State,DateCurrent,Imprint_Year,Map_Scale",
            "returnGeometry": "false",
            "f": "json",
        },
        timeout=60,
    )
    response.raise_for_status()
    body = response.json()
    if body.get("error"):
        raise TopoMapsUnavailable(f"USGS historical topographic maps: {body['error'].get('message', 'query failed')}")
    return [f["attributes"] for f in body.get("features", [])]


async def _us_topo_items(client: httpx.AsyncClient, bbox: Bbox) -> List[Dict[str, Any]]:
    response = await client.get(
        TNM_PRODUCTS,
        params={"bbox": ",".join(f"{v:.5f}" for v in bbox), "datasets": US_TOPO_DATASETS, "max": 200},
        timeout=60,
    )
    response.raise_for_status()
    return list(response.json().get("items") or [])


def _data_url(content_type: str, data: bytes) -> str:
    return f"data:{content_type};base64,{base64.b64encode(data).decode()}"


async def topo_maps(year: int, bbox: Bbox) -> Dict[str, Any]:
    """Topographic map pictures of ``year`` around ``bbox``, with a description for the note."""
    key = f"{year}|{','.join(f'{v:.4f}' for v in bbox)}"
    if key in _RESULTS:
        _RESULTS.move_to_end(key)
        return _RESULTS[key]
    async with httpx.AsyncClient(follow_redirects=True) as client:
        try:
            records, items = await asyncio.gather(_historical_records(client, bbox), _us_topo_items(client, bbox))
        except httpx.HTTPError as err:
            raise TopoMapsUnavailable(f"USGS map services could not be reached: {err}") from err

        maps: List[Dict[str, Any]] = []
        images: List[Dict[str, Any]] = []
        us_topo = pick_us_topo(items, year)
        if us_topo:
            for item in us_topo:
                b = item.get("boundingBox") or {}
                quad = (float(b["minX"]), float(b["minY"]), float(b["maxX"]), float(b["maxY"]))
                try:
                    pdf = await _us_topo_pdf(client, str(item["downloadURL"]))
                except httpx.HTTPError as err:
                    raise TopoMapsUnavailable(f"USGS US Topo map could not be downloaded: {err}") from err
                try:
                    cut = await asyncio.to_thread(render_us_topo, pdf, bbox, quad)
                except Exception:  # one unreadable sheet should not lose its neighbours
                    logger.exception("US Topo sheet could not be drawn: %s", item.get("downloadURL"))
                    cut = None
                if cut:
                    image, corners = cut
                    images.append({"url": _data_url("image/jpeg", image), "coordinates": corners})
                    maps.append({"kind": "us-topo", "name": _quad_name(item)})
        else:
            sheets = pick_historical(records, year)
            if sheets:
                ids = [int(s["OBJECTID"]) for s in sheets]
                w, s, e, n = bbox
                width = _MAX_PIXELS
                height = max(1, round(width * (n - s) / max(e - w, 1e-9)))
                try:
                    response = await client.get(
                        f"{HISTORICAL_SERVICE}/exportImage",
                        params={
                            "bbox": f"{w},{s},{e},{n}",
                            "bboxSR": "4326",
                            "imageSR": "4326",
                            "size": f"{width},{height}",
                            "format": "jpgpng",
                            "mosaicRule": '{"mosaicMethod":"esriMosaicLockRaster","lockRasterIds":[%s]}' % ",".join(map(str, ids)),
                            "f": "image",
                        },
                        timeout=120,
                    )
                    response.raise_for_status()
                except httpx.HTTPError as err:
                    raise TopoMapsUnavailable(f"USGS historical topographic map could not be drawn: {err}") from err
                images.append({
                    "url": _data_url(response.headers.get("content-type", "image/png").split(";")[0], response.content),
                    "coordinates": [[w, n], [e, n], [e, s], [w, s]],
                })
                for sheet in sheets:
                    state = str(sheet.get("Primary_State") or "").strip()
                    maps.append({
                        "kind": "historical",
                        "name": f"{sheet.get('Map_Name')}{', ' + state if state else ''}",
                        "scale": int(sheet.get("Map_Scale") or 0),
                    })

    if not images:
        years = ", ".join(str(y) for y in available_years(records, items)) or "none"
        raise TopoMapsUnavailable(f"No USGS topographic map of {year} covers this site. Years available here: {years}")
    result = {"year": year, "description": describe(maps, year), "images": images}
    _RESULTS[key] = result
    while len(_RESULTS) > 20:
        _RESULTS.popitem(last=False)
    return result
