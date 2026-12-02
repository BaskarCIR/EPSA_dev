"""Regression: electrical PDF subsections render when feature lists are empty."""

import pytest

from tests.unit.pdf.helpers import assert_empty_section_renders, paragraph_blob


def _processor():
    pytest.importorskip("matplotlib")
    pytest.importorskip("plotly")
    pytest.importorskip("reportlab")

    from app.api.v1.endpoints.pdf.pdf_electrical_infrastructure_processor import (
        ElectricalInfrastructureProcessor,
    )
    from app.api.v1.endpoints.pdf.pdf_numbering_manager import DocumentStateManager
    from app.api.v1.endpoints.pdf.pdf_styles import create_pdf_styles

    return ElectricalInfrastructureProcessor(DocumentStateManager(), create_pdf_styles())


def _section(*, electricity_price_data=None, interconnection_queue=None):
    from app.api.v1.endpoints.pdf.pdf_models import ElectricalInfrastructureData, Section

    electrical = ElectricalInfrastructureData(
        county="Butte",
        state="CA",
        service_territories=None,
        electricity_price_data=electricity_price_data,
        interconnection_queue=interconnection_queue,
        distribution_lines=None,
        transmission_lines=None,
        substations=None,
    )
    return Section(
        sectionName="electrical-infrastructure",
        title="Electrical Infrastructure",
        electricalInfrastructureData=electrical,
    )


def test_processor_renders_all_subsections_without_features():
    proc = _processor()
    section = _section()

    assert_empty_section_renders(
        proc,
        section,
        required_substrings=[
            "Electrical Infrastructure",
            "Service Territories",
            "Interconnection Queue",
            "Distribution Lines within 1 Mile",
            "Transmission Lines",
            "Substations",
        ],
    )
    blob = paragraph_blob(proc.process_section(section))
    assert "Average Electricity Price" not in blob
    assert "No interconnection requests" in blob
    assert "0.00 MW" not in blob
    assert "no distribution lines" in blob.lower()
    assert "no transmission lines" in blob.lower()
    assert "no substations" in blob.lower()
    assert "identified 0" not in blob.lower()

    from reportlab.platypus import PageBreakIfNotEmpty, Spacer

    flowables = proc.process_section(section)
    texts = []
    for item in flowables:
        plain = getattr(item, "getPlainText", None)
        texts.append(plain() if callable(plain) else None)
    trans_idx = next(i for i, text in enumerate(texts) if text and "no transmission lines" in text.lower())
    sub_idx = next(i for i, text in enumerate(texts) if text and text.strip().endswith("Substations"))
    between = flowables[trans_idx + 1:sub_idx]
    assert not any(isinstance(item, Spacer) for item in between)
    assert between == [item for item in between if isinstance(item, PageBreakIfNotEmpty)]


def test_processor_renders_electricity_price_when_payload_present():
    pytest.importorskip("reportlab")
    from reportlab.platypus import Table

    proc = _processor()
    section = _section(
        electricity_price_data={
            "state_description": "California",
            "state_code": "CA",
            "period": "2024-01",
            "state_data": [{"sector_name": "residential", "price": 20.1}],
            "usa_data": [{"sector_name": "residential", "price": 16.0}],
        }
    )

    flowables = proc.process_section(section)
    blob = paragraph_blob(flowables)
    assert "Average Electricity Price" in blob
    assert any(isinstance(item, Table) for item in flowables)


def test_processor_renders_interconnection_queue_table():
    pytest.importorskip("reportlab")
    from reportlab.platypus import Table

    proc = _processor()
    section = _section(
        interconnection_queue=[
            {
                "application_id": "Q-123",
                "poi_name": "Test POI",
                "status": "Active",
                "transmission_owner": "Test Utility",
                "fuel": "Solar",
                "capacity_mw": 125.0,
                "iso_type": "RTO",
                "service_type": "Network",
            }
        ]
    )

    flowables = proc.process_section(section)
    blob = paragraph_blob(flowables)
    assert "Interconnection Queue" in blob
    assert "1 interconnection request" in blob
    assert any(isinstance(item, Table) for item in flowables)
