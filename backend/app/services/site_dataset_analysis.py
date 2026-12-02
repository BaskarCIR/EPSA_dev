"""Nearby-feature queries and report copy for the DDR dataset tables.

Covers state T&E species / priority habitat, mines and mineral resources,
oil and gas wells, and water wells. Two table layouts exist:

  library  us_s_* state tables (see backend/scripts/create_dataset_registry.sql):
           id, admin1_code, source, src_attr (jsonb of the publisher's attributes),
           geom (4326); partitioned by admin1_code. Keys differ by publisher.
  flat     us_f_* federal tables (USGS MRDS, USGS water wells): ordinary columns
           plus geom (4326). The row itself is read as the attribute set.

Each dataset lists the attribute keys it accepts for each display field; keys
are compared case-, space- and underscore-insensitively ("Current Mine Name",
"current_mine_name" and "currentminename" all match).
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from typing import Any, Optional

from sqlalchemy import text

from app.services.archaeological_site_analysis import (
    _join_sources,
    _parse_src_attr,
    _state_display_name,
    display_source_name,
    unique_sources,
)
from app.services.section_data_source_resolver import assert_safe_qualified_table

METERS_PER_MILE = 1609.344
MAX_FEATURES = 500
# Report tables list the nearest records; the map shows every feature found.
TABLE_LIMIT = 25


def query_dataset_features(
    conn,
    table: str,
    *,
    lat: float,
    lng: float,
    buffer_miles: float,
    aoi_geometry: Optional[dict[str, Any]] = None,
    admin1_code: Optional[str] = None,
    constraint_type: str,
    layout: str = "library",
    source: Optional[str] = None,
    source_column: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Features within buffer_miles (geodesic) of the project centre.

    Each feature carries distance_miles and within_site (intersects the AOI).
    layout="library": admin1_code limits a partitioned state table to one partition.
    layout="flat": attributes come from the row; source is the fixed publisher name,
    or the value of source_column when given.
    """
    table = assert_safe_qualified_table(table)
    if layout == "library":
        select_attrs = "t.id::text AS id, t.admin1_code, t.source, t.src_attr"
        state_clause = "AND t.admin1_code = :admin1_code" if admin1_code else ""
    else:
        if source_column and not re.fullmatch(r"[a-z_][a-z0-9_]*", source_column):
            raise ValueError(f"unsafe source column {source_column!r}")
        source_sql = f"COALESCE(t.{source_column}, CAST(:source AS text))" if source_column else "CAST(:source AS text)"
        select_attrs = f"NULL::text AS id, NULL::text AS admin1_code, {source_sql} AS source, to_jsonb(t) - 'geom' AS src_attr"
        state_clause = ""
    # Index-friendly bounding box first (degrees, generous), then the exact geodesic distance.
    pad_deg = buffer_miles * METERS_PER_MILE / 111_320.0 / max(0.2, math.cos(math.radians(lat))) * 1.1
    query = text(
        f"""
        WITH center_point AS (
            SELECT ST_SetSRID(ST_MakePoint(:lng, :lat), 4326) AS geom
        ),
        aoi AS (
            SELECT CASE WHEN CAST(:aoi AS text) IS NULL THEN NULL
                        ELSE ST_SetSRID(ST_GeomFromGeoJSON(CAST(:aoi AS text)), 4326) END AS geom
        ),
        hits AS (
            SELECT
                {select_attrs},
                t.geom,
                ST_Distance(t.geom::geography, center_point.geom::geography) AS distance_m,
                COALESCE(ST_Intersects(t.geom, aoi.geom), false) AS within_site
            FROM {table} t
            CROSS JOIN center_point
            CROSS JOIN aoi
            WHERE t.geom && ST_Expand(center_point.geom, :pad_deg)
              AND ST_DWithin(t.geom::geography, center_point.geom::geography, :buffer_meters)
              {state_clause}
            ORDER BY distance_m
            LIMIT {MAX_FEATURES}
        )
        SELECT COALESCE(jsonb_agg(
            jsonb_build_object(
                'type', 'Feature',
                'geometry', ST_AsGeoJSON(h.geom)::jsonb,
                'properties', jsonb_build_object(
                    'id', h.id,
                    'admin1_code', h.admin1_code,
                    'source', h.source,
                    'src_attr', h.src_attr,
                    'distance_miles', ROUND((h.distance_m / {METERS_PER_MILE})::numeric, 2),
                    'within_site', h.within_site,
                    'constraintType', CAST(:constraint_type AS text)
                )
            )
            ORDER BY h.distance_m
        ), '[]'::jsonb)
        FROM hits h;
        """
    )
    params: dict[str, Any] = {
        "lat": lat,
        "lng": lng,
        "buffer_meters": buffer_miles * METERS_PER_MILE,
        "pad_deg": pad_deg,
        "aoi": json.dumps(aoi_geometry) if aoi_geometry else None,
        "constraint_type": constraint_type,
        "source": source,
    }
    if admin1_code and layout == "library":
        params["admin1_code"] = admin1_code
    return list(conn.execute(query, params).scalar() or [])


def _norm_key(key: Any) -> str:
    return re.sub(r"[\s_\-]+", "", str(key)).lower()


def first_attr(attrs: dict[str, Any], candidates: tuple[str, ...]) -> Optional[str]:
    """First non-empty value among candidate keys (keys already normalized)."""
    for key in candidates:
        value = attrs.get(_norm_key(key))
        if value is None:
            continue
        text_value = str(value).strip()
        if text_value and text_value not in {"-", "None", "null", "NA", "N/A", "nan"}:
            return text_value
    return None


# ---------------------------------------------------------------------------
# Per-dataset field mapping
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class FieldSpec:
    key: str
    label: str
    candidates: tuple[str, ...]


@dataclass(frozen=True)
class DatasetSpec:
    key: str
    title: str
    noun: str  # singular, lower case: "well"
    noun_plural: str
    constraint_type: str
    fields: tuple[FieldSpec, ...]


# Candidate keys come from the publishers loaded in the DB (2026-10):
# habitat CT DEEP, MA NHESP, MD MERLIN BioNet, NY DEC, WA WDFW PHS;
# mines MSHA + 15 state programs; wells AR AOGC, CA CalGEM, MT BOG, UT SGID, WY WOGCC.
STATE_SPECIES = DatasetSpec(
    key="state_species",
    title="State Threatened & Endangered Species Habitat",
    noun="state-mapped habitat area",
    noun_plural="state-mapped habitat areas",
    constraint_type="state_species",
    fields=(
        FieldSpec("name", "Habitat / Site", (
            "Common Name", "Site Name", "Common Type", "Key Information", "PHS Listing Description", "Info",
        )),
        FieldSpec("category", "Type / Tier", (
            "Biodiversity Network Tier", "Common Sub Type", "PHS Listing Code", "PHS Priority Indicator",
            "Common Type",
        )),
        FieldSpec("site_id", "Site ID", ("Common Site ID", "Priority ID", "EO Code", "OBJECTID")),
        FieldSpec("acres", "Acres", ("Acres", "Acreage")),
    ),
)

MINES = DatasetSpec(
    key="mines",
    title="Mines (State / MSHA)",
    noun="mine",
    noun_plural="mines",
    constraint_type="mine",
    fields=(
        FieldSpec("name", "Name", (
            "current mine name", "mine name", "site name", "name", "environmental interest site name",
            "location name", "name list", "mine label", "lease name", "site",
        )),
        FieldSpec("commodity", "Commodity", (
            "commodity", "main commodity", "primary product", "commodity list", "mineral type", "major mineral",
            "mineral", "product", "coal metal indicator",
        )),
        FieldSpec("category", "Type", (
            "current mine type", "mine type description", "mine type", "site type", "facility type", "quarry type",
            "location type", "activity", "type",
        )),
        FieldSpec("status", "Status", (
            "current mine status", "mine status", "status description", "permit status", "status", "record status",
            "status 1",
        )),
        FieldSpec("operator", "Operator / Permittee", (
            "current operator name", "operator", "operator name", "permittee", "permittee name", "applicant name",
            "company list", "current controller name",
        )),
    ),
)

MINERAL_RESOURCES = DatasetSpec(
    key="mineral_resources",
    title="Mineral Resources (USGS MRDS)",
    noun="mineral resource site",
    noun_plural="mineral resource sites",
    constraint_type="mineral_resource",
    fields=(
        FieldSpec("name", "Site Name", ("site_name",)),
        FieldSpec("commodity", "Commodity", ("mineral_code_list",)),
        FieldSpec("status", "Development Status", ("development_status",)),
        FieldSpec("site_id", "MRDS Deposit ID", ("deposit_identification_number",)),
    ),
)

OIL_GAS_WELLS = DatasetSpec(
    key="oil_gas_wells",
    title="Oil & Gas Wells",
    noun="oil or gas well",
    noun_plural="oil and gas wells",
    constraint_type="oil_gas_well",
    fields=(
        FieldSpec("well_id", "API / Well ID", (
            "api well number", "wellid", "permitnumberstring", "well number", "lease number", "unit lease",
        )),
        FieldSpec("name", "Well Name", ("wellname", "well name", "lease name")),
        FieldSpec("operator", "Operator", ("operatorname", "operator name", "company name", "operator", "company")),
        FieldSpec("category", "Well Type", (
            "welltypedescription", "well type label", "well type", "welltype", "well class",
        )),
        FieldSpec("status", "Status", ("wellstatusdescription", "well status", "wellstatus", "status")),
    ),
)

WATER_WELLS = DatasetSpec(
    key="water_wells",
    title="Water Wells (USGS)",
    noun="water well",
    noun_plural="water wells",
    constraint_type="water_well",
    fields=(
        FieldSpec("well_id", "Monitoring Location", ("monitoring_location_id", "monitoring_location_number")),
        FieldSpec("name", "Name", ("monitoring_location_name",)),
        FieldSpec("category", "Purpose", ("wl_well_purpose", "qw_well_purpose", "site_type")),
        FieldSpec("depth_ft", "Well Depth (ft)", ("well_constructed_depth",)),
        FieldSpec("aquifer", "Aquifer", ("aquifer_name", "national_aquifer_description")),
    ),
)


def normalize_features(spec: DatasetSpec, features: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Replace raw src_attr with the dataset's display fields."""
    out: list[dict[str, Any]] = []
    for feature in features:
        props = feature.get("properties") if isinstance(feature, dict) else None
        if not isinstance(props, dict):
            continue
        attrs = {_norm_key(k): v for k, v in _parse_src_attr(props.get("src_attr")).items()}
        normalized: dict[str, Any] = {
            "id": props.get("id"),
            "state": props.get("admin1_code") or "-",
            "source": display_source_name(props.get("source")),
            "distance_miles": props.get("distance_miles"),
            "within_site": bool(props.get("within_site")),
            "constraintType": spec.constraint_type,
        }
        for field in spec.fields:
            normalized[field.key] = first_attr(attrs, field.candidates) or "-"
        if normalized.get("name") in (None, "-"):
            normalized["name"] = f"Unnamed {spec.noun}"
        out.append({**feature, "properties": normalized})
    return out


def table_rows(spec: DatasetSpec, features: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows = []
    for feature in features:
        props = feature.get("properties") or {}
        row = {field.key: props.get(field.key, "-") for field in spec.fields}
        row["distance_miles"] = props.get("distance_miles")
        row["within_site"] = bool(props.get("within_site"))
        row["source"] = props.get("source") or "-"
        rows.append(row)
    return rows


def table_columns(spec: DatasetSpec) -> list[dict[str, str]]:
    """Column order for UI/PDF tables: dataset fields, then distance and location."""
    columns = [{"key": f.key, "label": f.label} for f in spec.fields]
    columns.append({"key": "distance_miles", "label": "Distance (mi)"})
    columns.append({"key": "within_site", "label": "Within Site"})
    return columns


def dataset_result(
    spec: DatasetSpec,
    features: list[dict[str, Any]],
    *,
    status: str,
    buffer_miles: float,
) -> dict[str, Any]:
    """Uniform per-dataset payload stored in the section data."""
    within = sum(1 for f in features if (f.get("properties") or {}).get("within_site"))
    return {
        "key": spec.key,
        "title": spec.title,
        "status": status,
        "buffer_miles": buffer_miles,
        "count": len(features),
        "within_site_count": within,
        "sources": unique_sources(features),
        "columns": table_columns(spec),
        # Features arrive nearest first; inside-boundary records are always listed.
        "table_data": table_rows(spec, sorted(
            features, key=lambda f: not (f.get("properties") or {}).get("within_site")
        )[:TABLE_LIMIT]),
        "features": features,
    }


# ---------------------------------------------------------------------------
# Report copy
# ---------------------------------------------------------------------------


def _count_phrase(count: int, singular: str, plural: str) -> str:
    return f"{count} {singular if count == 1 else plural}"


def _findings_sentence(spec: DatasetSpec, result: dict[str, Any], source_label: str) -> str:
    count = result["count"]
    within = result["within_site_count"]
    radius = f"within a {result['buffer_miles']:g}-mile radius of the project center"
    if count == 0:
        return f"No {spec.noun_plural} were identified in {source_label} {radius}."
    sentence = f"{source_label[:1].upper()}{source_label[1:]} identified {_count_phrase(count, spec.noun, spec.noun_plural)} {radius}"
    if within:
        sentence += f", {within} of which {'lies' if within == 1 else 'lie'} within the project boundary"
    return sentence + "."


def _source_label(result: dict[str, Any], fallback: str) -> str:
    sources = result.get("sources") or []
    return f"the {_join_sources(sources)}" if sources else fallback


def build_state_species_summary(result: dict[str, Any], admin1_code: Optional[str]) -> str:
    state = _state_display_name(admin1_code)
    if result["status"] != "covered":
        return (
            f"A state-level threatened and endangered species dataset was not available for {state}. "
            "Coordination with the state wildlife agency is recommended to confirm whether state-listed "
            "species or their habitats occur on or near the site."
        )
    body = (
        f"State-listed threatened and endangered species and their mapped habitats were reviewed for {state} "
        "in addition to the federal USFWS critical habitat dataset. "
    )
    body += _findings_sentence(STATE_SPECIES, result, _source_label(result, f"the {state} state species dataset"))
    if result["count"]:
        body += (
            " Consultation with the state wildlife agency and a field-based habitat assessment are recommended "
            "to confirm species presence and any seasonal or avoidance requirements."
        )
    else:
        body += (
            " Absence from the desktop dataset does not confirm absence on site; consultation with the state "
            "wildlife agency is still recommended before construction."
        )
    return body


def build_mining_summary(mines: dict[str, Any], minerals: dict[str, Any], admin1_code: Optional[str]) -> str:
    state = _state_display_name(admin1_code)
    body = (
        "Mining and mineral resource records were reviewed to identify active or historic mines, mineral "
        "deposits, and extraction sites that could cause subsidence, mine voids, or mineral-rights conflicts. "
    )
    if minerals["status"] == "covered":
        body += _findings_sentence(MINERAL_RESOURCES, minerals, "the USGS Mineral Resources Data System (MRDS)") + " "
    if mines["status"] == "covered":
        body += _findings_sentence(MINES, mines, _source_label(mines, f"the {state} state mines dataset")) + " "
    else:
        body += f"A state mines dataset was not available for {state}. "
    if mines["within_site_count"] or minerals["within_site_count"]:
        body += (
            "Because mining-related features lie within the project boundary, a title review for severed "
            "mineral rights and a geotechnical investigation for subsidence or mine voids are recommended."
        )
    elif mines["count"] or minerals["count"]:
        body += (
            "No mining features fall within the project boundary; the nearby records should be reviewed for "
            "subsidence risk and mineral-rights encumbrances during title review."
        )
    else:
        body += "The site presents a low constraint profile with respect to mining and mineral resources."
    return body.strip()


def build_oil_gas_wells_summary(result: dict[str, Any], admin1_code: Optional[str]) -> str:
    state = _state_display_name(admin1_code)
    if result["status"] != "covered":
        return (
            f"A state oil and gas well dataset was not available for {state}. The state oil and gas regulator's "
            "well records should be reviewed to confirm the absence of active, plugged, or abandoned wells."
        )
    body = (
        "Oil and gas well records were reviewed because legacy and active wells can cause ground instability, "
        "methane migration, and access-easement or setback constraints. "
    )
    body += _findings_sentence(OIL_GAS_WELLS, result, _source_label(result, f"the {state} oil and gas well dataset"))
    if result["within_site_count"]:
        body += (
            " Wells within the project boundary require coordination with the operator and the state regulator, "
            "applicable setbacks, a title review for associated easements and mineral rights, and subsurface "
            "investigation before layout is finalized."
        )
    elif result["count"]:
        body += (
            " No wells fall within the project boundary; nearby wells should be confirmed during the ALTA survey "
            "and One-Call/811 utility clearance."
        )
    return body


def build_water_wells_summary(result: dict[str, Any]) -> str:
    body = (
        "Data center cooling can require substantial water volumes, so groundwater wells near the site were "
        "reviewed as an indicator of local groundwater availability. "
    )
    if result["status"] != "covered":
        return body + "A water well dataset was not available for this location."
    if result.get("nearest_fallback_from_miles"):
        distances = [float((f.get("properties") or {}).get("distance_miles") or 0) for f in result["features"]]
        return body + (
            f"No water wells were identified in {_source_label(result, 'the water well dataset')} within a "
            f"{result['nearest_fallback_from_miles']:g}-mile radius of the project center; the nearest "
            + ("monitored well " if len(distances) == 1
               else f"{_count_phrase(len(distances), 'monitored well', 'monitored wells')} ")
            + (f"lies {min(distances):.1f} miles away." if len(distances) == 1
               else f"lie between {min(distances):.1f} and {max(distances):.1f} miles away.")
            + " Groundwater availability at the site should be confirmed with "
            "the local groundwater conservation district, and municipal or surface-water supply evaluated for "
            "cooling demand."
        )
    body += _findings_sentence(WATER_WELLS, result, _source_label(result, "the water well dataset"))
    if result["count"]:
        body += (
            " Nearby wells indicate that groundwater is in use locally; well yield, water rights, and "
            "groundwater-district permitting should be confirmed before relying on on-site supply."
        )
    else:
        body += (
            " The absence of recorded wells nearby suggests that municipal or surface-water supply should be "
            "evaluated for cooling demand."
        )
    return body
