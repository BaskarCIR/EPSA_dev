"""Adjoining parcels are built from parcel vector tiles: neighbours kept, project parcels dropped."""

import mercantile
import pytest
from mapbox_vector_tile import encode
from shapely.geometry import box, mapping

from app.services.report_builder import adjoining_parcels as ap

TILE = mercantile.Tile(x=7546, y=13342, z=15)


def _encode(parcels):
    """An MVT tile whose parcels are given in tile units (0..4096, y up)."""
    return encode(
        [{"name": "parcels", "features": [{"geometry": geom.wkt, "properties": props} for props, geom in parcels]}],
        default_options={"extents": 4096},
    )


def _lonlat(x0, y0, x1, y1):
    left, bottom, right, top = mercantile.bounds(TILE)
    fx = lambda v: left + (right - left) * v / 4096
    fy = lambda v: bottom + (top - bottom) * v / 4096
    return box(fx(x0), fy(y0), fx(x1), fy(y1))


@pytest.fixture
def tiles(monkeypatch):
    content = _encode(
        [
            ({"robust_id": "P", "parcel_id": "121862", "owner": "PROJECT"}, box(1000, 1000, 2000, 2000)),
            ({"robust_id": "N", "parcel_id": "1", "owner": "NEIGHBOUR"}, box(2000, 1000, 3000, 2000)),
            ({"robust_id": "F", "parcel_id": "2", "owner": "FAR AWAY"}, box(3500, 3500, 3900, 3900)),
        ]
    )

    async def fake_fetch(client, tiles):
        return {t: content for t in tiles if t == TILE}

    monkeypatch.setattr(ap, "_fetch_tiles", fake_fetch)
    monkeypatch.setattr(ap, "_tiles_for", lambda bounds: {TILE})
    ap._cache.clear()


async def test_keeps_neighbours_and_drops_project_and_far_parcels(tiles):
    project = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": mapping(_lonlat(1000, 1000, 2000, 2000))}]}
    result = await ap.adjoining_parcels(project, ["121862"])
    assert [f["properties"]["owner"] for f in result["features"]] == ["NEIGHBOUR"]


async def test_project_parcel_dropped_even_without_its_id(tiles):
    project = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": mapping(_lonlat(1000, 1000, 2000, 2000))}]}
    result = await ap.adjoining_parcels(project)
    assert [f["properties"]["parcel_id"] for f in result["features"]] == ["1"]


def _f(**props):
    return {"type": "Feature", "properties": props, "geometry": None}


def test_summary_falls_back_to_county_land_use_class_without_land_cover():
    summary = ap.summarize(
        [
            _f(acres=10, land_use="Residential", buildings=1),
            _f(acres=20, land_use="Residential", buildings=1),
            _f(acres=5, land_use="Commercial", buildings=2),
            _f(acres=1, buildings=0),
        ]
    )
    assert summary["land_use"] == "Residential (2), Commercial (1)"
    assert summary["text"] == (
        "4 parcels adjoin the project (about 36 ac). "
        "They are mainly residential and commercial, with recorded buildings on 3 of them."
    )


def test_summary_names_only_the_main_land_cover():
    # The shape ReportAll gives for Project Vial's neighbours; detail belongs to Figure B2.
    summary = ap.summarize(
        [
            _f(acres=134, buildings=0, land_cover={"Cultivated Crops": 100.0, "Grassland/Herbaceous": 30.0, "Developed, Open Space": 4.0}),
            _f(acres=75, buildings=0, land_cover={"Grassland/Herbaceous": 40.0, "Pasture/Hay": 10.0, "Deciduous Forest": 25.0}),
            _f(acres=24, buildings=2, land_cover={"Developed, Low Intensity": 4.0, "Grassland/Herbaceous": 20.0}),
        ]
    )
    assert summary["land_cover"] == "cropland 43%, grassland 39%, forest 11%, pasture/hay 4%, developed land 3%"
    assert summary["main_cover"] == "cropland and grassland"
    assert summary["text"] == (
        "3 parcels adjoin the project (about 233 ac). "
        "They are mainly cropland and grassland, with recorded buildings on 1 of them."
    )


def test_main_cover_is_the_largest_when_nothing_dominates():
    shares = [("cropland", 18), ("grassland", 17), ("forest", 16)]
    assert ap.main_covers(shares) == ["cropland"]
    assert ap.main_covers([]) == []


def test_summary_without_buildings_or_cover():
    assert ap.summarize([_f(acres=5, buildings=0)])["text"] == (
        "1 parcel adjoins the project (about 5 ac). It has no recorded buildings."
    )


def test_land_cover_is_parsed_from_the_tile_string():
    assert ap.parse_land_cover('{"Cultivated Crops": 30.32, "Open Water": "1.5"}') == {"Cultivated Crops": 30.32, "Open Water": 1.5}
    assert ap.parse_land_cover("not json") == {}
    assert ap.parse_land_cover(None) == {}


def test_summary_with_no_neighbours():
    assert ap.summarize([])["count"] == 0


def test_nlcd_names_group_by_prefix():
    assert ap._cover_group("Barren Land (Rock/Sand/Clay)") == "barren land"
    assert ap._cover_group("Developed, High Intensity") == "developed land"
    assert ap._cover_group("Something New") == "something new"
