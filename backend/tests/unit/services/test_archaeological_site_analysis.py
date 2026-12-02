"""Unit tests for archaeological national+state query selection and copy."""

from app.services.archaeological_site_analysis import (
    NRHP_SOURCE,
    archaeological_detail_columns,
    build_archaeological_analysis_summary,
    collect_archaeological_features,
    normalize_state_site_properties,
    unique_sources,
)
from app.services.dataset_coverage_resolver import COVERED, UNAVAILABLE
from app.services.environmental_report_summary import resolve_environmental_analysis_text
from tests.unit.services.test_pdf_environmental_summary import _subsection


class _FakeResult:
    def __init__(self, features):
        self._features = features

    def scalar(self):
        return {"features": self._features}


class _FakeConn:
    def __init__(self):
        self.queries = []

    def execute(self, query, params):
        sql = str(query)
        self.queries.append((sql, params))
        if "admin1_code" in params:
            return _FakeResult(
                [
                    {
                        "properties": {
                            "source": "Maryland Inventory of Historic properties",
                            "distance_miles": 1.2,
                            "constraintType": "state_historic_site",
                        }
                    }
                ]
            )
        return _FakeResult(
            [
                {
                    "properties": {
                        "source": NRHP_SOURCE,
                        "distance_miles": 0.4,
                        "constraintType": "historic_site",
                    }
                }
            ]
        )


def test_texas_does_not_query_state_table():
    conn = _FakeConn()
    features, status = collect_archaeological_features(
        conn,
        nrhp_table="public.nrhp",
        state_table=None,
        admin1_code="TX",
        lat=31.0,
        lng=-100.0,
        buffer_meters=4800,
    )
    assert status == UNAVAILABLE
    assert len(conn.queries) == 1
    assert "us_s_archaeological" not in conn.queries[0][0]
    assert all("admin1_code" not in params for _, params in conn.queries)
    assert unique_sources(features) == [NRHP_SOURCE]


def test_maryland_queries_nrhp_and_state():
    conn = _FakeConn()
    features, status = collect_archaeological_features(
        conn,
        nrhp_table="public.nrhp",
        state_table="public.us_s_archaeological",
        admin1_code="MD",
        lat=39.0,
        lng=-76.0,
        buffer_meters=4800,
    )
    assert status == COVERED
    assert len(conn.queries) == 2
    assert any("us_s_archaeological" in sql for sql, _ in conn.queries)
    assert conn.queries[1][1]["admin1_code"] == "MD"
    assert unique_sources(features) == [
        NRHP_SOURCE,
        "Maryland Inventory of Historic Properties",
    ]


def test_empty_maryland_buffer_is_covered():
    class EmptyConn:
        def execute(self, query, params):
            return _FakeResult([])

    features, status = collect_archaeological_features(
        EmptyConn(),
        nrhp_table="public.nrhp",
        state_table="public.us_s_archaeological",
        admin1_code="MD",
        lat=39.0,
        lng=-76.0,
        buffer_meters=4800,
    )
    assert status == COVERED
    assert features == []
    summary = build_archaeological_analysis_summary(
        buffer_miles=2,
        national_count=0,
        state_count=0,
        state_sources=[],
        state_status=status,
        admin1_code="MD",
    )
    assert NRHP_SOURCE in summary
    assert "state archaeological dataset" in summary
    # Nothing anywhere: one fallback sentence, not a per-dataset empty clause.
    assert "No listed properties were identified." in summary
    assert "identified no listed properties" not in summary
    assert "not integrated" not in summary
    assert "Phase 1 Archaeological Survey" in summary


def test_unavailable_state_does_not_claim_no_sites_only():
    summary = build_archaeological_analysis_summary(
        buffer_miles=2,
        national_count=0,
        state_count=0,
        state_sources=[],
        state_status=UNAVAILABLE,
        admin1_code="TX",
    )
    assert NRHP_SOURCE in summary
    assert "not integrated" not in summary
    assert "may not have published this dataset" in summary
    assert "Texas" in summary
    assert "Phase 1 Archaeological Survey" in summary


def test_summary_lists_both_datasets():
    summary = build_archaeological_analysis_summary(
        buffer_miles=2,
        national_count=0,
        state_count=6,
        state_sources=["Maryland Inventory of Historic properties"],
        state_status=COVERED,
        admin1_code="MD",
    )
    assert NRHP_SOURCE in summary
    assert "Maryland Inventory of Historic Properties" in summary
    assert "identified 6 sites" in summary
    # The empty national inventory is left out rather than reported as empty.
    assert "no listed properties" not in summary
    assert "not integrated" not in summary


def test_report_fallback_uses_row_sources():
    subsection = _subsection(
        "archaeological",
        rows=[{"property_name": "A", "source": "Maryland Inventory of Historic properties"}],
    )
    text = resolve_environmental_analysis_text(subsection)
    assert "Maryland Inventory of Historic Properties" in text
    assert "state archaeological databases" not in text


def test_normalize_maryland_src_attr():
    props = normalize_state_site_properties(
        admin1_code="MD",
        source="Maryland Inventory of Historic properties",
        row_id=12,
        distance_miles=0.4,
        src_attr={
            "name": "BEE GARY",
            "fulladdress": "123 Main St",
            "town": "Cambridge",
            "county": "Dorchester",
            "class": "D-773",
            "propertyid": 54267,
        },
    )
    assert props["resource_name"] == "BEE GARY"
    assert props["address"] == "123 Main St"
    assert props["city"] == "Cambridge"
    assert props["county"] == "Dorchester"
    assert props["site_number"] == "D-773"
    assert props["resource_type"] == "-"
    assert props["property_id"] == "D-773"
    assert props["source"] == "Maryland Inventory of Historic Properties"
    assert "src_attr" not in props


def test_normalize_delaware_src_attr():
    props = normalize_state_site_properties(
        admin1_code="DE",
        source="Delaware Historic Markers",
        row_id=9,
        distance_miles=1.1,
        src_attr='{"marker_name":"Fort Christina","street_address":"E 7th St","county":"New Castle","category":"Hundred"}',
    )
    assert props["resource_name"] == "Fort Christina"
    assert props["address"] == "E 7th St"
    assert props["county"] == "New Castle"
    assert props["resource_type"] == "Hundred"


def test_normalize_connecticut_town_only():
    props = normalize_state_site_properties(
        admin1_code="CT",
        source="Connecticut Historic Sites",
        row_id=3,
        distance_miles=0.2,
        src_attr={"name": "Town Green", "town": "Guilford"},
    )
    assert props["resource_name"] == "Town Green"
    assert props["city"] == "Guilford"
    assert props["address"] == "-"
    assert props["state"] == "CT"


def test_state_query_maps_src_attr_before_return():
    class AttrConn:
        def execute(self, query, params):
            return _FakeResult(
                [
                    {
                        "properties": {
                            "id": 7,
                            "property_id": "7",
                            "admin1_code": "MD",
                            "state": "MD",
                            "source": "Maryland Inventory of Historic properties",
                            "src_attr": {
                                "name": "BEE GARY",
                                "fulladdress": "123 Main St",
                                "town": "Cambridge",
                                "class": "archaeological",
                                "propertyid": "D-123",
                            },
                            "distance_miles": 0.4,
                            "constraintType": "state_historic_site",
                        }
                    }
                ]
            )

    features, status = collect_archaeological_features(
        AttrConn(),
        nrhp_table="",
        state_table="public.us_s_archaeological",
        admin1_code="MD",
        lat=39.0,
        lng=-76.0,
        buffer_meters=4800,
    )
    assert status == COVERED
    props = features[0]["properties"]
    assert props["resource_name"] == "BEE GARY"
    assert props["address"] == "123 Main St"
    assert props["city"] == "Cambridge"
    assert "src_attr" not in props


def test_normalize_sparse_alabama_src_attr():
    props = normalize_state_site_properties(
        admin1_code="AL",
        source="Alabama Historic Atlas",
        row_id=44,
        distance_miles=0.8,
        src_attr={"county": "Mobile"},
    )
    assert props["resource_name"] == "Unnamed Property"
    assert props["address"] == "-"
    assert props["city"] == "-"
    assert props["county"] == "Mobile"
    assert props["property_id"] == "44"
    assert props["resource_type"] == "-"
    assert props["site_number"] == "-"


def test_maryland_table_shows_site_number_instead_of_type():
    columns = archaeological_detail_columns(
        [{"site_number": "D-773", "resource_type": "-"}]
    )
    assert columns == [("site_number", "Site Number")]


def test_maryland_legacy_class_key_still_maps_to_site_number():
    props = normalize_state_site_properties(
        admin1_code="MD",
        source="Maryland Inventory of Historic properties",
        row_id=1,
        distance_miles=0.1,
        src_attr={"name": "Hattie Lord Farm", "class": "D-773"},
    )
    assert props["site_number"] == "D-773"


def test_delaware_table_shows_type():
    columns = archaeological_detail_columns(
        [{"class": "-", "resource_type": "Hundred"}]
    )
    assert columns == [("resource_type", "Type")]
