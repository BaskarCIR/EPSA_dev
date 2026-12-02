"""Fiber optics: read from the hexagons intersecting the site, as the manual DDRs read the FCC map."""

from unittest.mock import patch

from reportlab.platypus import Table

from tests.unit.pdf.helpers import make_state_manager, make_styles, paragraph_blob

HEX_A = {"type": "Polygon", "coordinates": [[[-93.64, 34.55], [-93.63, 34.55], [-93.63, 34.56], [-93.64, 34.55]]]}
HEX_B = {"type": "Polygon", "coordinates": [[[-93.62, 34.55], [-93.61, 34.55], [-93.61, 34.56], [-93.62, 34.55]]]}
SERVICE = {"brand_name": "Windstream Arkansas, LLC", "technology": "50", "max_advertised_download_speed": 2000,
           "max_advertised_upload_speed": 2000, "low_latency": 1, "business_residential_code": "X"}


def _feature(geometry, **props):
    return {"type": "Feature", "geometry": geometry, "properties": {**SERVICE, **props}}


def test_infra_reports_intersecting_hexagons_not_location_counts():
    from app.api.v1 import fiber_optics

    fc = {"type": "FeatureCollection", "features": [_feature(HEX_A), _feature(HEX_B),
                                                     _feature(HEX_B, max_advertised_download_speed=1000)]}
    site = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": HEX_A}]}
    with patch.object(fiber_optics, "clip_project_fiber_optics", return_value=fc):
        out = fiber_optics.fiberopticsinfra(site)
    assert (out["total_fiber_locations"], out["total_hexagons"]) == (2, 2)


def _render(data):
    from app.api.v1.endpoints.pdf.pdf_fiber_optics_processor import FiberOpticsProcessor
    from app.api.v1.endpoints.pdf.pdf_models import Section

    section = Section(sectionName="fiber-optics", title="Fiber Optics", fiberOpticsData=data)
    return FiberOpticsProcessor(make_state_manager(), make_styles()).process_section(section)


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


def test_summary_and_table_follow_the_manual_ddr():
    data = {"total_fiber_locations": 2, "total_hexagons": 2,
            "fiber_optics": {"features": [_feature(HEX_A), _feature(HEX_B), _feature(HEX_B)]}}
    flowables = _flatten(_render(data))
    [table] = [f for f in flowables if isinstance(f, Table)]
    body = [[c.getPlainText() for c in row] for row in table._cellvalues[1:]]
    assert body == [["Windstream Arkansas, LLC", "Fiber to the Premises", "2.0 Gbps", "2.0 Gbps", "Yes",
                     "Business & Residential"]]
    text = paragraph_blob(flowables)
    assert ("the project site is served by Windstream Arkansas, LLC offering Fiber to the Premises, with "
            "advertised speeds of up to 2,000 Mbps download and 2,000 Mbps upload, based on the 2 broadband "
            "hexagons intersecting the site boundary") in text
    assert "locations" not in text.lower()
