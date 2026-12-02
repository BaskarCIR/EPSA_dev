"""Report progress counts the sections the user selected, for every project type and hybrid."""

import asyncio
import json
import re
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from app.api.v1.endpoints import full_report_data as frd

SECTIONS_TS = Path(__file__).resolve().parents[4] / "frontend" / "src" / "constants" / "reportSections.ts"
LISTS = {"solar": "SOLAR_SECTIONS", "bess": "BESS_SECTIONS", "datacenter": "DATACENTER_SECTIONS"}
COMBINATIONS = [
    ("solar", []), ("bess", []), ("datacenter", []),
    ("solar", ["bess"]), ("datacenter", ["solar", "bess"]), ("datacenter", ["bess"]), ("datacenter", ["solar"]),
]
SQUARE = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {
    "type": "Polygon", "coordinates": [[[-93.65, 34.56], [-93.63, 34.56], [-93.63, 34.58], [-93.65, 34.58], [-93.65, 34.56]]]}}]}


def _page_sections(primary: str, components: list) -> list:
    """Section ids the report page offers (getSectionsForProject: union of each technology's list)."""
    text = SECTIONS_TS.read_text(encoding="utf-8")
    ids: list = []
    for t in [primary, *components]:
        block = re.search(rf"export const {LISTS[t]}: ReportSectionItem\[\] = \[(.*?)\];", text, re.S).group(1)
        for sid in re.findall(r'id: "([^"]+)"', block):
            if sid not in ids:
                ids.append(sid)
    return ids


async def _first_status(primary: str, components: list, selected: list, ai: bool) -> dict:
    request = frd.FullReportRequest(project_id="p", selected_sections=selected)
    with patch("app.services.ai_report_writer.is_configured", return_value=ai):
        gen = frd.generate_report_events(request, SQUARE, "AR", "Montgomery", primary, MagicMock(),
                                         project_components=components)
        try:
            async for event in gen:
                payload = json.loads(event.split("data: ", 1)[1])
                if payload.get("type") == "status":
                    return payload
        finally:
            await gen.aclose()
    raise AssertionError("no status event")


@pytest.mark.parametrize("primary,components", COMBINATIONS)
@pytest.mark.parametrize("ai", [False, True])
def test_total_matches_the_selected_sections(primary, components, ai, recwarn):
    selected = _page_sections(primary, components)
    status = asyncio.run(_first_status(primary, components, selected, ai))
    assert status["total"] == len(selected), (primary, components, status["total"], len(selected))


def test_a_section_counts_once_when_all_its_tasks_are_done():
    names = ["aviation_communication_compliance", "fcc", "meteorology_assessment", "fema_nri_analysis",
             "bess_technology_overview", "bess_safety_requirements", "executive_summary", "ai_report_insights",
             "fcc_only_when_alone"]
    sections = frd.progress_sections(names)
    assert sections["aviation_communication_compliance"] == {"aviation_communication_compliance", "fcc"}
    assert sections["executive_summary"] == {"executive_summary", "ai_report_insights"}
    assert len(sections) == 5
    # Without its parent, a helper task is a section of its own.
    assert frd.progress_sections(["fcc"]) == {"fcc": {"fcc"}}


def test_selected_ids_map_to_backend_sections():
    assert frd.selected_backend_sections(["nearby-water-body", "technology-overview", "quality-of-life"]) == {
        "waterbodies", "bess_technology_overview", "quality_of_life"}
    assert frd.selected_backend_sections(None) is None
