"""Nearby power plants and gas pipelines omit tables when there is no real data."""

from reportlab.platypus import KeepTogether, Table

from tests.unit.pdf.helpers import make_state_manager, make_styles, paragraph_blob


def _tables(flowables):
    found = []
    stack = list(flowables)
    while stack:
        item = stack.pop()
        if isinstance(item, Table):
            found.append(item)
        inner = getattr(item, "_content", None)
        if inner:
            stack.extend(inner if isinstance(inner, list) else [inner])
    return found


def test_power_plants_empty_geojson_does_not_build_table():
    from app.api.v1.endpoints.pdf.pdf_models import Section
    from app.api.v1.endpoints.pdf.pdf_power_plants_processor import PowerPlantsProcessor

    proc = PowerPlantsProcessor(make_state_manager(), make_styles())
    section = Section(
        sectionName="power-plants",
        title="Nearby Power Plants",
        powerPlantsData={
            "total_powerplants": 0,
            "search_radius_miles": 10,
            "tableData": [],
            "powerplants": {"type": "FeatureCollection", "features": []},
        },
    )
    flowables = proc.process_section(section)
    assert flowables
    assert not _tables(flowables)
    blob = paragraph_blob(flowables)
    if not blob:
        # KeepTogether wraps paragraphs; unwrap for caption check
        inner = []
        for item in flowables:
            if isinstance(item, KeepTogether):
                inner.extend(getattr(item, "_content", []) or [])
        blob = paragraph_blob(inner)
    assert "Nearby Power Plants" not in blob or "Table " not in blob


def test_gas_pipelines_empty_geojson_does_not_build_table():
    from app.api.v1.endpoints.pdf.pdf_models import Section
    from app.api.v1.endpoints.pdf.pdf_gas_pipelines_processor import GasPipelinesProcessor

    proc = GasPipelinesProcessor(make_state_manager(), make_styles())
    section = Section(
        sectionName="gas-pipelines",
        title="Nearby Gas Pipelines",
        gasPipelinesData={
            "total_pipelines": 0,
            "search_radius_miles": 10,
            "tableData": [],
            "pipelines": {"type": "FeatureCollection", "features": []},
        },
    )
    flowables = proc.process_section(section)
    assert flowables
    assert not _tables(flowables)
