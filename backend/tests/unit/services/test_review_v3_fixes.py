"""Review v3: the AHJ named with no zoning data, Quality of Life's AHJ map."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from tests.unit.pdf.helpers import make_state_manager, make_styles, paragraph_blob

SITE = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {
    "type": "Polygon", "coordinates": [[[-93.65, 34.56], [-93.63, 34.56], [-93.63, 34.58], [-93.65, 34.58], [-93.65, 34.56]]]}}]}
SQUARE = {"type": "Polygon", "coordinates": [[[-93.62, 34.55], [-93.60, 34.55], [-93.60, 34.57], [-93.62, 34.55]]]}


def test_zoning_failure_still_names_the_nearest_ahj():
    from app.api.v1.endpoints import full_report_data as frd

    nearest = {"name": "Mount Ida city", "type": "Nearest AHJ", "source": "nearest_ahj", "distance_miles": 0.8,
               "coordinates": {"latitude": 34.57, "longitude": -93.64}}
    with patch.object(frd.zoning, "analyze_zoning", AsyncMock(side_effect=[RuntimeError("zoning down"), SimpleNamespace()])), \
            patch.object(frd, "serialize_response", return_value={"geojson": {"features": []}}), \
            patch.object(frd.zoning_details, "determine_ahj", return_value=nearest) as determine:
        result = asyncio.run(frd.process_combined_zoning_analysis(SITE, "Montgomery County"))
    assert result["ahj_info"] == nearest and determine.call_args.args[2] == "Montgomery County"


def _zoning_text(rows):
    from app.api.v1.endpoints.pdf.pdf_models import Section
    from app.api.v1.endpoints.pdf.pdf_zoning_processor import ZoningProcessor

    section = Section(sectionName="zoning", title="Zoning", zoningTableData=rows, ahjInfo={
        "name": "Mount Ida city", "type": "Nearest AHJ", "source": "nearest_ahj", "distance_miles": 0.8,
        "coordinates": {"latitude": 34.57, "longitude": -93.64}})
    return paragraph_blob(ZoningProcessor(make_state_manager(), make_styles()).process_section(section))


def test_no_zoning_rows_no_pointer_to_a_table():
    text = _zoning_text([])
    assert "the nearest AHJ is Mount Ida city" in text and "Refer to the table below" not in text
    rows = [{"zone_code": "A-1", "zone_name": "Agricultural", "zone_type": "-", "zone_sub_type": "-"}]
    assert "Refer to the table below" in _zoning_text(rows)


def test_quality_of_life_carries_and_maps_the_ahj_outlines():
    from app.services import quality_of_life as qol
    from app.services import screenshot_section_config as ssc

    match = {"name": "Mount Ida", "state_code": "AR", "contains_site": False, "distance_m": 1300.0,
             "geometry": SQUARE, "livability": {"city": "Mount Ida", "state": "Arkansas", "livability_score": 60}}
    ahj = {"name": "Oden", "namelsad": "Oden CDP", "contains_site": True, "distance_m": 0.0, "geometry": SQUARE}
    data = qol.build_quality_of_life(match, ahj, ["solar"])
    assert [f["properties"] for f in data["places_geojson"]["features"]] == [
        {"name": "Mount Ida", "role": "evaluated"}, {"name": "Oden CDP", "role": "ahj"}]

    config = ssc.build_map_config("quality_of_life", None, SITE, {"data": data}, "t", "s")
    assert any((l.get("line") or {}).get("line-width") == 2.5 for l in config["layers"])
    assert config["legend"]["title"] == "Authority Having Jurisdiction"


def test_quality_of_life_is_captured_as_a_map():
    from app.services import screenshot_capture_service as cap

    assert "quality_of_life" not in cap.EXCLUDED_SECTIONS
    assert cap.SIMPLE_SECTION_KEYS["quality_of_life"] == "quality-of-life"


def _presence(**lines):
    from app.api.v1.endpoints.pdf.pdf_observations_recommendations_processor import (
        ObservationsRecommendationsProcessor,
    )

    data = SimpleNamespace(**{"distribution_lines": [], "transmission_lines": [], "substations": [], **lines})
    return ObservationsRecommendationsProcessor(make_state_manager(), make_styles())._infrastructure_presence(data)


def test_electrical_states_only_what_was_found():
    assert _presence() == "No distribution line, transmission line or substation was identified within the search radius."
    assert _presence(substations=[{"name": "S"}]) == (
        "A substation was identified within the search radius; no distribution line or transmission line was identified.")
    full = _presence(distribution_lines=[1], transmission_lines=[1], substations=[1])
    assert full == "A distribution line, a transmission line and a substation were identified within the search radius."


def test_interconnection_voltage_follows_the_preliminary_design_capacity():
    from app.api.v1.endpoints.pdf.pdf_observations_recommendations_processor import (
        ObservationsRecommendationsProcessor,
    )

    p = ObservationsRecommendationsProcessor(make_state_manager(), make_styles())
    # No capacity on the request: the preliminary PV design's AC capacity, then the BESS power.
    assert p._poi_capacity("N/A", SimpleNamespace(ac_capacity_mw=118.8), {"energy_requirement_mw": 500}) == "118.8 MWac"
    assert p._poi_capacity("N/A", None, {"energy_requirement_mw": 500}) == "500 MWac"
    assert p._poi_capacity("650 MWp / 500 MWac Solar", SimpleNamespace(ac_capacity_mw=1), None) == "650 MWp / 500 MWac Solar"

    p._current_project_capacity = "118.8 MWac"
    electrical = SimpleNamespace(distribution_lines=[], transmission_lines=[], service_territories=[],
                                 substations=[{"name": "Mount Ida", "city": "Mount Ida", "dist": 3.2}],
                                 interconnection_queue=[])
    text = p._build_electrical_infra_summary(electrical)
    assert "A substation was identified within the search radius" in text
    assert "A new transmission line of 161 kV may need to be constructed" in text and "12.47" not in text


def test_pdf_project_overview_keeps_the_bold_highlights():
    from app.api.v1.endpoints.pdf.pdf_executive_summary_processor import ExecutiveSummaryProcessor

    insights = {"project_overview": ["The site covers <b>644.44 acres</b> in <b>Montgomery County</b>."]}
    flowables = ExecutiveSummaryProcessor(make_state_manager(), make_styles())._project_overview_flowables(insights)
    markup = flowables[1].text
    assert "<font name='AvenirNext-Bold'>644.44 acres</font>" in markup
    assert "<font name='AvenirNext-Bold'>Montgomery County</font>" in markup


def test_a_figure_and_its_caption_stay_on_one_page():
    import io

    from PIL import Image as PILImage
    from reportlab.platypus import Image, KeepTogether, Paragraph, Spacer

    from app.api.v1.endpoints.pdf.pdf_base_processor import keep_subsection_headings_with_content

    png = io.BytesIO()
    PILImage.new("RGB", (16, 9)).save(png, format="PNG")
    png.seek(0)
    styles = make_styles()
    figure, caption = Image(png, width=100, height=56), Paragraph("Figure 1: Map", styles["FigureCaption"])
    text = Paragraph("After.", styles["DefinitionParagraph"])
    out = keep_subsection_headings_with_content([figure, Spacer(1, 4), caption, text])
    assert isinstance(out[0], KeepTogether) and out[0]._content[-1] is caption and out[1] is text
