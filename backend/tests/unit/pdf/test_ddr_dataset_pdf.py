"""PDF rendering of DDR dataset tabs (environmental) and the FAA notice criteria subsection."""

from reportlab.platypus import Table

from tests.unit.pdf.helpers import make_state_manager, make_styles, paragraph_blob


def _flatten(flowables):
    out, stack = [], list(flowables)
    while stack:
        item = stack.pop(0)
        inner = getattr(item, "_content", None)
        if inner:
            stack[:0] = inner if isinstance(inner, list) else [inner]
            continue
        out.append(item)
    return out


def test_environmental_dataset_subsection_renders_summary_and_table():
    from app.api.v1.endpoints.pdf.pdf_environmental_processor import EnvironmentalProcessor
    from app.api.v1.endpoints.pdf.pdf_models import Section

    section = Section(
        sectionName="environmental-due-diligence",
        title="Environmental Due Diligence",
        subsections=[{
            "name": "oil-gas-wells",
            "title": "Oil & Gas Wells",
            "environmentalData": {"analysis_summary": "No wells fall within the project boundary; one lies nearby."},
            "datasetTables": [{
                "key": "oil_gas_wells",
                "title": "Oil & Gas Wells",
                "status": "covered",
                "columns": [{"key": "well_id", "label": "API / Well ID"}, {"key": "distance_miles", "label": "Distance (mi)"},
                            {"key": "within_site", "label": "Within Site"}],
                "table_data": [{"well_id": "42-451-31234", "distance_miles": 0.8, "within_site": False}],
            }],
        }],
    )
    flowables = _flatten(EnvironmentalProcessor(make_state_manager(), make_styles()).process_section(section))
    blob = paragraph_blob(flowables)
    assert "Oil & Gas Wells" in blob
    assert "No wells fall within the project boundary; one lies nearby." in blob
    tables = [f for f in flowables if isinstance(f, Table)]
    assert any("42-451-31234" in str(t._cellvalues) for t in tables)


def test_aviation_notice_criteria_subsection():
    from app.api.v1.endpoints.pdf.pdf_aviation_processor import AviationProcessor
    from app.api.v1.endpoints.pdf.pdf_models import Section

    section = Section(
        sectionName="aviation-communication-compliance",
        title="Aviation and Communication Compliance",
        subsections=[{
            "name": "faa-notice-criteria",
            "title": "FAA Notice Criteria Obstruction Evaluation",
            "noticeCriteriaData": {
                "verdict": "not_required",
                "run_at": "2026-10-16T10:00:00+00:00",
                "source": "FAA OE/AAA Notice Criteria Tool",
                "structures": [{
                    "project_type": "bess", "faa_structure_type": "Power Plant", "faa_category": "ENERGY",
                    "height_ft": 20.0, "points_screened": 76, "points_exceeding": 0,
                    "table_points": [{"label": "P21", "lat": 41.02, "lon": -76.13, "height_ft": 20.0,
                                      "site_elev_ft": 1251, "amsl_ft": 1271.0, "exceeds": False}],
                    "notice_required": False,
                    "verdict": "Based on the information you provided, you are not required to file notice with the FAA.",
                }],
                "nearby_airports": [{"id": "HZL", "name": "Hazleton Rgnl", "type": "Airport", "use": "Public",
                                     "longest_runway_ft": 5001, "distance_nm": 6.5, "distance_mi": 7.53, "direction": "ESE"}],
                "energy_note": "The Structure Type you selected is identified as an Energy structure.",
                "analysis_summary": "The project does not exceed the notice criteria.\n\nThere are 5 facilities.",
            },
        }],
    )
    flowables = _flatten(AviationProcessor(make_state_manager(), make_styles()).process_section(section))
    assert "The project does not exceed the notice criteria." in paragraph_blob(flowables)
    tables = [f for f in flowables if isinstance(f, Table)]
    # Summary by technology, boundary points (one column per technology), nearby airports.
    assert len(tables) == 3
    blob = paragraph_blob(flowables)
    assert "OE/AAA Pre-screening Results by Technology" in blob
    points_header = [c.getPlainText() for c in tables[1]._cellvalues[0]]
    assert points_header[-1] == "BESS AMSL (ft) (20 ft AGL)" and tables[1]._cellvalues[1][-1].getPlainText() == "1271 (No)"
    assert blob.count("filing notice with the FAA is not required") == 1
    assert "classified as Energy structures" in blob and " you " not in f" {blob} ".lower()
