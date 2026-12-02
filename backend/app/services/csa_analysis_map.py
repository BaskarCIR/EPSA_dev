"""Query helpers and value maps for the county sentiment map explorer."""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session
from sqlalchemy.sql import text

CSA_ANALYSIS_TABLE = "public.csa_analysis"

TYPE_ALIASES = {
    "solar": "Solar",
    "bess": "BESS",
    "battery": "BESS",
    "datacenter": "Datacentre",
    "data_center": "Datacentre",
    "data-center": "Datacentre",
    "datacentre": "Datacentre",
    "dc": "Datacentre",
}

WINDOW_ALIASES = {
    "3 months": "3 months",
    "3m": "3 months",
    "3_months": "3 months",
    "6 months": "6 months",
    "6m": "6 months",
    "6_months": "6 months",
    "3 years": "3 years",
    "3y": "3 years",
    "3_years": "3 years",
}

VALID_TYPES = frozenset(TYPE_ALIASES.values())
VALID_WINDOWS = ("3 months", "6 months", "3 years")


class CsaMapParamError(ValueError):
    """Invalid type or time-window query parameter."""


def normalize_csa_type(value: Optional[str]) -> str:
    raw = (value or "solar").strip()
    mapped = TYPE_ALIASES.get(raw.lower())
    if mapped:
        return mapped
    if raw in VALID_TYPES:
        return raw
    raise CsaMapParamError(f"Invalid type '{value}'. Use Solar, BESS, or Datacentre.")


def normalize_time_window(value: Optional[str]) -> str:
    raw = (value or "3 months").strip()
    mapped = WINDOW_ALIASES.get(raw.lower())
    if mapped:
        return mapped
    if raw in VALID_WINDOWS:
        return raw
    raise CsaMapParamError(
        f"Invalid time_window '{value}'. Use '3 months', '6 months', or '3 years'."
    )


def display_place_name(value: Optional[str]) -> str:
    if not value:
        return ""
    return value.replace("_", " ").strip().title()


def _row_dict(row: Any) -> Dict[str, Any]:
    if row is None:
        return {}
    if hasattr(row, "_mapping"):
        return dict(row._mapping)
    return dict(row)


def fetch_sentiment_stats(db: Session, project_type: str, time_window: str) -> List[Dict[str, Any]]:
    result = db.execute(
        text(
            f"""
            SELECT sentiment, count(*)::int AS count
            FROM {CSA_ANALYSIS_TABLE}
            WHERE type = :type AND time_window = :time_window
            GROUP BY sentiment
            ORDER BY count DESC
            """
        ),
        {"type": project_type, "time_window": time_window},
    )
    return [_row_dict(r) for r in result]


def fetch_state_rankings(db: Session, project_type: str, time_window: str, limit: int = 60) -> List[Dict[str, Any]]:
    result = db.execute(
        text(
            f"""
            SELECT
              state_name,
              count(*) FILTER (WHERE sentiment = 'Positive')::int AS positive,
              count(*) FILTER (WHERE sentiment = 'Neutral')::int AS neutral,
              count(*) FILTER (WHERE sentiment = 'Negative')::int AS negative,
              count(*) FILTER (WHERE sentiment IN ('Limited', 'Limited data'))::int AS limited,
              count(*) FILTER (WHERE sentiment = 'Excluded')::int AS excluded,
              count(*)::int AS total
            FROM {CSA_ANALYSIS_TABLE}
            WHERE type = :type AND time_window = :time_window
            GROUP BY state_name
            """
        ),
        {"type": project_type, "time_window": time_window},
    )
    ranked: List[Dict[str, Any]] = []
    for row in result:
        item = _row_dict(row)
        positive = int(item.get("positive") or 0)
        neutral = int(item.get("neutral") or 0)
        negative = int(item.get("negative") or 0)
        scored = positive + neutral + negative
        score = ((positive + 0.5 * neutral) / scored * 100) if scored else 0.0
        positive_share = (positive / scored * 100) if scored else 0.0
        ranked.append(
            {
                "state_name": item.get("state_name"),
                "label": display_place_name(item.get("state_name")),
                "positive": positive,
                "neutral": neutral,
                "negative": negative,
                "limited": int(item.get("limited") or 0),
                "excluded": int(item.get("excluded") or 0),
                "total": int(item.get("total") or 0),
                "score": round(score, 1),
                "positive_share": round(positive_share, 1),
            }
        )
    ranked.sort(key=lambda row: (-row["score"], -row["positive"], row["label"] or ""))
    return ranked[:limit]


def search_counties(db: Session, query: str, limit: int = 12) -> List[Dict[str, Any]]:
    q = query.strip().lower().replace(" ", "_")
    if not q:
        return []
    like = f"%{q}%"
    result = db.execute(
        text(
            f"""
            SELECT DISTINCT ON (state_name, county_name)
              state_name,
              county_name,
              ST_Y(ST_PointOnSurface(geom)) AS lat,
              ST_X(ST_PointOnSurface(geom)) AS lng
            FROM {CSA_ANALYSIS_TABLE}
            WHERE lower(county_name) LIKE :like
               OR lower(state_name) LIKE :like
               OR lower(county_name || ' ' || state_name) LIKE :like
               OR lower(replace(county_name, '_', ' ') || ' ' || replace(state_name, '_', ' ')) LIKE :plain
            ORDER BY state_name, county_name
            LIMIT :limit
            """
        ),
        {"like": like, "plain": f"%{query.strip().lower()}%", "limit": limit},
    )
    rows = []
    for r in result:
        item = _row_dict(r)
        item["label"] = f"{display_place_name(item.get('county_name'))} County, {display_place_name(item.get('state_name'))}"
        rows.append(item)
    return rows


def fetch_county_windows(
    db: Session, state_name: str, county_name: str, project_type: str
) -> Tuple[Optional[Dict[str, Any]], List[Dict[str, Any]]]:
    state_key = state_name.strip().lower().replace(" ", "_")
    county_key = county_name.strip().lower().replace(" ", "_")
    result = db.execute(
        text(
            f"""
            SELECT
              state_name,
              county_name,
              type,
              time_window,
              sentiment,
              overall_sentiment,
              summary,
              notice,
              articles,
              collected_at
            FROM {CSA_ANALYSIS_TABLE}
            WHERE lower(state_name) = :state
              AND lower(county_name) = :county
              AND type = :type
            ORDER BY CASE time_window
              WHEN '3 months' THEN 1
              WHEN '6 months' THEN 2
              WHEN '3 years' THEN 3
              ELSE 4
            END
            """
        ),
        {"state": state_key, "county": county_key, "type": project_type},
    )
    windows = [_row_dict(r) for r in result]
    if not windows:
        return None, []
    header = {
        "state_name": windows[0].get("state_name"),
        "county_name": windows[0].get("county_name"),
        "type": windows[0].get("type"),
        "overall_sentiment": windows[0].get("overall_sentiment"),
        "label": (
            f"{display_place_name(windows[0].get('county_name'))} County, "
            f"{display_place_name(windows[0].get('state_name'))}"
        ),
    }
    for item in windows:
        if item.get("collected_at") is not None:
            item["collected_at"] = str(item["collected_at"])
    return header, windows


def fetch_county_outline(
    db: Session, state_name: str, county_name: str, project_type: str
) -> Optional[Dict[str, Any]]:
    state_key = state_name.strip().lower().replace(" ", "_")
    county_key = county_name.strip().lower().replace(" ", "_")
    result = db.execute(
        text(
            f"""
            SELECT ST_AsGeoJSON(ST_Simplify(ST_MakeValid(geom), 0.01))::json AS geometry
            FROM {CSA_ANALYSIS_TABLE}
            WHERE lower(state_name) = :state
              AND lower(county_name) = :county
              AND type = :type
              AND geom IS NOT NULL
            LIMIT 1
            """
        ),
        {"state": state_key, "county": county_key, "type": project_type},
    )
    row = result.fetchone()
    if not row:
        return None
    geometry = _row_dict(row).get("geometry")
    if isinstance(geometry, str):
        return json.loads(geometry)
    if isinstance(geometry, dict):
        return geometry
    return None


def identify_county(
    db: Session,
    lng: float,
    lat: float,
    project_type: str,
    time_window: str,
) -> Optional[Dict[str, Any]]:
    result = db.execute(
        text(
            f"""
            SELECT
              state_name,
              county_name,
              type,
              time_window,
              sentiment,
              overall_sentiment,
              notice
            FROM {CSA_ANALYSIS_TABLE}
            WHERE type = :type
              AND time_window = :time_window
              AND ST_Intersects(
                geom,
                ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)
              )
            LIMIT 1
            """
        ),
        {
            "type": project_type,
            "time_window": time_window,
            "lng": lng,
            "lat": lat,
        },
    )
    row = result.fetchone()
    if not row:
        return None
    item = _row_dict(row)
    item["label"] = (
        f"{display_place_name(item.get('county_name'))} County, "
        f"{display_place_name(item.get('state_name'))}"
    )
    return item


def fetch_map_geojson(db: Session, project_type: str) -> Dict[str, Any]:
    """One simplified polygon per county, with sentiment for all three windows."""
    result = db.execute(
        text(
            f"""
            WITH attrs AS (
              SELECT
                state_name,
                county_name,
                MAX(overall_sentiment) AS overall_sentiment,
                MAX(CASE WHEN time_window = '3 months' THEN sentiment END) AS sent_3m,
                MAX(CASE WHEN time_window = '6 months' THEN sentiment END) AS sent_6m,
                MAX(CASE WHEN time_window = '3 years' THEN sentiment END) AS sent_3y,
                MAX(CASE WHEN time_window = '3 months' THEN left(coalesce(notice, ''), 200) END) AS notice_3m,
                MAX(CASE WHEN time_window = '6 months' THEN left(coalesce(notice, ''), 200) END) AS notice_6m,
                MAX(CASE WHEN time_window = '3 years' THEN left(coalesce(notice, ''), 200) END) AS notice_3y
              FROM {CSA_ANALYSIS_TABLE}
              WHERE type = :type
              GROUP BY state_name, county_name
            ),
            geoms AS (
              SELECT
                state_name,
                county_name,
                ST_Simplify(ST_MakeValid(geom), 0.03) AS geom
              FROM {CSA_ANALYSIS_TABLE}
              WHERE type = :type
                AND time_window = '3 months'
                AND geom IS NOT NULL
            )
            SELECT json_build_object(
              'type', 'FeatureCollection',
              'features', COALESCE(json_agg(
                json_build_object(
                  'type', 'Feature',
                  'id', a.state_name || '|' || a.county_name,
                  'properties', json_build_object(
                    'id', a.state_name || '|' || a.county_name,
                    'state_name', a.state_name,
                    'county_name', a.county_name,
                    'label', initcap(replace(a.county_name, '_', ' '))
                      || ' County, '
                      || initcap(replace(a.state_name, '_', ' ')),
                    'overall_sentiment', a.overall_sentiment,
                    'sent_3m', a.sent_3m,
                    'sent_6m', a.sent_6m,
                    'sent_3y', a.sent_3y,
                    'notice_3m', a.notice_3m,
                    'notice_6m', a.notice_6m,
                    'notice_3y', a.notice_3y
                  ),
                  'geometry', ST_AsGeoJSON(g.geom)::json
                )
              ), '[]'::json)
            ) AS geojson
            FROM attrs a
            JOIN geoms g
              ON g.state_name = a.state_name
             AND g.county_name = a.county_name
            """
        ),
        {"type": project_type},
    )
    row = result.fetchone()
    payload = _row_dict(row).get("geojson") if row else None
    if isinstance(payload, str):
        return json.loads(payload)
    if isinstance(payload, dict):
        return payload
    return {"type": "FeatureCollection", "features": []}
