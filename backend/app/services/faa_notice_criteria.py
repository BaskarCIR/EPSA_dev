"""FAA Notice Criteria (14 CFR 77.9) pre-screen for a project site (DDR "FAA Notice Criterion").

Follows the CIR method in artifacts/DDR-newsections-addition/FAA Notice Criterion Obstruction
Evaluation (README_faa_ddr_notice_check.md): every vertex of the project boundary is sent to the
FAA OE/AAA Notice Criteria Tool, which returns the official exceeds / does-not-exceed decision.
The decision cannot be computed locally (it includes approach, NAVAID and radar criteria the FAA
does not publish). If any point exceeds, notice is required.

  POST https://oeaaa.faa.gov/oeaaa/tools-api/namedOperation.do  {opName: GET_USGS_POINT}  site elevation
  POST https://oeaaa.faa.gov/oeaaa/tools-api/noticeCriteria.do                           decision

These are the endpoints the OE/AAA web page uses (undocumented, no API key). An outage is never
reported as a result: the screen returns verdict "unavailable".

Nearby airports (context only, not used for the decision) come from the FAA Aeronautical
Data Delivery Service.
"""

from __future__ import annotations

import json
import logging
import math
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Optional

import httpx
from shapely.geometry import shape
from sqlalchemy import text

logger = logging.getLogger(__name__)

FAA_TOOLS = "https://oeaaa.faa.gov/oeaaa/tools-api"
USGS_EPQS_URL = "https://epqs.nationalmap.gov/v1/json"
FAA_AIRPORTS_URL = (
    "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/US_Airport/FeatureServer/0/query"
)
FAA_RUNWAYS_URL = (
    "https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Runways/FeatureServer/0/query"
)
SOURCE = "FAA OE/AAA Notice Criteria Tool (https://oeaaa.faa.gov/oeaaa/oe3a/main/#/noticePrescreen)"

HTTP_TIMEOUT_S = 30.0
HTTP_RETRIES = 3
PARALLEL_REQUESTS = 3  # kept low for the FAA server
MAX_POINTS = 80  # boundary vertices screened; larger boundaries are simplified
TABLE_POINTS = 6  # FAA multi-point structures take 4-6 corners
CONTEXT_RADIUS_NM = 10.0
METERS_PER_NM = 1852.0
FEET_PER_METER = 3.28084

# Project type -> FAA structure type (README "Project type -> FAA structure type").
# Default heights are the CIR placeholders; pass the design height when known.
STRUCTURES: dict[str, dict[str, Any]] = {
    "solar": {
        "label": "Solar Panel", "code": "ELECTRICAL_SYSTEM$SOLAR_PANEL", "category": "ENERGY", "height_ft": 10.0,
        "proposal": "a solar plant on the project ground mount area",
    },
    "bess": {
        "label": "Power Plant", "code": "POWER_PLANT", "category": "ENERGY", "height_ft": 20.0,
        "proposal": ("a Battery Energy Storage System (BESS) on the project area "
                     "(evaluated under the FAA structure type 'Power Plant')"),
    },
    "datacenter": {
        "label": "Building", "code": "BUILDING", "category": "PROMINENT", "height_ft": 60.0,
        "proposal": ("a data center facility on the project area "
                     "(evaluated under the FAA structure type 'Building')"),
    },
}

TECHNOLOGY_LABELS = {"solar": "Solar PV", "bess": "BESS", "datacenter": "Data Center"}

# Verdict wording follows the FAA tool's (noticeCriteria.html), restated in the third person for the report.
MSG_NOT_REQUIRED = ("Based on the screening results, filing notice with the FAA is not required for the "
                    "proposed structures.")
MSG_REQUIRED = ("Based on the screening results, notice should be filed with the FAA for the proposed structures. "
                "Notice is to be submitted at least 45 days before the start of the proposed construction or "
                "alteration, or before an application for a construction permit is filed, whichever is earliest.")
MSG_ENERGY = ("The proposed structures are classified as Energy structures. Once notice is filed with the FAA, the "
              "submission is referred to the Department of Defense (DOD) for formal review during the aeronautical "
              "study. Before notice is filed, an Informal Review of the project may be requested from the DOD "
              "Energy Siting Clearinghouse.")


class FAAServiceUnavailable(RuntimeError):
    """The FAA (or USGS elevation) service could not be reached; no result is produced."""


# ----------------------------------------------------------------------------- HTTP
def _post_json(client: httpx.Client, url: str, payload: dict[str, Any]) -> Any:
    last: Optional[Exception] = None
    for attempt in range(HTTP_RETRIES):
        try:
            response = client.post(url, json=payload)
            response.raise_for_status()
            # The FAA maintenance notification comes back as HTML with HTTP 200.
            if "json" not in response.headers.get("content-type", "") and not response.text.lstrip().startswith(("[", "{")):
                raise FAAServiceUnavailable("FAA OE/AAA returned a non-JSON (maintenance) page")
            return response.json()
        except Exception as exc:  # retried, then surfaced as unavailable
            last = exc
            time.sleep(1.5 * (attempt + 1))
    raise FAAServiceUnavailable(str(last))


def _get_json(client: httpx.Client, url: str, params: dict[str, Any]) -> Any:
    response = client.get(url, params=params)
    response.raise_for_status()
    data = response.json()
    # ArcGIS reports failures (e.g. 429 quota) as HTTP 200 with an error body.
    if isinstance(data, dict) and data.get("error"):
        raise RuntimeError(f"{url}: {data['error'].get('message') or data['error']}")
    return data


# ----------------------------------------------------------------------------- site points
def site_points(site_geometry: dict[str, Any], max_points: int = MAX_POINTS) -> list[dict[str, Any]]:
    """Boundary vertices (all exterior rings) labelled P1..Pn, simplified to at most max_points."""
    geom = shape(site_geometry)
    tolerance = 0.0
    while True:
        g = geom.simplify(tolerance, preserve_topology=True) if tolerance else geom
        polys = list(getattr(g, "geoms", [g]))
        coords: list[tuple[float, float]] = []
        for poly in polys:
            ring = list(poly.exterior.coords)[:-1]
            coords.extend((round(x, 7), round(y, 7)) for x, y in ring)
        coords = list(dict.fromkeys(coords))
        if len(coords) <= max_points:
            break
        tolerance = tolerance * 2 if tolerance else 1e-5
    if len(coords) < 4:  # FAA multi-point structures need 4-6 points: use the bounding box corners
        minx, miny, maxx, maxy = geom.bounds
        coords = [(minx, miny), (maxx, miny), (maxx, maxy), (minx, maxy)]
    return [{"label": f"P{i + 1}", "lat": lat, "lon": lon} for i, (lon, lat) in enumerate(coords)]


def _hull(pts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convex hull (monotone chain) of point dicts, counter-clockwise."""
    ordered = sorted(pts, key=lambda p: (p["lon"], p["lat"]))

    def cross(o, a, b):
        return (a["lon"] - o["lon"]) * (b["lat"] - o["lat"]) - (a["lat"] - o["lat"]) * (b["lon"] - o["lon"])

    lower: list[dict[str, Any]] = []
    upper: list[dict[str, Any]] = []
    for p in ordered:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(ordered):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def representative_points(rows: list[dict[str, Any]], k: int = TABLE_POINTS) -> list[dict[str, Any]]:
    """k corners that best keep the outline (hull, then drop the least-area vertex), always keeping
    the highest point and any exceeding point. Keeps the original order."""
    if len(rows) <= k:
        return rows
    hull = _hull(rows)

    def area(a, b, c):
        return abs((b["lon"] - a["lon"]) * (c["lat"] - a["lat"]) - (c["lon"] - a["lon"]) * (b["lat"] - a["lat"]))

    must = [max(rows, key=lambda r: r["amsl_ft"])] + [r for r in rows if r["exceeds"]]
    extra = [r for r in dict.fromkeys(map(id, must)) if r not in {id(p) for p in hull}]
    target = max(k - len(extra), 3)
    while len(hull) > target:
        i = min(range(len(hull)), key=lambda j: area(hull[j - 1], hull[j], hull[(j + 1) % len(hull)]))
        hull.pop(i)
    keep = {id(p) for p in hull} | {id(r) for r in must}
    return [r for r in rows if id(r) in keep]


# ----------------------------------------------------------------------------- FAA calls
def _site_elevation_ft(client: httpx.Client, lat: float, lon: float) -> tuple[float, str]:
    """Ground elevation as the FAA tool uses it (USGS 3DEP via FAA), USGS EPQS as fallback."""
    try:
        value = _post_json(client, f"{FAA_TOOLS}/namedOperation.do", {"opName": "GET_USGS_POINT", "lat": lat, "lon": lon})
        if isinstance(value, dict) and value.get("value") is not None:
            return float(value["value"]), "FAA GET_USGS_POINT (USGS 3DEP)"
    except FAAServiceUnavailable:
        pass
    try:
        data = _get_json(client, USGS_EPQS_URL, {"x": lon, "y": lat, "units": "Feet", "wkid": 4326, "includeDate": "false"})
    except Exception as exc:
        raise FAAServiceUnavailable(f"USGS elevation unavailable: {exc}") from exc
    value = data.get("value") if isinstance(data, dict) else None
    if value is None or float(value) < -1000:
        raise FAAServiceUnavailable("USGS elevation unavailable")
    return float(value), "USGS EPQS (3DEP)"


def _notice_exceeds(client: httpx.Client, lat: float, lon: float, site_elev_ft: float, height_ft: float, code: str) -> bool:
    payload = {
        "lat": lat, "lon": lon, "siteElevation": site_elev_ft, "structureHeight": height_ft,
        "heightAdjustment": 0, "datum": "WGS 84", "traverseway": "NO", "onAirport": False,
        "radarType": "NOTICE_CRITERIA_GROUP", "structureType": code,
    }
    result = _post_json(client, f"{FAA_TOOLS}/noticeCriteria.do", payload)
    if not isinstance(result, list) or not result or "EXCEEDENCE" not in result[0]:
        raise FAAServiceUnavailable(f"unexpected FAA response: {str(result)[:120]}")
    return bool(result[0]["EXCEEDENCE"])


def _screen_structure(client: httpx.Client, points: list[dict[str, Any]], elevations: dict, structure: dict, height_ft: float) -> dict[str, Any]:
    def one(p):
        elev = round(elevations[(p["lat"], p["lon"])][0])
        exceeds = _notice_exceeds(client, p["lat"], p["lon"], elev, height_ft, structure["code"])
        return {**p, "height_ft": height_ft, "site_elev_ft": elev, "amsl_ft": elev + height_ft, "exceeds": exceeds}

    with ThreadPoolExecutor(max_workers=PARALLEL_REQUESTS) as pool:
        rows = list(pool.map(one, points))
    required = any(r["exceeds"] for r in rows)
    return {
        "faa_structure_type": structure["label"],
        "faa_structure_code": structure["code"],
        "faa_category": structure["category"],
        "height_ft": height_ft,
        "points_screened": len(rows),
        "points_exceeding": sum(r["exceeds"] for r in rows),
        "exceeding_labels": [r["label"] for r in rows if r["exceeds"]],
        "table_points": representative_points(rows),
        "highest_point": max(rows, key=lambda r: r["amsl_ft"]),
        "site_elev_min_ft": min(r["site_elev_ft"] for r in rows),
        "site_elev_max_ft": max(r["site_elev_ft"] for r in rows),
        "notice_required": required,
        "verdict": MSG_REQUIRED if required else MSG_NOT_REQUIRED,
    }


# ----------------------------------------------------------------------------- context
def _distance_nm(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a)) / METERS_PER_NM


def _direction(lat1: float, lon1: float, lat2: float, lon2: float) -> str:
    y = math.sin(math.radians(lon2 - lon1)) * math.cos(math.radians(lat2))
    x = (math.cos(math.radians(lat1)) * math.sin(math.radians(lat2))
         - math.sin(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.cos(math.radians(lon2 - lon1)))
    bearing = (math.degrees(math.atan2(y, x)) + 360) % 360
    names = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]
    return names[int((bearing + 11.25) // 22.5) % 16]


_FACILITY_TYPES = {"AD": "Airport", "HP": "Heliport", "SP": "Seaplane Base", "GL": "Gliderport",
                   "UL": "Ultralight", "BP": "Balloonport"}


def nearby_airports(client: httpx.Client, lat: float, lon: float, radius_nm: float = CONTEXT_RADIUS_NM) -> list[dict[str, Any]]:
    """Operational airports within radius_nm, nearest first (descriptive only); heliports are not shown."""
    data = _get_json(client, FAA_AIRPORTS_URL, {
        "where": "OPERSTATUS <> 'CLOSED'", "geometry": f"{lon},{lat}", "geometryType": "esriGeometryPoint",
        "inSR": 4326, "spatialRel": "esriSpatialRelIntersects", "distance": radius_nm * METERS_PER_NM,
        "units": "esriSRUnit_Meter", "outFields": "GLOBAL_ID,IDENT,NAME,TYPE_CODE,PRIVATEUSE,MIL_CODE",
        "returnGeometry": "true", "outSR": 4326, "f": "json",
    })
    airports = []
    for feature in data.get("features") or []:
        a, g = feature.get("attributes") or {}, feature.get("geometry") or {}
        if "x" not in g or a.get("TYPE_CODE") == "HP":
            continue
        nm = _distance_nm(lat, lon, g["y"], g["x"])
        airports.append({
            "global_id": a.get("GLOBAL_ID"), "id": a.get("IDENT"), "name": a.get("NAME"),
            "type": _FACILITY_TYPES.get(a.get("TYPE_CODE"), a.get("TYPE_CODE") or "-"),
            "use": "Military" if (a.get("MIL_CODE") or "").upper() == "MIL" else ("Private" if a.get("PRIVATEUSE") in (1, "1") else "Public"),
            "longest_runway_ft": None, "distance_nm": round(nm, 1), "distance_mi": round(nm * 1.15078, 2),
            "direction": _direction(lat, lon, g["y"], g["x"]),
            "lat": g["y"], "lon": g["x"],
        })
    airports.sort(key=lambda x: x["distance_nm"])
    ids = [x["global_id"] for x in airports if x["global_id"] and x["type"] == "Airport"]
    if ids:
        quoted = ",".join("'" + i.replace("'", "''") + "'" for i in ids)
        runways = _get_json(client, FAA_RUNWAYS_URL, {
            "where": f"AIRPORT_ID IN ({quoted})", "outFields": "AIRPORT_ID,LENGTH,DIM_UOM",
            "returnGeometry": "false", "f": "json",
        })
        longest: dict[str, float] = {}
        for feature in runways.get("features") or []:
            r = feature.get("attributes") or {}
            length = float(r.get("LENGTH") or 0) * (1 if (r.get("DIM_UOM") or "FT").upper() == "FT" else FEET_PER_METER)
            longest[r.get("AIRPORT_ID")] = max(longest.get(r.get("AIRPORT_ID"), 0), length)
        for x in airports:
            if x["global_id"] in longest:
                x["longest_runway_ft"] = round(longest[x["global_id"]])
    for x in airports:
        x.pop("global_id", None)
    return airports


def _display_name(name: Optional[str]) -> Optional[str]:
    """NASR names are upper case ("SAN ANGELO RGNL/MATHIS FLD"); title-case them for the report."""
    return name.title() if name and name.isupper() else name


def airports_from_runways(conn, runway_table: str, lat: float, lon: float,
                          radius_nm: float = CONTEXT_RADIUS_NM, use: Optional[str] = None,
                          limit: int = 50) -> list[dict[str, Any]]:
    """Airports with a runway within radius_nm (heliports excluded), nearest first, from the FAA NASR runway table.

    The table has one row per runway with the airport's attributes repeated; airports are grouped
    by airport_id, distance is to the nearest runway and direction to the airport's runway centre.
    """
    from app.services.section_data_source_resolver import assert_safe_qualified_table

    table = assert_safe_qualified_table(runway_table)
    meters = radius_nm * METERS_PER_NM
    use_clause = "AND r.airport_use = :use" if use else ""
    rows = conn.execute(text(f"""
        WITH pt AS (SELECT ST_SetSRID(ST_MakePoint(:lon, :lat), 4326) AS geom)
        SELECT r.airport_id, max(r.airport_name) AS name, max(r.airport_type) AS type, max(r.airport_use) AS use,
               max(r.length_ft) AS longest_runway_ft,
               min(ST_Distance(r.geom::geography, pt.geom::geography)) AS distance_m,
               ST_Y(ST_Centroid(ST_Collect(r.geom))) AS lat, ST_X(ST_Centroid(ST_Collect(r.geom))) AS lon,
               ST_AsGeoJSON(ST_Collect(r.geom), 6) AS runways
        FROM {table} r CROSS JOIN pt
        WHERE r.geom && ST_Expand(pt.geom, :pad_deg)
          AND ST_DWithin(r.geom::geography, pt.geom::geography, :meters) {use_clause}
          AND r.airport_type IS DISTINCT FROM 'Heliport'
        GROUP BY r.airport_id
        ORDER BY distance_m
        LIMIT :limit
    """), {"lat": lat, "lon": lon, "meters": meters, "use": use, "limit": limit,
           "pad_deg": meters / 111_320.0 / max(0.2, math.cos(math.radians(lat))) * 1.1}).mappings().all()
    return [{
        "id": r["airport_id"], "name": _display_name(r["name"]), "type": r["type"] or "-", "use": r["use"] or "-",
        "longest_runway_ft": round(r["longest_runway_ft"]) if r["longest_runway_ft"] else None,
        "distance_nm": round(r["distance_m"] / METERS_PER_NM, 1),
        "distance_mi": round(r["distance_m"] / 1609.344, 2),
        "direction": _direction(lat, lon, r["lat"], r["lon"]),
        "lat": r["lat"], "lon": r["lon"],
        "runways": json.loads(r["runways"]) if r.get("runways") else None,
    } for r in rows]


def db_nearby_airports(lat: float, lon: float, radius_nm: float = CONTEXT_RADIUS_NM,
                       use: Optional[str] = None, limit: int = 50) -> list[dict[str, Any]]:
    """airports_from_runways on the configured runway table (raises when it is unreadable)."""
    from app.core.database import SessionLocal
    from app.services.section_data_source_resolver import section_data_source_resolver

    table = section_data_source_resolver.get_table_sync("US", "aviation_communication_compliance", "runways")
    db = SessionLocal()
    try:
        return airports_from_runways(db, table, lat, lon, radius_nm, use=use, limit=limit)
    finally:
        db.close()


# ----------------------------------------------------------------------------- DDR text
def _join(items: list[str]) -> str:
    items = list(dict.fromkeys(items))
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def build_notice_criteria_summary(result: dict[str, Any]) -> str:
    intro = ("The Notice Criteria screen summarizes the filing requirements specified in Title 14 of the Code of "
             "Federal Regulations Part 77.9 Notice Criteria. The results indicate whether any point exceeds "
             "the criteria, which would require notice to be filed with the FAA.")
    if result.get("verdict") == "unavailable":
        return intro + (" The FAA Notice Criteria Tool could not be reached when this report was generated, so no "
                        "result was produced. The screen should be repeated with the FAA Notice Criteria Tool "
                        "before construction.")
    structures = result.get("structures") or []
    proposals = _join([s["proposal"] for s in structures])
    if result.get("verdict") == "not_required":
        body = (f" As per the FAA Notice Criterion tool, proposing {proposals} should not exceed the notice criteria "
                "set forth by FAA.\n\nAccording to the FAA Notice Criteria Tool, the proposed structure does not "
                "exceed the notice criteria. Therefore, there is no need to file an application with the FAA 45 "
                "days prior to construction.")
    else:
        flagged = [s for s in structures if s["notice_required"]]
        body = ("\n\nAccording to the FAA Notice Criteria Tool, the proposed "
                + _join([f"{s['faa_structure_type'].lower()} structure ({s['points_exceeding']} of "
                         f"{s['points_screened']} points)" for s in flagged])
                + " exceed the notice criteria. Therefore, notice must be filed with the FAA (Form 7460-1) at least "
                "45 days before the start of construction or the date an application for a construction permit is "
                "filed, whichever is earliest.")
    if structures:
        # One sentence for every technology: they share the boundary points and site elevations.
        tallest = max(structures, key=lambda s: s["highest_point"]["amsl_ft"])
        hp = tallest["highest_point"]
        screened = _join([f"{TECHNOLOGY_LABELS.get(s.get('project_type'), s['faa_structure_type'])} as "
                          f"'{s['faa_structure_type']}' at {s['height_ft']:g} ft AGL" for s in structures])
        body += (f" All points of the project boundary were screened for {screened}; "
                 f"site elevations range from {tallest['site_elev_min_ft']} ft to {tallest['site_elev_max_ft']} ft "
                 f"AMSL, so the tallest structure reaches {hp['amsl_ft']:g} ft AMSL ({hp['label']}).")
    airports = result.get("nearby_airports") or []
    if airports:
        nearest = airports[0]
        public = next((a for a in airports if a["use"] == "Public" and a["type"] == "Airport"), None)
        facilities = "is 1 airport" if len(airports) == 1 else f"are {len(airports)} airports"
        body += (f"\n\nThere {facilities} within {CONTEXT_RADIUS_NM:g} nautical miles "
                 f"of the site. The nearest is {nearest['name']} ({nearest['id']}), a {nearest['use'].lower()}-use "
                 f"{nearest['type'].lower()} approximately {nearest['distance_mi']:g} miles {nearest['direction']} of "
                 "the site.")
        if public and public is not nearest:
            body += (f" The nearest public-use airport is {public['name']} ({public['id']}), approximately "
                     f"{public['distance_mi']:g} miles {public['direction']} of the site.")
    elif result.get("airports_checked"):
        body += f"\n\nNo airports were identified within {CONTEXT_RADIUS_NM:g} nautical miles of the site."
    body += (" It should be noted that the tool does not exempt projects from filing for FAA approval; it is "
             "advisable to confirm with the FAA before construction begins.")
    return intro + body


# ----------------------------------------------------------------------------- entry point
def screen_notice_criteria(
    site_geometry: dict[str, Any],
    project_types: str | list[str],
    heights_ft: Optional[dict[str, float]] = None,
) -> dict[str, Any]:
    """Run the FAA pre-screen for every technology of the project (a hybrid screens each)."""
    if isinstance(project_types, str):
        project_types = [project_types]
    types = [t for t in (project_types or ["solar"]) if t in STRUCTURES] or ["solar"]
    points = site_points(site_geometry)
    centroid = shape(site_geometry).centroid
    result: dict[str, Any] = {
        "source": SOURCE,
        "run_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "structures": [],
        "nearby_airports": [],
        "airports_checked": False,
        "notes": [],
    }
    with httpx.Client(timeout=HTTP_TIMEOUT_S) as client:
        try:
            with ThreadPoolExecutor(max_workers=PARALLEL_REQUESTS) as pool:
                elevs = list(pool.map(lambda p: _site_elevation_ft(client, p["lat"], p["lon"]), points))
            elevations = {(p["lat"], p["lon"]): e for p, e in zip(points, elevs)}
            for t in types:
                structure = STRUCTURES[t]
                height = float((heights_ft or {}).get(t) or structure["height_ft"])
                screened = _screen_structure(client, points, elevations, structure, height)
                result["structures"].append({"project_type": t, "proposal": structure["proposal"], **screened})
            result["elevation_source"] = sorted({e[1] for e in elevs})
        except FAAServiceUnavailable as exc:
            logger.warning("FAA notice criteria unavailable: %s", exc)
            result.update({"verdict": "unavailable", "structures": []})
            result["notes"].append("FAA service unavailable - no result produced.")
            result["analysis_summary"] = build_notice_criteria_summary(result)
            return result
        try:
            result["nearby_airports"] = db_nearby_airports(centroid.y, centroid.x)
            result["airports_source"] = "FAA NASR runways"
            result["airports_checked"] = True
        except Exception as exc:
            logger.warning("Runway table unavailable, using the FAA airports service: %s", exc)
            try:
                result["nearby_airports"] = nearby_airports(client, centroid.y, centroid.x)
                result["airports_checked"] = True
            except Exception as exc:
                logger.warning("FAA nearby airports unavailable: %s", exc)
                result["notes"].append("Nearby airport context unavailable.")

    # Every screened boundary point with its elevation and whether any technology exceeds there (map).
    exceeding = {label for s in result["structures"] for label in s.get("exceeding_labels") or []}
    if result["structures"]:
        result["screened_points"] = [
            {**p, "site_elev_ft": round(elevations[(p["lat"], p["lon"])][0]), "exceeds": p["label"] in exceeding}
            for p in points
        ]
    result["context_radius_nm"] = CONTEXT_RADIUS_NM
    required = any(s["notice_required"] for s in result["structures"])
    result["verdict"] = "required" if required else "not_required"
    result["verdict_text"] = MSG_REQUIRED if required else MSG_NOT_REQUIRED
    if any(s["faa_category"] == "ENERGY" for s in result["structures"]):
        result["energy_note"] = MSG_ENERGY
    result["analysis_summary"] = build_notice_criteria_summary(result)
    return result
