"""Choosing and placing USGS topographic maps for the C4 figures."""

import numpy as np

from app.services.report_builder import topo_maps as tm


def test_picks_the_most_detailed_sheet_of_the_year():
    records = [
        {"OBJECTID": 1, "Map_Name": "Waco", "DateCurrent": 1985, "Imprint_Year": 1985, "Map_Scale": 100000},
        {"OBJECTID": 2, "Map_Name": "Waco", "DateCurrent": 1985, "Imprint_Year": 1992, "Map_Scale": 100000},
        {"OBJECTID": 3, "Map_Name": "Waco", "DateCurrent": 1954, "Imprint_Year": 1985, "Map_Scale": 250000},
        {"OBJECTID": 4, "Map_Name": "Abbott", "DateCurrent": 1979, "Imprint_Year": 1979, "Map_Scale": 24000},
    ]
    # The map dated 1985 wins over one only reprinted in 1985; the latest printing of it is kept.
    assert [r["OBJECTID"] for r in tm.pick_historical(records, 1985)] == [2]
    assert tm.pick_historical(records, 2001) == []


def test_picks_the_latest_us_topo_edition_of_the_year_per_quadrangle():
    items = [
        {"title": "USGS US Topo 7.5-minute map for Abbott, TX 2019", "publicationDate": "2019-03-11", "downloadURL": "a.pdf"},
        {"title": "USGS US Topo 7.5-minute map for Abbott, TX 2016", "publicationDate": "2016-02-16", "downloadURL": "b.pdf"},
        {"title": "US Topo 7.5-minute map for Abbott, TX", "publicationDate": "2022-07-12", "downloadURL": "c.pdf"},
    ]
    assert [i["downloadURL"] for i in tm.pick_us_topo(items, 2019)] == ["a.pdf"]
    assert [tm._quad_name(i) for i in tm.pick_us_topo(items, 2022)] == ["Abbott, TX"]
    assert tm.available_years([{"DateCurrent": 1985}], items) == [1985, 2016, 2019, 2022]


def test_describes_the_map_for_the_note():
    assert tm.describe([{"kind": "us-topo", "name": "Abbott, TX"}], 2019) == "USGS US Topo 7.5-minute map, Abbott, TX (2019), 1:24,000"
    assert (
        tm.describe([{"kind": "historical", "name": "Waco, TX", "scale": 100000}], 1985)
        == "USGS historical topographic map, Waco, TX (1985), 1:100,000"
    )


def test_affine_fit_maps_corners_both_ways():
    geo = np.array([[-97.14, 31.86], [-97.14, 32.02], [-96.98, 32.01], [-96.98, 31.85]])
    page = np.array([[0.0, 2000.0], [0.0, 0.0], [1700.0, 10.0], [1700.0, 2010.0]])
    there = tm.apply_affine(tm.fit_affine(geo, page), geo)
    back = tm.apply_affine(tm.fit_affine(page, geo), there)
    assert np.allclose(back, geo, atol=1e-3)


def test_names_several_sheets_once_with_their_state():
    maps = [{"kind": "us-topo", "name": n} for n in ("Peoria, TX", "Abbott, TX", "Malone, TX")]
    assert tm.describe(maps, 2010) == "USGS US Topo 7.5-minute maps, Abbott, Malone and Peoria, TX (2010), 1:24,000"
