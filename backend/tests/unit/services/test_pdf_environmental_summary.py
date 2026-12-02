"""Regression tests for environmental report narrative resolution."""

from types import SimpleNamespace

from app.services.environmental_report_data import (
    build_env_subsection_environmental_data,
    extract_env_subsection_env_data,
)
from app.services.environmental_report_summary import resolve_environmental_analysis_text


def _subsection(name, *, summary="", rows=None, total_acres=0.0):
    return SimpleNamespace(
        name=name,
        environmentalData=SimpleNamespace(
            analysis_summary=summary,
            total_acres=total_acres,
            features_count=len(rows or []),
        ),
        federalWetlandsTableData=rows if name == "federal-wetlands" else None,
        stateWetlandsTableData=rows if name == "state-wetlands" else None,
        femaFloodTableData=rows if name == "fema-flood" else None,
        teSpeciesTableData=rows if name == "te-species" else None,
        archaeologicalTableData=rows if name == "archaeological" else None,
        conservationTableData=rows if name == "conservation" else None,
    )


def test_rows_override_contradictory_no_wetlands_summary():
    subsection = _subsection(
        "federal-wetlands",
        summary="The site contains <b>no</b> federal wetlands.",
        rows=[{"wetland_code": "PEM1A"}],
        total_acres=96.98,
    )

    text = resolve_environmental_analysis_text(subsection)

    assert "96.98 acres" in text
    assert "no federal wetlands" not in text.lower()


def test_zero_rounded_acres_produce_absence_instead_of_zero_value():
    subsection = _subsection(
        "state-wetlands",
        summary="The site contains 0.00 acres of state wetlands.",
        total_acres=0.004,
    )

    text = resolve_environmental_analysis_text(subsection)

    assert "<b>no</b> state wetlands" in text.lower()
    assert "0.00" not in text


def test_fema_zero_rounded_acres_produce_absence_instead_of_zero_value():
    subsection = _subsection(
        "fema-flood",
        summary="The proposed site contains 0.00 acres of flood zones.",
        total_acres=0.004,
    )

    text = resolve_environmental_analysis_text(subsection)

    assert "<b>no</b>" in text.lower()
    assert "flood" in text.lower()
    assert "0.00" not in text


def test_resolve_summary_absence_when_no_rows_and_no_summary():
    subsection = _subsection("state-wetlands")
    text = resolve_environmental_analysis_text(subsection)
    assert "<b>no</b> state wetlands" in text.lower()


def test_resolve_summary_overrides_contradictory_bolded_no_wetlands_text():
    subsection = _subsection(
        "federal-wetlands",
        summary=(
            "Based on the project's constraint map analysis, EPSA has reviewed the National "
            "Wetlands Inventory dataset for the project site and identified that <b>no</b> "
            "federal wetlands are present within the project boundary."
        ),
        rows=[{"wetland_code": "PEM1A", "wetland_type": "Freshwater Emergent Wetland", "state": "SC"}],
        total_acres=96.98,
    )
    text = resolve_environmental_analysis_text(subsection)
    assert "96.98 acres" in text
    assert "no federal wetlands are present" not in text.lower()


def test_extract_environmental_data_reads_wetland_analysis_block():
    source = {
        "federal_wetlands_analysis": {
            "total_acres": 12.5,
            "analysis_summary": "Federal wetlands cover 12.5 acres.",
            "features": [{"properties": {"attribute": "PEM1A"}}],
        }
    }

    metadata = extract_env_subsection_env_data(source, "federal-wetlands")

    assert metadata["total_acres"] == 12.5
    assert metadata["features_count"] == 1


def test_builder_falls_back_to_analysis_block_summary():
    source = {
        "federal_wetlands_analysis": {
            "total_acres": 12.5,
            "analysis_summary": "From analysis block.",
            "features": [{}],
        }
    }

    result = build_env_subsection_environmental_data(source, "federal-wetlands")

    assert result["analysis_summary"] == "From analysis block."
    assert result["total_acres"] == 12.5
    assert result["features_count"] == 1
