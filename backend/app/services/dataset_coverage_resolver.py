"""Look up whether a dataset exists nationally and for a given admin1 (state)."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Optional

from sqlalchemy import text

from app.core.database import SessionLocal
from app.services.country_config_service import normalize_country_code
from app.services.section_data_source_resolver import assert_safe_qualified_table

logger = logging.getLogger(__name__)

COVERED = "covered"
UNAVAILABLE = "unavailable"
_ACTIVE_STATUSES = ("active", "stale")


def qualify_dataset_table(table_name: str) -> str:
    name = (table_name or "").strip()
    if "." not in name:
        name = f"public.{name}"
    return assert_safe_qualified_table(name)


def normalize_admin1_code(value: Optional[str]) -> Optional[str]:
    if not value or not isinstance(value, str):
        return None
    code = value.strip().upper()
    if len(code) >= 2 and code.replace(" ", "").isalnum():
        return code[:8]
    return None


def extract_admin1_code(project_data: Optional[dict]) -> Optional[str]:
    """Read the project state from Firestore-shaped project documents."""
    if not isinstance(project_data, dict):
        return None
    loc = project_data.get("projectLocation") or project_data.get("location") or {}
    raw = None
    if isinstance(loc, dict):
        raw = loc.get("state_code") or loc.get("stateCode") or loc.get("state")
    raw = raw or project_data.get("state_code") or project_data.get("stateCode")
    return normalize_admin1_code(raw if isinstance(raw, str) else None)


@dataclass(frozen=True)
class DatasetGrainCoverage:
    status: str
    table: Optional[str] = None

    @property
    def is_covered(self) -> bool:
        return self.status == COVERED and bool(self.table)


@dataclass(frozen=True)
class DatasetCoverage:
    country_code: str
    dataset_key: str
    admin1_code: Optional[str]
    national: DatasetGrainCoverage
    state: DatasetGrainCoverage


class DatasetCoverageResolver:
    def __init__(self) -> None:
        self._cache: dict[tuple[str, str], list[dict[str, Any]]] = {}

    def clear_cache(self) -> None:
        self._cache.clear()

    def resolve(
        self,
        country_code: str,
        dataset_key: str,
        admin1_code: Optional[str] = None,
    ) -> DatasetCoverage:
        country = normalize_country_code(country_code)
        key = (dataset_key or "").strip().lower()
        admin1 = normalize_admin1_code(admin1_code)
        rows = self._library_rows(country, key)

        national = DatasetGrainCoverage(status=UNAVAILABLE)
        state = DatasetGrainCoverage(status=UNAVAILABLE)

        for row in rows:
            level = (row.get("level") or "").strip().lower()
            status = (row.get("status") or "").strip().lower()
            if status not in _ACTIVE_STATUSES:
                continue
            table = qualify_dataset_table(row["table_name"]) if row.get("table_name") else None
            if not table:
                continue
            if level == "national":
                national = DatasetGrainCoverage(status=COVERED, table=table)
            elif level == "state" and admin1:
                covered_states = {
                    str(code).upper()
                    for code in (row.get("coverage_states") or [])
                    if code
                }
                if admin1 in covered_states:
                    state = DatasetGrainCoverage(status=COVERED, table=table)

        return DatasetCoverage(
            country_code=country,
            dataset_key=key,
            admin1_code=admin1,
            national=national,
            state=state,
        )

    def _library_rows(self, country_code: str, dataset_key: str) -> list[dict[str, Any]]:
        cache_key = (country_code, dataset_key)
        if cache_key in self._cache:
            return self._cache[cache_key]
        query = text(
            """
            SELECT level, table_name, status, coverage_states
            FROM epsa_dataset_library
            WHERE country_code = :country_code
              AND dataset_key = :dataset_key
            """
        )
        db = SessionLocal()
        try:
            result = db.execute(
                query, {"country_code": country_code, "dataset_key": dataset_key}
            )
            rows = [dict(row._mapping) for row in result]
            self._cache[cache_key] = rows
            return rows
        except Exception:
            logger.exception(
                "dataset catalogue lookup failed for %s/%s", country_code, dataset_key
            )
            return []
        finally:
            db.close()


dataset_coverage_resolver = DatasetCoverageResolver()
