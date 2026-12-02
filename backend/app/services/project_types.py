"""Project types and hybrid projects.

A project keeps a primary ``projectType`` ('solar' | 'bess' | 'datacenter').
A hybrid project lists the other technologies it includes in
``projectComponents``; e.g. a data center with solar and storage is
``projectType='datacenter'`` + ``projectComponents=['solar', 'bess']``.

Mirrors frontend/src/constants/projectTypes.ts. Gate behaviour on
``has_project_type`` instead of comparing ``projectType`` directly.
"""

from __future__ import annotations

from typing import Any, Iterable, Optional

PROJECT_TYPES = ("solar", "bess", "datacenter")

# (primary, components) of every allowed hybrid. The data center is primary whenever present.
HYBRID_COMBINATIONS = (
    ("solar", ("bess",)),
    ("datacenter", ("solar", "bess")),
    ("datacenter", ("bess",)),
    ("datacenter", ("solar",)),
)


def normalize_primary(value: Any) -> str:
    text = str(value or "").strip().lower()
    return text if text in PROJECT_TYPES else "solar"


def normalize_components(primary: str, components: Optional[Iterable[Any]]) -> list[str]:
    """Known, de-duplicated component types, excluding the primary type, in canonical order."""
    wanted = {str(c).strip().lower() for c in (components or [])}
    return [t for t in PROJECT_TYPES if t in wanted and t != primary]


def is_allowed_combination(primary: str, components: Iterable[str]) -> bool:
    comps = set(normalize_components(primary, components))
    if not comps:
        return True
    return any(p == primary and set(c) == comps for p, c in HYBRID_COMBINATIONS)


def project_types(primary: Any, components: Optional[Iterable[Any]] = None) -> list[str]:
    """Primary type followed by its components."""
    p = normalize_primary(primary)
    return [p, *normalize_components(p, components)]


def project_types_from_doc(project_data: Optional[dict]) -> list[str]:
    data = project_data or {}
    return project_types(data.get("projectType"), data.get("projectComponents"))


def has_project_type(types: Iterable[str], project_type: str) -> bool:
    return project_type in set(types)


def analytics_type_bucket(project_data: Optional[dict]) -> str:
    """Bucket for counting projects by type: 'hybrid' for hybrid projects, else the stored type as-is."""
    data = project_data or {}
    raw = data.get("projectType", data.get("type", "unknown"))
    if normalize_components(normalize_primary(raw), data.get("projectComponents")):
        return "hybrid"
    return raw
