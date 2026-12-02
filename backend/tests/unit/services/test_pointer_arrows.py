"""T&E and historic places screenshots point at small features outside the site with arrows."""

from shapely.geometry import Point, shape

from app.services import screenshot_section_config as ssc

SITE = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {
    "type": "Polygon", "coordinates": [[[-93.65, 34.56], [-93.63, 34.56], [-93.63, 34.58], [-93.65, 34.58], [-93.65, 34.56]]]}}]}


def _point(lng, lat, **props):
    return {"type": "Feature", "properties": props, "geometry": {"type": "Point", "coordinates": [lng, lat]}}


def test_one_arrow_per_feature_outside_the_site_pointing_at_it():
    feature = _point(-93.615, 34.545)  # south-east of the site
    shafts, heads = ssc._pointer_arrow_layers(SITE, [feature, _point(-93.64, 34.57)], 2)  # second one is on the site
    assert len(shafts["data"]["features"]) == len(heads["data"]["features"]) == 1
    tip = max(shape(heads["data"]["features"][0]["geometry"]).exterior.coords,
              key=lambda c: -Point(c).distance(Point(-93.615, 34.545)))
    # The head ends just short of the feature, not on top of it.
    assert 0 < Point(tip).distance(Point(-93.615, 34.545)) < 0.002
    assert shafts["line"]["line-color"] == heads["paint"]["fill-color"] == ssc.POINTER_ARROW_COLOR


def test_every_outside_feature_gets_an_arrow_up_to_ten_and_buffers_are_ignored():
    far = [_point(-93.60 + i * 0.002, 34.54) for i in range(8)]
    ring = {"type": "Feature", "properties": {"isBuffer": True}, "geometry": SITE["features"][0]["geometry"]}
    assert len(ssc._pointer_arrow_layers(SITE, far + [ring], 2)[0]["data"]["features"]) == 8
    eleven = [_point(-93.60 + i * 0.002, 34.54) for i in range(ssc.POINTER_ARROW_MAX + 1)]
    assert ssc._pointer_arrow_layers(SITE, eleven, 2) == []


def test_no_arrows_when_every_feature_is_on_the_site():
    assert ssc._pointer_arrow_layers(SITE, [_point(-93.64, 34.57)], 2) == []


def test_historic_places_and_critical_habitat_maps_carry_the_arrows():
    nrhp = [_point(-93.615, 34.545, constraintType="nrhp_site")]
    data = {"data": {"archaeological_analysis": {"site_features": nrhp, "state_dataset": "covered"}}}
    config = ssc.build_map_config("environmental_due_diligence", "archaeological", SITE, data, "t", "s")
    assert any((l.get("line") or {}).get("line-color") == ssc.POINTER_ARROW_COLOR for l in config["layers"])


def _arrow_count(config):
    return sum(len(l["data"]["features"]) for l in config["layers"]
               if (l.get("line") or {}).get("line-color") == ssc.POINTER_ARROW_COLOR)


def test_every_search_radius_map_points_at_small_features():
    plants = {"type": "FeatureCollection", "features": [_point(-93.615, 34.545, name="Plant")]}
    data = {"data": {"powerplants": plants, "search_radius_miles": 5}}
    assert _arrow_count(ssc.build_map_config("power_plants", None, SITE, data, "t", "s")) == 1


def test_faa_notice_map_points_at_the_airport_past_the_boundary_points():
    """Screened points sit on (or a hair off) the boundary; they used to take every arrow slot."""
    corners = [(-93.65, 34.56), (-93.63, 34.56), (-93.63, 34.58), (-93.65, 34.58), (-93.6400001, 34.5599999)]
    notice = {"context_radius_nm": 10, "nearby_airports": [{"id": "7M3", "lat": 34.48, "lon": -93.55}],
              "screened_points": [{"lat": lat, "lon": lon, "label": f"P{i}"} for i, (lon, lat) in enumerate(corners)]}
    config = ssc.build_map_config("aviation_communication_compliance", "faa-notice-criteria", SITE,
                                  {"data": {"notice_criteria": notice}}, "t", "s")
    assert _arrow_count(config) == 1
