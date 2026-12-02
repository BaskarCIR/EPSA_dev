"""The PDF reports national and state historic inventories as separate tables."""

from types import SimpleNamespace

from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, Table

from app.api.v1.endpoints.pdf.pdf_environmental_processor import EnvironmentalProcessor
from app.api.v1.endpoints.pdf.pdf_models import ArchaeologicalTableRow
from app.services.archaeological_site_analysis import NRHP_SOURCE

STATE_SOURCE = "Maryland Inventory of Historic Properties"


def _row(name, source):
    return ArchaeologicalTableRow(
        property_name=name,
        address="1 Main St",
        city="Rockville",
        county="Montgomery",
        state="MD",
        resource_type="Building",
        site_number="M-12-3",
        source=source,
        distance_miles=0.5,
    )


def _flowables(rows, title, key):
    """Call the builder against a stub so no fonts or document state are needed."""
    styles = getSampleStyleSheet()
    stub = SimpleNamespace(
        arch_header_style=styles["Normal"],
        arch_data_style=styles["Normal"],
        styles={"TableCaption": styles["Normal"]},
        state_manager=SimpleNamespace(add_table=lambda *a, **k: "Table 1"),
        get_section_name=lambda: "environmental",
    )
    bound = EnvironmentalProcessor._archaeological_table_flowables.__get__(stub)
    return bound(rows, title, key)


def test_empty_level_produces_no_heading_or_table():
    assert _flowables([], "State Historic Inventory Sites", "k") == []


def test_level_with_rows_produces_caption_and_table():
    out = _flowables([_row("Old Mill", NRHP_SOURCE)], "National Register of Historic Places Sites", "k")

    assert len(out) == 3
    assert isinstance(out[0], Paragraph)
    assert "National Register of Historic Places Sites" in out[0].getPlainText()
    assert isinstance(out[2], Table)


def test_each_level_only_carries_its_own_rows():
    rows = [_row("Old Mill", NRHP_SOURCE), _row("Stone House", STATE_SOURCE)]

    national = [r for r in rows if (r.source or "") == NRHP_SOURCE]
    state = [r for r in rows if (r.source or "") != NRHP_SOURCE]

    assert [r.property_name for r in national] == ["Old Mill"]
    assert [r.property_name for r in state] == ["Stone House"]

    # One header row plus one data row in each table.
    assert len(_flowables(national, "National", "a")[2]._cellvalues) == 2
    assert len(_flowables(state, "State", "b")[2]._cellvalues) == 2
