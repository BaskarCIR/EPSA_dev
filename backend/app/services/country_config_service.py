"""
Country configuration — single source of truth in backend code (country_config_defaults.py).
Not stored in Firestore.
"""

import logging
from typing import Dict, List, Optional, Set

from app.data.country_config_defaults import DEFAULT_COUNTRY_CONFIGS
from app.models.country_config import (
    CountryConfigDocument,
    CountryListItem,
    CountryPrivateConfig,
    CountryPublicConfig,
    DdrSection,
)

logger = logging.getLogger(__name__)

# Frontend kebab-case id -> backend snake_case task key
FRONTEND_TO_BACKEND_SECTION: Dict[str, str] = {
    "nearby-water-body": "waterbodies",
    "technology-overview": "bess_technology_overview",
    "power-plants": "powerplants",
    "gas-pipelines": "gas_pipelines",
    "fiber-optics": "fiber_optics",
    "existing-datacenters": "existing_datacenters",
    "executive-summary": "executive_summary",
    "county-sentiment-analysis": "county_sentiment_analysis",
    "site-access": "site_access",
    "land-ownership-details": "land_ownership_details",
    "solar-resource": "solar_resource",
    "meteorology-assessment": "meteorology_assessment",
    "constraint-map-analysis": "constraint_map_analysis",
    "iso-procedure-timeline": "iso_procedure_timeline",
    "system-design-equipment": "system_design_equipment",
    "energy-yield-analysis": "energy_yield_analysis",
    "aviation-communication-compliance": "aviation_communication_compliance",
    "environmental-due-diligence": "environmental_due_diligence",
    "protected-species-analysis": "protected_species_analysis",
    "financial-incentives": "financial_incentives",
    "battery-sizing": "battery_sizing",
    "bess-technology-overview": "bess_technology_overview",
    "bess-safety-requirements": "bess_safety_requirements",
    "fema-nri-analysis": "fema_nri_analysis",
}


def normalize_country_code(code: Optional[str]) -> str:
    if not code or not str(code).strip():
        return "US"
    c = str(code).strip().upper()
    if c == "UK":
        return "GB"
    return c


def frontend_section_to_backend(section_id: str) -> str:
    if section_id in FRONTEND_TO_BACKEND_SECTION:
        return FRONTEND_TO_BACKEND_SECTION[section_id]
    return section_id.replace("-", "_")


def get_project_country_code(project_data: Optional[dict]) -> str:
    if not project_data:
        return "US"
    raw = project_data.get("country_code") or project_data.get("country")
    return normalize_country_code(raw)


class CountryConfigService:
    """Loads country config from in-repo defaults only."""

    async def get_country_document(
        self, country_code: str, use_cache: bool = True  # noqa: ARG002
    ) -> Optional[CountryConfigDocument]:
        code = normalize_country_code(country_code)
        return DEFAULT_COUNTRY_CONFIGS.get(code)

    async def get_public_config(self, country_code: str) -> Optional[CountryPublicConfig]:
        doc = await self.get_country_document(country_code)
        return doc.public if doc else None

    async def get_private_config(self, country_code: str) -> Optional[CountryPrivateConfig]:
        doc = await self.get_country_document(country_code)
        return doc.private if doc else None

    async def list_countries(self, enabled_only: bool = True) -> List[CountryListItem]:
        items: List[CountryListItem] = []
        for code, cfg in DEFAULT_COUNTRY_CONFIGS.items():
            if not enabled_only or cfg.public.enabled:
                items.append(
                    CountryListItem(
                        countryCode=code,
                        displayName=cfg.public.displayName,
                        enabled=cfg.public.enabled,
                    )
                )
        return sorted(items, key=lambda x: x.countryCode)

    def _sections_for_type(
        self, doc: CountryConfigDocument, project_type: str
    ) -> List[DdrSection]:
        pt = (project_type or "solar").lower()
        rs = doc.public.reportSectionsByProjectType
        if pt == "bess":
            return rs.bess
        if pt == "datacenter":
            return rs.datacenter
        return rs.solar

    async def get_enabled_frontend_section_ids(
        self, country_code: str, project_type: str
    ) -> Set[str]:
        doc = await self.get_country_document(country_code)
        if not doc:
            return set()
        return {
            s.id for s in self._sections_for_type(doc, project_type) if s.enabled
        }

    async def get_enabled_backend_section_ids(
        self, country_code: str, project_type: str
    ) -> Set[str]:
        frontend_ids = await self.get_enabled_frontend_section_ids(country_code, project_type)
        return {frontend_section_to_backend(fid) for fid in frontend_ids}

    async def validate_selected_sections(
        self,
        country_code: str,
        project_type: str,
        selected_sections: List[str],
    ) -> Optional[str]:
        enabled = await self.get_enabled_frontend_section_ids(country_code, project_type)
        if not enabled:
            return f"No report sections configured for country {country_code}"
        unknown = [s for s in selected_sections if s not in enabled]
        if unknown:
            return (
                f"Sections not available for {normalize_country_code(country_code)} "
                f"({project_type}): {', '.join(unknown)}"
            )
        return None


country_config_service = CountryConfigService()
