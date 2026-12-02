"""Regression: executive summary PDF processor handles missing data."""

import pytest

from tests.unit.pdf.helpers import assert_empty_section_renders, make_state_manager, make_styles


def test_returns_empty_when_no_executive_summary_data():
    pytest.importorskip("matplotlib")
    pytest.importorskip("plotly")

    from app.api.v1.endpoints.pdf.pdf_executive_summary_processor import (
        ExecutiveSummaryProcessor,
    )
    from app.api.v1.endpoints.pdf.pdf_models import Section

    proc = ExecutiveSummaryProcessor(make_state_manager(), make_styles())
    section = Section(sectionName="executive-summary", title="Executive Summary")
    assert proc.process_section(section) == []


def test_renders_with_minimal_executive_summary_data():
    pytest.importorskip("matplotlib")
    pytest.importorskip("plotly")

    from unittest.mock import patch

    from app.api.v1.endpoints.pdf.pdf_executive_summary_processor import (
        ExecutiveSummaryProcessor,
    )
    from app.api.v1.endpoints.pdf.pdf_models import ExecutiveSummaryData, Section

    data = ExecutiveSummaryData(
        state_code="TX",
        overview="Overview text for testing.",
        quick_facts=["Fact one"],
        energy_indicators=[
            ["Section", "Metric", "Value", "Units"],
            ["Generation", "Solar", "100", "MW"],
        ],
        power_mix={},
        operational_capacity={"Solar": 100.0},
    )
    section = Section(
        sectionName="executive-summary",
        title="Executive Summary",
        executiveSummaryData=data,
    )
    proc = ExecutiveSummaryProcessor(make_state_manager(), make_styles())
    with patch(
        "app.api.v1.endpoints.pdf.pdf_executive_summary_processor.generate_power_generation_treemap_plotly",
        return_value=None,
    ):
        assert_empty_section_renders(
            proc,
            section,
            required_substrings=["Executive Summary", "State Overview"],
        )
