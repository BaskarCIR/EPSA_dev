"""Per allowed project-type combination: what generation runs, what the export keeps, what is captured.

Pure: generation is stopped at its first status event (no section coroutine is awaited), and the
PDF filter is evaluated with the helpers in pdf_simple_toc_integration.
"""

import asyncio
import json
import re
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from app.api.v1.endpoints import full_report_data as frd
from app.api.v1.endpoints.pdf import pdf_simple_toc_integration as toc
from app.services import screenshot_capture_service as ssc
from app.services.project_types import project_types
from app.services.report_request_builder import build_report_request

SECTIONS_TS = Path(__file__).resolve().parents[4] / "frontend" / "src" / "constants" / "reportSections.ts"
LISTS = {"solar": "SOLAR_SECTIONS", "bess": "BESS_SECTIONS", "datacenter": "DATACENTER_SECTIONS"}
COMBINATIONS = [
    ("solar", []), ("bess", []), ("datacenter", []),
    ("solar", ["bess"]), ("datacenter", ["solar", "bess"]), ("datacenter", ["bess"]), ("datacenter", ["solar"]),
]
SQUARE = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {
    "type": "Polygon", "coordinates": [[[-93.65, 34.56], [-93.63, 34.56], [-93.63, 34.58], [-93.65, 34.58], [-93.65, 34.56]]]}}]}

SOLAR_ONLY = {"system_design_equipment", "energy_yield_analysis"}
BESS_ONLY = {"battery_sizing", "bess_technology_overview", "bess_safety_requirements"}
DATACENTER_ONLY = {"waterbodies", "fiber_optics", "existing_datacenters"}


def _page_sections(primary, components):
    text = SECTIONS_TS.read_text(encoding="utf-8")
    ids = []
    for t in [primary, *components]:
        block = re.search(rf"export const {LISTS[t]}: ReportSectionItem\[\] = \[(.*?)\];", text, re.S).group(1)
        for sid in re.findall(r'id: "([^"]+)"', block):
            if sid not in ids:
                ids.append(sid)
    return ids


def _generated_tasks(primary, components, selected):
    """Task names generate_report_events schedules (captured where progress is computed)."""
    seen = {}
    real = frd.progress_sections

    def spy(names):
        seen["names"] = list(names)
        return real(names)

    async def run():
        request = frd.FullReportRequest(project_id="p", selected_sections=selected)
        with patch("app.services.ai_report_writer.is_configured", return_value=False), \
                patch.object(frd, "progress_sections", spy):
            gen = frd.generate_report_events(request, SQUARE, "AR", "Montgomery", primary, MagicMock(),
                                             project_components=components)
            try:
                async for event in gen:
                    if json.loads(event.split("data: ", 1)[1]).get("type") == "status":
                        return
            finally:
                await gen.aclose()

    asyncio.run(run())
    return seen["names"]


def _pdf_kept(request):
    """Section names the PDF loop keeps (mirrors pdf_simple_toc_integration lines ~477-517)."""
    project_type = toc._resolve_pdf_project_type(request)
    kept = []
    for section in request.sections:
        name = toc._normalize_section_key(section.sectionName)
        hybrid = project_types(project_type, request.projectComponents)
        if len(hybrid) > 1:
            if not toc._hybrid_section_applies(name, hybrid):
                continue
        elif project_type == "bess" and (name in toc._SOLAR_ONLY_SECTIONS or name in toc._DATACENTER_SECTION_MARKERS):
            continue
        elif project_type == "datacenter" and (name in toc._SOLAR_ONLY_SECTIONS or name in toc._BESS_ONLY_SECTIONS):
            continue
        elif project_type in ("", "solar") and name in toc._BESS_ONLY_SECTIONS:
            continue
        kept.append(name)
    return project_type, kept


@pytest.mark.parametrize("primary,components", COMBINATIONS)
def test_generation_and_pdf_follow_the_combination(primary, components, recwarn):
    types = set([primary, *components])
    tasks = set(_generated_tasks(primary, components, _page_sections(primary, components)))

    assert bool(tasks & SOLAR_ONLY) == ("solar" in types), tasks & SOLAR_ONLY
    assert bool(tasks & {"battery_sizing", "bess_technology_overview"}) == ("bess" in types)
    assert bool(tasks & {"waterbodies", "fiber_optics", "existing_datacenters"}) == ("datacenter" in types)
    assert ("iso_procedure_timeline" in tasks) == (types != {"datacenter"})

    report_json = {"project_id": "p", "project_type": primary, "project_components": components,
                   "sections": {k: {"data": {"x": 1}} for k in tasks}, "screenshots": {}}
    req = build_report_request(report_json, "P", "Montgomery, AR")
    pdf_type, kept = _pdf_kept(req)
    assert pdf_type == primary
    # Nothing generated for the type is dropped by the PDF type filter.
    assert len(kept) == len(req.sections), set(s.sectionName for s in req.sections) - set(kept)


@pytest.mark.parametrize("primary,components", COMBINATIONS)
def test_no_report_computes_state_datacenter_stats(primary, components, recwarn):
    # Not part of the manual DDRs, so no report generates it.
    assert "state_datacenter_stats" not in _generated_tasks(primary, components, _page_sections(primary, components))


NON_MAP_SECTIONS = ["feasibility_matrix", "county_sentiment_analysis", "iso_procedure_timeline",
                    "bess_technology_overview", "bess_safety_requirements", "ai_report_insights"]


@pytest.mark.parametrize("section", NON_MAP_SECTIONS)
def test_no_screenshot_for_sections_without_a_map(section):
    assert ssc._targets_for_section({section: {"data": {"x": 1}}}, section) == []
