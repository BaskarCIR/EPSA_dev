"""
Resolve SQL table names per country and report section from in-repo country config (sectionDataSources).
"""

import logging
import re
from typing import Optional

from app.data.country_config_defaults import DEFAULT_COUNTRY_CONFIGS
from app.services.country_config_service import country_config_service, normalize_country_code

logger = logging.getLogger(__name__)

_QUALIFIED_TABLE_RE = re.compile(
    r"^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)?$"
)


def assert_safe_qualified_table(table: str) -> str:
    """Validate schema.table before interpolating into SQL."""
    if not table or not _QUALIFIED_TABLE_RE.match(table):
        raise SectionDataSourceError(f"Invalid qualified table name: {table!r}")
    return table


class SectionDataSourceError(Exception):
    pass


class SectionDataSourceResolver:
    async def get_table(
        self,
        country_code: str,
        section_id: str,
        logical_key: str,
        *,
        required: bool = True,
    ) -> Optional[str]:
        """
        section_id: backend snake_case task name (e.g. county_sentiment_analysis).
        logical_key: key in config tables dict (e.g. boundary, parcels).
        """
        code = normalize_country_code(country_code)
        private = await country_config_service.get_private_config(code)
        if not private:
            if required:
                raise SectionDataSourceError(f"No private config for country {code}")
            return None

        section_cfg = private.sectionDataSources.get(section_id)
        if not section_cfg:
            if required:
                raise SectionDataSourceError(
                    f"No sectionDataSources entry for {section_id} in {code}"
                )
            return None

        table = section_cfg.tables.get(logical_key)
        if not table and required:
            raise SectionDataSourceError(
                f"No table '{logical_key}' for section {section_id} in {code}"
            )
        if table:
            return assert_safe_qualified_table(table)
        return None

    async def get_tables_for_section(
        self, country_code: str, section_id: str
    ) -> dict:
        code = normalize_country_code(country_code)
        private = await country_config_service.get_private_config(code)
        if not private:
            return {}
        section_cfg = private.sectionDataSources.get(section_id)
        if not section_cfg:
            return {}
        return dict(section_cfg.tables)


    def get_table_sync(
        self,
        country_code: str,
        section_id: str,
        logical_key: str,
        *,
        required: bool = True,
    ) -> Optional[str]:
        """Synchronous lookup from in-memory defaults (tests / sync endpoints)."""
        code = normalize_country_code(country_code)
        doc = DEFAULT_COUNTRY_CONFIGS.get(code)
        if not doc:
            if required:
                raise SectionDataSourceError(f"No default config for country {code}")
            return None
        section_cfg = doc.private.sectionDataSources.get(section_id)
        if not section_cfg:
            if required:
                raise SectionDataSourceError(
                    f"No sectionDataSources entry for {section_id} in {code}"
                )
            return None
        table = section_cfg.tables.get(logical_key)
        if not table and required:
            raise SectionDataSourceError(
                f"No table '{logical_key}' for section {section_id} in {code}"
            )
        if table:
            return assert_safe_qualified_table(table)
        return None


section_data_source_resolver = SectionDataSourceResolver()
