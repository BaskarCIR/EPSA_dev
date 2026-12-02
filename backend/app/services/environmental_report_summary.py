"""Resolve environmental report narratives against their table/map data."""

import re
from typing import Any, List, Optional

from app.services.archaeological_site_analysis import display_source_name


def _meaningful_summary(text: Optional[str]) -> bool:
    value = str(text or "").strip()
    return bool(value) and value.upper() not in ("NA", "N/A")


def _table_rows(subsection: Any) -> List[Any]:
    attr = {
        "federal-wetlands": "federalWetlandsTableData",
        "state-wetlands": "stateWetlandsTableData",
        "fema-flood": "femaFloodTableData",
        "te-species": "teSpeciesTableData",
        "archaeological": "archaeologicalTableData",
        "conservation": "conservationTableData",
    }.get(getattr(subsection, "name", ""))
    rows = getattr(subsection, attr, None) if attr else None
    return list(rows) if rows else []


def _env_attr(subsection: Any, key: str, default: Any = 0) -> Any:
    env_data = getattr(subsection, "environmentalData", None)
    return getattr(env_data, key, default) or default if env_data is not None else default


def _join_source_names(sources: List[str]) -> str:
    if not sources:
        return "the National Register of Historic Places"
    if len(sources) == 1:
        return sources[0]
    if len(sources) == 2:
        return f"{sources[0]} and {sources[1]}"
    return f"{', '.join(sources[:-1])}, and {sources[-1]}"


def _archaeological_sources_from_rows(rows: List[Any]) -> List[str]:
    seen: List[str] = []
    for row in rows:
        source = row.get("source") if isinstance(row, dict) else getattr(row, "source", None)
        display = display_source_name(str(source) if source else "")
        if display and display not in seen:
            seen.append(display)
    return seen


def _presence_summary(name: str, total_acres: float, count: int, rows: Optional[List[Any]] = None) -> str:
    if name == "federal-wetlands":
        if total_acres > 0:
            return (
                "Based on the project's constraint map analysis, EPSA has reviewed the National Wetlands Inventory dataset "
                f"for the project site and identified that the proposed site contains {total_acres:.2f} acres of "
                "federal wetlands within the project boundary. The figure illustrates the presence of wetlands on the proposed site."
            )
        return (
            "Based on the project's constraint map analysis, EPSA has reviewed the National Wetlands Inventory dataset "
            "for the project site and identified federal wetlands within the project boundary. "
            "The figure illustrates the presence of wetlands on the proposed site."
        )
    if name == "state-wetlands":
        if total_acres > 0:
            return (
                "Based on the project's constraint map analysis, EPSA has reviewed state wetlands data "
                f"for the project site and identified that the proposed site contains {total_acres:.2f} acres of "
                "state wetlands within the project boundary. The figure illustrates the presence of state wetlands on the proposed site."
            )
        return (
            "Based on the project's constraint map analysis, EPSA has reviewed state wetlands data "
            "for the project site and identified state wetlands within the project boundary. "
            "The figure illustrates the presence of state wetlands on the proposed site."
        )
    if name == "fema-flood":
        if total_acres > 0:
            return (
                "Based on the project's constraint map analysis, EPSA has reviewed the FEMA flood zone dataset "
                f"for the project site and identified FEMA-designated flood zones covering {total_acres:.2f} acres "
                "within the project boundary."
            )
        return (
            "Based on the project's constraint map analysis, EPSA has reviewed the FEMA flood zone dataset "
            "for the project site and identified FEMA-designated flood zones within the project boundary."
        )
    if name == "te-species":
        return (
            "EPSA has analyzed federal and state databases for threatened and endangered "
            f"species and identified {count} critical habitat feature{'' if count == 1 else 's'} "
            "within the analysis buffer around the project site."
        )
    if name == "archaeological":
        cited = _join_source_names(_archaeological_sources_from_rows(rows or []))
        return (
            f"EPSA has analyzed {cited} and identified {count} archaeological "
            f"site{'' if count == 1 else 's'} within the analysis area around the project site."
        )
    if name == "conservation":
        return (
            "EPSA has analyzed conservation easement databases and identified "
            f"{count} conservation easement{'' if count == 1 else 's'} within the analysis area around the project site."
        )
    return (
        "EPSA has analyzed available datasets for this environmental factor and identified "
        f"{count} feature{'' if count == 1 else 's'} within the analysis area."
    )


def _absence_summary(name: str, rows: Optional[List[Any]] = None) -> str:
    messages = {
        "federal-wetlands": (
            "Based on the project's constraint map analysis, EPSA has reviewed the National Wetlands Inventory dataset "
            "for the project site and identified that <b>no</b> federal wetlands are present within the project boundary."
        ),
        "state-wetlands": (
            "Based on the project's constraint map analysis, EPSA has reviewed state wetlands data "
            "for the project site and identified that <b>no</b> state wetlands are present within the project boundary."
        ),
        "fema-flood": (
            "Based on the project's constraint map analysis, EPSA has reviewed the FEMA flood zone dataset "
            "for the project site and determined that the proposed site is <b>not</b> located within any FEMA-designated "
            "flood zones, indicating <b>no</b> flood-related concerns for the project development."
        ),
        "te-species": (
            "EPSA has analyzed federal and state databases for threatened and endangered "
            "species but <b>no</b> critical habitats were identified in this area. However, it is "
            "recommended to consult with local wildlife authorities for the most current information."
        ),
        "archaeological": (
            f"EPSA has analyzed {_join_source_names(_archaeological_sources_from_rows(rows or []))} "
            "but <b>no</b> archaeological sites were identified in this area. However, it is "
            "recommended to consult with local historical preservation offices for the most current information."
        ),
        "conservation": (
            "EPSA has analyzed conservation easement databases but <b>no</b> conservation easements "
            "were identified in this area. However, it is recommended to consult with local "
            "conservation authorities for the most current information."
        ),
    }
    return messages.get(
        name,
        "EPSA has analyzed available datasets for this environmental factor but <b>no</b> "
        "features were identified in this area. However, it is recommended to consult "
        "with local authorities for the most current information.",
    )


def _claims_absence(text: str) -> bool:
    plain = re.sub(r"<[^>]+>", "", text).lower()
    phrases = (
        "no wetlands",
        "no wetland",
        "no federal wetlands",
        "no state wetlands",
        "no floodlands",
        "no flood",
        "not located within any fema",
        "no critical habitats",
        "no archaeological",
        "no conservation easements",
        "were not identified",
        "was not identified",
        "not identified in this area",
    )
    return any(phrase in plain for phrase in phrases)


def resolve_environmental_analysis_text(subsection: Any) -> str:
    """Return narrative text consistent with subsection acreage and feature rows."""
    name = getattr(subsection, "name", "")
    rows = _table_rows(subsection)
    count = len(rows) or int(_env_attr(subsection, "features_count", 0) or 0)
    acres = round(float(_env_attr(subsection, "total_acres", 0) or 0), 2)

    if name in ("federal-wetlands", "state-wetlands", "fema-flood") and count == 0 and acres < 0.01:
        return _absence_summary(name, rows)

    env_data = getattr(subsection, "environmentalData", None)
    stored = getattr(env_data, "analysis_summary", None) if env_data is not None else None
    if _meaningful_summary(stored):
        text = str(stored).strip()
        if count > 0 and _claims_absence(text):
            return _presence_summary(name, acres, count, rows)
        return text

    if count > 0:
        return _presence_summary(name, acres, count, rows)
    return _absence_summary(name, rows)
