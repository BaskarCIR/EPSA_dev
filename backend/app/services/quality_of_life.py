"""Quality of Life (AreaVibes livability) for the project's Authority Having Jurisdiction.

The AHJ layer (us_places: TIGER places, `name` + 2-digit `statefp`) is used only for
geometry: which place contains the site, or which places are nearby. The city name,
state and every statistic come from us_f_livability (AreaVibes, one row per city,
`fips_code` state FIPS + `city`). Places and cities are matched on state FIPS + name,
case- and punctuation-insensitively (the AHJ/AreaVibes crosscheck matched 99% of
AreaVibes places this way).

The AHJ is the place containing the site, else the nearest place; its livability row is
reported. When AreaVibes does not rate that AHJ, the nearest rated AHJ is used and the
text names both.
"""

from __future__ import annotations

from typing import Any, Optional

from sqlalchemy import text

from app.services.section_data_source_resolver import assert_safe_qualified_table

PROXY_SEARCH_MILES = 50.0
METERS_PER_MILE = 1609.344

GRADE_FIELDS = (
    ("amenities_grade", "Amenities"),
    ("commute_grade", "Commute"),
    ("cost_of_living_grade", "Cost of Living"),
    ("crime_grade", "Crime"),
    ("employment_grade", "Employment"),
    ("housing_grade", "Housing"),
    ("health_safe_grade", "Health & Safety"),
    ("schools_grade", "Schools"),
    ("user_ratings_grade", "User Ratings"),
)

# Place outlines drawn on the report map: simplified (~20 m) so the payload stays small.
_GEOMETRY = "ST_AsGeoJSON(ST_SimplifyPreserveTopology({col}, 0.0002), 6)::jsonb"

# Normalized match key: lower case, letters and digits only.
_KEY = "lower(regexp_replace({col}, '[^A-Za-z0-9]', '', 'g'))"


def find_livability(conn, places_table: str, livability_table: str, lat: float, lng: float) -> Optional[dict[str, Any]]:
    """Livability row for the place containing the point, else the nearest rated place."""
    places = assert_safe_qualified_table(places_table)
    livability = assert_safe_qualified_table(livability_table)
    pad_deg = PROXY_SEARCH_MILES * METERS_PER_MILE / 111_320.0 * 1.6
    query = text(
        f"""
        WITH pt AS (SELECT ST_SetSRID(ST_MakePoint(:lng, :lat), 4326) AS geom),
        candidates AS (
            SELECT p.name, p.namelsad, p.statefp, p.geom,
                   ST_Contains(p.geom, pt.geom) AS contains_site,
                   ST_Distance(p.geom::geography, pt.geom::geography) AS distance_m
            FROM {places} p
            CROSS JOIN pt
            WHERE p.geom && ST_Expand(pt.geom, :pad_deg)
        ),
        matched AS (
            SELECT c.*, l.state_code, to_jsonb(l) AS livability
            FROM candidates c
            JOIN {livability} l
              ON l.fips_code = c.statefp::int
             AND {_KEY.format(col='l.city')} = {_KEY.format(col='c.name')}
            WHERE c.distance_m <= :max_m
        )
        SELECT (to_jsonb(best) - 'geom') || jsonb_build_object('geometry', {_GEOMETRY.format(col='best.geom')})
        FROM (SELECT * FROM matched m ORDER BY m.contains_site DESC, m.distance_m LIMIT 1) best
        """
    )
    row = conn.execute(query, {
        "lat": lat, "lng": lng, "pad_deg": pad_deg,
        "max_m": PROXY_SEARCH_MILES * METERS_PER_MILE,
    }).scalar()
    return row or None


def nearest_place(conn, places_table: str, lat: float, lng: float) -> Optional[dict[str, Any]]:
    """The AHJ: the place containing the point, else the nearest place (whether or not AreaVibes rates it)."""
    places = assert_safe_qualified_table(places_table)
    row = conn.execute(text(
        f"""
        WITH pt AS (SELECT ST_SetSRID(ST_MakePoint(:lng, :lat), 4326) AS geom)
        SELECT best.name, best.namelsad, best.contains_site, best.distance_m,
               {_GEOMETRY.format(col='best.geom')} AS geometry
        FROM (
            SELECT p.name, p.namelsad, p.geom, ST_Contains(p.geom, pt.geom) AS contains_site,
                   ST_Distance(p.geom::geography, pt.geom::geography) AS distance_m
            FROM {places} p CROSS JOIN pt
            WHERE p.geom && ST_Expand(pt.geom, :pad_deg)
            ORDER BY ST_Contains(p.geom, pt.geom) DESC, distance_m, p.aland DESC NULLS LAST
            LIMIT 1
        ) best
        """
    ), {"lat": lat, "lng": lng, "pad_deg": PROXY_SEARCH_MILES * METERS_PER_MILE / 111_320.0 * 1.6}).mappings().first()
    return dict(row) if row else None


def _num(value: Any) -> Optional[float]:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _grade_rank(grade: str) -> int:
    order = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F"]
    return order.index(grade) if grade in order else -1


def build_quality_of_life(match: Optional[dict[str, Any]], ahj: Optional[dict[str, Any]], project_types: list[str]) -> dict[str, Any]:
    """`match`: the rated place reported; `ahj`: the nearest place (nearest_place), named when it is not rated."""
    if not match:
        return {
            "place": None,
            "livability": None,
            "table_data": [],
            "analysis_summary": (
                "AreaVibes livability data was not available for the project's jurisdiction or any urban centre "
                f"within {PROXY_SEARCH_MILES:g} miles of the site."
            ),
        }
    lv = match["livability"] or {}
    city, state = lv.get("city") or match["name"], lv.get("state") or match.get("state_code")
    within = bool(match.get("contains_site"))
    distance_mi = round((match.get("distance_m") or 0) / METERS_PER_MILE, 1)
    grades = [{"key": k, "label": label, "grade": (lv.get(k) or "N/A")} for k, label in GRADE_FIELDS]
    score, rating = _num(lv.get("livability_score")), lv.get("livability_rating") or "-"
    better = _num(lv.get("better_than_percentage"))

    # The AHJ itself when AreaVibes rates it, else it is named and the nearest rated AHJ stands in.
    unrated = ahj if ahj and _key(ahj.get("name")) != _key(match.get("name")) else None
    site_place = unrated["namelsad"] if unrated and unrated.get("contains_site") else None
    if within:
        place_text = f"The project site lies within {city}, {state}, the Authority Having Jurisdiction (AHJ), which was evaluated directly."
    elif site_place:
        place_text = (
            f"The project site lies within {site_place}, which is not rated by AreaVibes; therefore, the nearest rated "
            f"Authority Having Jurisdiction (AHJ), {city}, {state} (approximately {distance_mi:g} miles from the site), "
            "was evaluated."
        )
    elif unrated:
        unrated_mi = round((unrated.get("distance_m") or 0) / METERS_PER_MILE, 1)
        place_text = (
            f"The project site is not within any city or town. The nearest Authority Having "
            f"Jurisdiction (AHJ), {unrated['namelsad']} (approximately {unrated_mi:g} miles from the site), is not "
            f"rated by AreaVibes; therefore, the nearest rated AHJ, {city}, {state} (approximately {distance_mi:g} miles "
            "from the site), was evaluated."
        )
    else:
        place_text = (
            f"The project site is not within any city or town; therefore, the nearest Authority "
            f"Having Jurisdiction (AHJ), {city}, {state} (approximately {distance_mi:g} miles from the site), was evaluated."
        )
    body = (
        "AreaVibes assigns livability scores to U.S. cities based on multiple quality-of-life indicators. "
        f"{place_text} According to AreaVibes, {city} has a livability score of {score:g}, which is categorized as "
        f"\"{rating}\"" + (f", and the city ranks better than approximately {better:g}% of U.S. cities" if better is not None else "")
        + "."
    )
    good = [g["label"] for g in grades if 0 <= _grade_rank(g["grade"]) <= 5]
    weak = [g["label"] for g in grades if _grade_rank(g["grade"]) >= 9]
    if good:
        body += f" Relative strengths include {_join(good).lower()}."
    if weak:
        body += f" Lower-scoring factors include {_join(weak).lower()}."
    if "datacenter" in project_types:
        body += (
            " While quality of life is not a direct determinant of feasibility, it influences the ability to attract "
            "and retain the skilled workforce needed for long-term data center operations, and community acceptance "
            "of large infrastructure investment."
        )
    else:
        body += (
            " While quality of life is not a direct determinant of project feasibility, it indicates local workforce "
            "availability for construction and operations and can inform community engagement during permitting."
        )
    table_data = [
        {"metric": "Livability Score", "value": f"{score:g} ({rating})" if score is not None else "-"},
        {"metric": "Better Than (U.S. cities)", "value": f"{better:g}%" if better is not None else "-"},
        {"metric": "State Rank / U.S. Rank", "value": f"{lv.get('state_rank') or '-'} / {lv.get('usa_rank') or '-'}"},
        {"metric": "State / U.S. Average Livability", "value": f"{lv.get('state_avg_livability') or '-'} / {lv.get('usa_avg_livability') or '-'}"},
        {"metric": "Population", "value": f"{int(_num(lv.get('population'))):,}" if _num(lv.get("population")) is not None else "-"},
        {"metric": "Median Age", "value": str(lv.get("median_age") or "-")},
    ]
    return {
        "places_geojson": _places_geojson(match, unrated, city),
        "place": {
            "city": city, "state": state, "state_code": match["state_code"],
            "within_site": within, "distance_miles": 0.0 if within else distance_mi,
            "site_place": site_place,
        },
        "livability": {"score": score, "rating": rating, "better_than_pct": better, "url": lv.get("url")},
        "grades": grades,
        "table_data": table_data,
        "analysis_summary": body,
        "source": "AreaVibes livability index",
    }


def _places_geojson(match: dict[str, Any], unrated: Optional[dict[str, Any]], city: str) -> dict[str, Any]:
    """The evaluated AHJ's outline and, when another AHJ contains or is nearest to the site, that one too."""
    features = []
    for place, role, name in ((match, "evaluated", city),
                              (unrated, "ahj", (unrated or {}).get("namelsad"))):
        if place and isinstance(place.get("geometry"), dict):
            features.append({"type": "Feature", "geometry": place["geometry"],
                             "properties": {"name": name, "role": role}})
    return {"type": "FeatureCollection", "features": features}


def _key(name: Any) -> str:
    """Place-name match key (mirrors _KEY in SQL)."""
    return "".join(ch for ch in str(name or "") if ch.isalnum()).lower()


def _join(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]
