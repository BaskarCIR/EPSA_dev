"""Query national + state archaeological layers and build report copy."""

from __future__ import annotations

import json
import re
from typing import Any, Iterable, Optional

from sqlalchemy import text

from app.services.dataset_coverage_resolver import COVERED, UNAVAILABLE
from app.services.section_data_source_resolver import assert_safe_qualified_table

NRHP_SOURCE = "National Register of Historic Places"

_US_STATE_NAMES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas",
    "CA": "California", "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware",
    "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho",
    "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas",
    "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland",
    "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi",
    "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada",
    "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York",
    "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma",
    "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina",
    "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah",
    "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia",
    "WI": "Wisconsin", "WY": "Wyoming", "DC": "the District of Columbia",
}


def _state_display_name(admin1_code: Optional[str]) -> str:
    if not admin1_code:
        return "this state"
    return _US_STATE_NAMES.get(admin1_code.upper(), admin1_code)


def _with_article(name: str) -> str:
    text = (name or "").strip()
    if not text:
        return "this source"
    if text.lower().startswith("the "):
        return text
    return f"the {text}"


_SOURCE_DISPLAY_NAMES = {
    "maryland inventory of historic properties": "Maryland Inventory of Historic Properties",
}


def display_source_name(source: Optional[str]) -> str:
    text = (source or "").strip()
    if not text:
        return ""
    return _SOURCE_DISPLAY_NAMES.get(text.lower(), text)


def unique_sources(features: Iterable[dict[str, Any]]) -> list[str]:
    seen: list[str] = []
    for feature in features:
        props = feature.get("properties") if isinstance(feature, dict) else None
        source = None
        if isinstance(props, dict):
            source = props.get("source")
        name = display_source_name(str(source) if source else "")
        if name and name not in seen:
            seen.append(name)
    return seen


def _join_sources(sources: list[str]) -> str:
    if not sources:
        return NRHP_SOURCE
    if len(sources) == 1:
        return sources[0]
    if len(sources) == 2:
        return f"{sources[0]} and {sources[1]}"
    return f"{', '.join(sources[:-1])}, and {sources[-1]}"


_NAME_KEYS = (
    "name",
    "resource_name",
    "marker_name",
    "unit_name",
    "site_name",
    "historic_name",
    "property_name",
)
_ADDRESS_KEYS = (
    "fulladdress",
    "full_address",
    "street_address",
    "address",
    "location",
    "street",
    "site_address",
)
_CITY_KEYS = ("city", "town")
_COUNTY_KEYS = ("county",)
_TYPE_KEYS = (
    "resource_type",
    "point_type",
    "category",
    "historic_function",
    "historical_category",
    "arch_class",
    "type",
)
_ID_KEYS = (
    "propertyid",
    "property_id",
    "marker_number",
    "site_number",
    "inventory_id",
    "mihp_id",
)
_STATUS_KEYS = ("status", "condition", "extant")
_INVENTORY_ID_RE = re.compile(r"^[A-Za-z]{1,4}-[\w-]+$")


def _parse_src_attr(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        text_val = raw.strip()
        if text_val.startswith("{") or text_val.startswith("["):
            try:
                parsed = json.loads(text_val)
                return parsed if isinstance(parsed, dict) else {}
            except Exception:
                return {}
    return {}


def _first_attr(attrs: dict[str, Any], keys: tuple[str, ...]) -> Optional[str]:
    for key in keys:
        if key not in attrs:
            continue
        value = attrs.get(key)
        if value is None:
            continue
        text = str(value).strip()
        if text and text not in {"-", "None", "null", "NA", "N/A"}:
            return text
    return None


def _is_inventory_id(text: str) -> bool:
    return bool(_INVENTORY_ID_RE.match(text))


def _site_number(attrs: dict[str, Any]) -> Optional[str]:
    return _first_attr(attrs, ("site_number", "class"))


def _site_property_id(attrs: dict[str, Any], row_id: Any) -> str:
    number = _site_number(attrs)
    if number and _is_inventory_id(number):
        return number
    return _first_attr(attrs, _ID_KEYS) or (str(row_id) if row_id is not None else "-")


def _site_resource_type(attrs: dict[str, Any]) -> Optional[str]:
    for key in _TYPE_KEYS:
        value = _first_attr(attrs, (key,))
        if value and not _is_inventory_id(value) and not value.isdigit():
            return value
    return None


def archaeological_detail_columns(items: Iterable[dict[str, Any]]) -> list[tuple[str, str]]:
    """Pick important extra columns that actually exist on the current rows."""
    rows: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        props = item.get("properties") if isinstance(item.get("properties"), dict) else item
        if isinstance(props, dict):
            rows.append(props)

    def _has(key: str, *, reject: tuple[str, ...] = ()) -> bool:
        for props in rows:
            value = props.get(key)
            if value is None:
                continue
            text = str(value).strip()
            if text and text not in {"-", "None", "null", "NA", "N/A", "Unknown", *reject}:
                return True
        return False

    columns: list[tuple[str, str]] = []
    if _has("site_number") or _has("class"):
        columns.append(("site_number", "Site Number"))
    if _has("resource_type", reject=("Site",)):
        columns.append(("resource_type", "Type"))
    return columns


def normalize_state_site_properties(
    *,
    admin1_code: str,
    source: Optional[str],
    row_id: Any,
    distance_miles: Any,
    src_attr: Any,
) -> dict[str, Any]:
    attrs = _parse_src_attr(src_attr)
    return {
        "property_id": _site_property_id(attrs, row_id),
        "resource_name": _first_attr(attrs, _NAME_KEYS) or "Unnamed Property",
        "resource_type": _site_resource_type(attrs) or "-",
        "site_number": _site_number(attrs) or "-",
        "address": _first_attr(attrs, _ADDRESS_KEYS) or "-",
        "city": _first_attr(attrs, _CITY_KEYS) or "-",
        "county": _first_attr(attrs, _COUNTY_KEYS) or "-",
        "state": admin1_code,
        "status": _first_attr(attrs, _STATUS_KEYS) or "-",
        "source": display_source_name(source),
        "distance_miles": distance_miles,
        "constraintType": "state_historic_site",
    }


def _finalize_state_features(features: list[dict[str, Any]]) -> list[dict[str, Any]]:
    finalized: list[dict[str, Any]] = []
    for feature in features:
        props = feature.get("properties") if isinstance(feature, dict) else None
        if not isinstance(props, dict) or "src_attr" not in props:
            finalized.append(feature)
            continue
        finalized.append(
            {
                **feature,
                "properties": normalize_state_site_properties(
                    admin1_code=str(props.get("state") or props.get("admin1_code") or ""),
                    source=props.get("source"),
                    row_id=props.get("property_id") or props.get("id"),
                    distance_miles=props.get("distance_miles"),
                    src_attr=props.get("src_attr"),
                ),
            }
        )
    return finalized


def split_archaeological_features(
    features: Iterable[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    national: list[dict[str, Any]] = []
    state: list[dict[str, Any]] = []
    for feature in features:
        props = feature.get("properties") if isinstance(feature, dict) else None
        constraint = (props or {}).get("constraintType")
        if constraint == "state_historic_site":
            state.append(feature)
        else:
            national.append(feature)
    return national, state


def _dataset_count_clause(label: str, count: int) -> str:
    noun = "site" if count == 1 else "sites"
    verb = "holds" if count == 1 else "hold"
    named = _with_article(label)
    return (
        f"{named[:1].upper()}{named[1:]} identified {count} {noun} that {verb} "
        f"historic, architectural, or cultural importance."
    )


def _phase1_recommendation() -> str:
    return (
        " A Phase 1 Archaeological Survey is recommended to evaluate the potential "
        "presence of historic sites, tribal lands, and culturally sensitive areas and "
        "to remain in compliance with SHPO guidelines."
    )


def build_archaeological_analysis_summary(
    *,
    buffer_miles: float,
    national_count: int,
    state_count: int,
    state_sources: list[str],
    state_status: str,
    admin1_code: Optional[str],
) -> str:
    intro = (
        "Archaeological and historic resources are protected under preservation laws "
        "and are reviewed as part of desktop environmental due diligence. "
    )
    radius = f"within a {buffer_miles:g}-mile radius of the project center"
    state_place = _state_display_name(admin1_code)
    state_name = (
        _join_sources([display_source_name(s) for s in state_sources])
        if state_sources
        else "state archaeological dataset"
    )

    state_covered = state_status != UNAVAILABLE
    reviewed = [_with_article(NRHP_SOURCE)]
    if state_covered:
        reviewed.append(_with_article(state_name))

    # Only datasets that actually found something get a clause of their own; a
    # dataset with nothing to report is left out rather than named as empty.
    findings = []
    if national_count > 0:
        findings.append(_dataset_count_clause(NRHP_SOURCE, national_count))
    if state_covered and state_count > 0:
        findings.append(_dataset_count_clause(state_name, state_count))

    body = f"{intro}EPSA reviewed {_join_sources(reviewed)} {radius}. "
    body += (
        " ".join(findings)
        if findings
        else "No listed properties were identified."
    )
    if not state_covered:
        body += (
            f" A publicly available state archaeological dataset was not identified "
            f"for {state_place}; the state may not have published this dataset."
        )
    if not findings or not state_covered:
        body += _phase1_recommendation()
    return body


def query_nrhp_features(
    conn,
    table: str,
    lat: float,
    lng: float,
    buffer_meters: float,
) -> list[dict[str, Any]]:
    table = assert_safe_qualified_table(table)
    query = text(
        f"""
        WITH center_point AS (
            SELECT ST_SetSRID(ST_MakePoint(:lng, :lat), 4326) AS geom
        ),
        buffer_area AS (
            SELECT ST_Transform(ST_Buffer(ST_Transform(geom, 3857), :buffer_meters), 4326) AS geom
            FROM center_point
        ),
        sites_in_buffer AS (
            SELECT
                nrh.*,
                ROUND((ST_Distance(
                    ST_Transform(center_point.geom, 3857),
                    ST_Transform(nrh.geometry, 3857)
                ) / 1609.344)::numeric, 2) as distance_miles
            FROM {table} nrh
            CROSS JOIN center_point
            CROSS JOIN buffer_area
            WHERE ST_Intersects(nrh.geometry, buffer_area.geom)
            ORDER BY ST_Distance(
                ST_Transform(center_point.geom, 3857),
                ST_Transform(nrh.geometry, 3857)
            )
        )
        SELECT jsonb_build_object(
            'type', 'FeatureCollection',
            'features', COALESCE(jsonb_agg(
                jsonb_build_object(
                    'type', 'Feature',
                    'geometry', ST_AsGeoJSON(sib.geometry)::jsonb,
                    'properties', jsonb_build_object(
                        'property_id', sib.property_id,
                        'resource_type', sib.resource_type,
                        'address', sib.address,
                        'city', sib.city,
                        'county', sib.county,
                        'state', sib.state,
                        'vicinity', sib.vicinity,
                        'resource_name', sib.resource_name,
                        'certification_date', sib.certification_date,
                        'is_nhl', sib.is_nhl,
                        'status', sib.status,
                        'nara_url', sib.nara_url,
                        'num_of_contri_bldg', sib.num_of_contri_bldg,
                        'num_of_contri_obj', sib.num_of_contri_obj,
                        'num_of_contri_sites', sib.num_of_contri_sites,
                        'num_of_contri_struct', sib.num_of_contri_struct,
                        'distance_miles', sib.distance_miles,
                        'source', :source,
                        'constraintType', 'historic_site'
                    )
                )
                ORDER BY sib.distance_miles
            ), '[]'::jsonb)
        )
        FROM sites_in_buffer sib;
        """
    )
    collection = conn.execute(
        query,
        {
            "lat": lat,
            "lng": lng,
            "buffer_meters": buffer_meters,
            "source": NRHP_SOURCE,
        },
    ).scalar()
    return list((collection or {}).get("features") or [])


def query_state_archaeological_features(
    conn,
    table: str,
    admin1_code: str,
    lat: float,
    lng: float,
    buffer_meters: float,
) -> list[dict[str, Any]]:
    table = assert_safe_qualified_table(table)
    query = text(
        f"""
        WITH center_point AS (
            SELECT ST_SetSRID(ST_MakePoint(:lng, :lat), 4326) AS geom
        ),
        buffer_area AS (
            SELECT ST_Transform(ST_Buffer(ST_Transform(geom, 3857), :buffer_meters), 4326) AS geom
            FROM center_point
        ),
        sites_in_buffer AS (
            SELECT
                s.id,
                s.admin1_code,
                s.source,
                s.src_attr,
                s.geom,
                ROUND((ST_Distance(
                    ST_Transform(center_point.geom, 3857),
                    ST_Transform(s.geom, 3857)
                ) / 1609.344)::numeric, 2) as distance_miles
            FROM {table} s
            CROSS JOIN center_point
            CROSS JOIN buffer_area
            WHERE s.admin1_code = :admin1_code
              AND ST_Intersects(s.geom, buffer_area.geom)
            ORDER BY ST_Distance(
                ST_Transform(center_point.geom, 3857),
                ST_Transform(s.geom, 3857)
            )
        )
        SELECT jsonb_build_object(
            'type', 'FeatureCollection',
            'features', COALESCE(jsonb_agg(
                jsonb_build_object(
                    'type', 'Feature',
                    'geometry', ST_AsGeoJSON(sib.geom)::jsonb,
                    'properties', jsonb_build_object(
                        'id', sib.id,
                        'property_id', sib.id::text,
                        'admin1_code', sib.admin1_code,
                        'state', sib.admin1_code,
                        'source', sib.source,
                        'src_attr', sib.src_attr,
                        'distance_miles', sib.distance_miles,
                        'constraintType', 'state_historic_site'
                    )
                )
                ORDER BY sib.distance_miles
            ), '[]'::jsonb)
        )
        FROM sites_in_buffer sib;
        """
    )
    collection = conn.execute(
        query,
        {
            "lat": lat,
            "lng": lng,
            "buffer_meters": buffer_meters,
            "admin1_code": admin1_code,
        },
    ).scalar()
    return _finalize_state_features(list((collection or {}).get("features") or []))


def collect_archaeological_features(
    conn,
    *,
    nrhp_table: str,
    state_table: Optional[str],
    admin1_code: Optional[str],
    lat: float,
    lng: float,
    buffer_meters: float,
) -> tuple[list[dict[str, Any]], str]:
    """Return (features, state_status). National NRHP is always queried when a table is given."""
    features: list[dict[str, Any]] = []
    if nrhp_table:
        features.extend(
            query_nrhp_features(conn, nrhp_table, lat, lng, buffer_meters)
        )

    if state_table and admin1_code:
        features.extend(
            query_state_archaeological_features(
                conn,
                state_table,
                admin1_code,
                lat,
                lng,
                buffer_meters,
            )
        )
        state_status = COVERED
    else:
        state_status = UNAVAILABLE

    features.sort(
        key=lambda f: float((f.get("properties") or {}).get("distance_miles") or 0)
    )
    return features, state_status
