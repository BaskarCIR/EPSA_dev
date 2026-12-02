"""Zoning PDF table is omitted when every cell is a placeholder."""

import pytest

from tests.unit.pdf.helpers import make_state_manager, make_styles, paragraph_blob


def _processor():
    pytest.importorskip("matplotlib")
    pytest.importorskip("plotly")
    pytest.importorskip("reportlab")

    from app.api.v1.endpoints.pdf.pdf_zoning_processor import ZoningProcessor

    return ZoningProcessor(make_state_manager(), make_styles())


def test_placeholder_only_rows_do_not_build_zoning_table():
    pytest.importorskip("reportlab")
    from reportlab.platypus import Table

    from app.api.v1.endpoints.pdf.pdf_models import Section, ZoningTableRow

    proc = _processor()
    section = Section(
        sectionName="zoning",
        title="AHJ & Zoning Analysis",
        zoningTableData=[
            ZoningTableRow(
                zone_code="NA",
                zone_name="Unknown",
                zone_type="NA",
                zone_sub_type="-",
            )
        ],
    )

    flowables = proc.process_section(section)
    assert not any(isinstance(item, Table) for item in flowables)
    assert "Table " not in paragraph_blob(flowables)


def test_real_zoning_row_still_builds_table():
    pytest.importorskip("reportlab")
    from reportlab.platypus import Table

    from app.api.v1.endpoints.pdf.pdf_models import Section, ZoningTableRow

    proc = _processor()
    section = Section(
        sectionName="zoning",
        title="AHJ & Zoning Analysis",
        zoningTableData=[
            ZoningTableRow(
                zone_code="R-1",
                zone_name="Unknown",
                zone_type="Residential",
                zone_sub_type="NA",
            )
        ],
    )

    flowables = proc.process_section(section)
    tables = [item for item in flowables if isinstance(item, Table)]
    assert tables
    blob = paragraph_blob(flowables)
    assert "Table " in blob

    cell_text = []
    for table in tables:
        for row in table._cellvalues:
            for cell in row:
                if hasattr(cell, "getPlainText"):
                    cell_text.append(cell.getPlainText())
                else:
                    cell_text.append(str(cell))
    rendered = "\n".join(cell_text)
    assert "R-1" in rendered
    assert "Unknown" in rendered
    assert "NA" in rendered


def test_unknown_zone_defaults_do_not_build_zoning_table():
    pytest.importorskip("reportlab")
    from reportlab.platypus import Table

    from app.api.v1.endpoints.pdf.pdf_models import Section, ZoningTableRow

    proc = _processor()
    section = Section(
        sectionName="zoning",
        title="AHJ & Zoning Analysis",
        zoningTableData=[
            ZoningTableRow(
                zone_code="Unknown",
                zone_name="Unknown Zone",
                zone_type="Unknown Type",
                zone_sub_type="Unknown Sub Type",
            )
        ],
    )

    flowables = proc.process_section(section)
    assert not any(isinstance(item, Table) for item in flowables)
    assert "Table " not in paragraph_blob(flowables)


def test_na_unknown_identity_omits_table_even_with_zone_type():
    pytest.importorskip("reportlab")
    from reportlab.platypus import Table

    from app.api.v1.endpoints.pdf.pdf_models import Section, ZoningTableRow

    proc = _processor()
    section = Section(
        sectionName="zoning",
        title="AHJ & Zoning Analysis",
        zoningTableData=[
            ZoningTableRow(
                zone_code="NA",
                zone_name="Unknown",
                zone_type="Residential",
                zone_sub_type="NA",
            )
        ],
    )

    flowables = proc.process_section(section)
    assert not any(isinstance(item, Table) for item in flowables)
    assert "Table " not in paragraph_blob(flowables)


def test_placeholder_zone_resources_do_not_build_table():
    pytest.importorskip("reportlab")
    from reportlab.platypus import Table

    from app.api.v1.endpoints.pdf.pdf_models import Section, ZoningTableRow

    proc = _processor()
    section = Section(
        sectionName="zoning",
        title="AHJ & Zoning Analysis",
        zoneResourcesData=[
            ZoningTableRow(
                zone_code="Unknown",
                zone_name="Unknown",
                zone_guide="NA",
                zone_link="NA",
            )
        ],
    )

    flowables = proc.process_section(section)
    assert not any(isinstance(item, Table) for item in flowables)
    blob = paragraph_blob(flowables)
    assert "Table " not in blob
    assert "Zone Resources" not in blob
