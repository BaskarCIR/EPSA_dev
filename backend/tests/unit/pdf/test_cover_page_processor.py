"""Unit tests for PDF cover page processor."""

from io import BytesIO
from unittest.mock import MagicMock, patch

import pytest
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter


def _minimal_report_request():
    pytest.importorskip("plotly")
    from app.api.v1.endpoints.pdf.pdf_models import ReportFormat, ReportRequest, Section

    return ReportRequest(
        projectNo="P-001",
        projectName="Test Project",
        location="Texas, USA",
        format=ReportFormat.PDF,
        sections=[Section(sectionName="cover", title="Cover")],
    )


def test_create_cover_page_invokes_canvas_draw():
    pytest.importorskip("matplotlib")

    from app.api.v1.endpoints.pdf.pdf_cover_page_processor import CoverPageProcessor

    mock_canvas = MagicMock()
    proc = CoverPageProcessor()
    proc.create_cover_page(mock_canvas, None, _minimal_report_request())
    assert mock_canvas.saveState.called
    assert mock_canvas.restoreState.called


def _cover_details(counties):
    from app.api.v1.endpoints.pdf.pdf_cover_page_processor import CoverPageProcessor
    from app.api.v1.endpoints.pdf.pdf_models import (
        CountySentimentData, MultiCountySentimentData, ReportFormat, ReportRequest, Section,
    )

    entries = [CountySentimentData(county=c, state=s, explanation="", sentiment_analysis="", module_used=m)
               for c, s, m in counties]
    request = ReportRequest(
        projectNo="P-001", projectName="Test Project", location="Montgomery, AR", format=ReportFormat.PDF,
        sections=[Section(sectionName="county-sentiment-analysis", title="County Sentiment",
                          multiCountySentimentData=MultiCountySentimentData(counties=entries))],
    )
    mock_canvas = MagicMock()
    CoverPageProcessor().create_cover_page(mock_canvas, None, request)
    return [c.args[2] for c in mock_canvas.drawString.call_args_list]


def test_hybrid_cover_keeps_county_and_state():
    pytest.importorskip("matplotlib")
    # One county listed once per technology is still one county.
    drawn = _cover_details([("Montgomery", "Arkansas", "datacenter"), ("Montgomery", "Arkansas", "solar"),
                            ("Montgomery", "Arkansas", "bess")])
    assert "Montgomery, AR" in drawn


def test_multi_county_cover_shows_the_state():
    pytest.importorskip("matplotlib")
    drawn = _cover_details([("Montgomery", "Arkansas", "solar"), ("Garland", "Arkansas", "solar")])
    assert "Arkansas" in drawn and "Montgomery, AR" not in drawn
