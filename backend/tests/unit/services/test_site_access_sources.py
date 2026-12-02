"""Site access: nearest named road from the road network, nearest public airport from FAA runways."""

from unittest.mock import patch

from app.api.v1.endpoints import geoprocessing as gp


def test_nearest_airport_skips_heliports_and_names_the_runway():
    airports = [
        {"id": "1TX", "name": "Hospital", "type": "Heliport", "use": "Public", "longest_runway_ft": 40,
         "distance_mi": 1.0, "direction": "N", "lat": 31.3, "lon": -100.4},
        {"id": "SJT", "name": "San Angelo Rgnl/Mathis Fld", "type": "Airport", "use": "Public",
         "longest_runway_ft": 8054, "distance_mi": 4.86, "direction": "WNW", "lat": 31.36, "lon": -100.5},
    ]
    with patch("app.services.faa_notice_criteria.db_nearby_airports", return_value=airports) as lookup:
        airport = gp.get_nearest_airport_db(31.32, -100.42)
    assert lookup.call_args.kwargs["use"] == "Public"
    assert airport["name"] == "San Angelo Rgnl/Mathis Fld (SJT)"
    assert airport["vicinity"] == "Public-use airport, longest runway 8,054 ft, 4.9 mi WNW"
    assert (airport["lat"], airport["lon"]) == (31.36, -100.5)


def test_nearest_named_road_is_measured_from_the_site_boundary():
    class Session:
        def execute(self, query, params):
            self.sql, self.params = str(query), params

            class R:
                def mappings(self_inner):
                    return self_inner

                def first(self_inner):
                    return {"name": "Whiteley Rd", "distance_m": 12.0, "lat": 38.68, "lon": -75.82}

            return R()

        def close(self):
            pass

    session = Session()
    aoi = {"type": "Polygon", "coordinates": [[[-75.83, 38.675], [-75.81, 38.675], [-75.81, 38.69], [-75.83, 38.675]]]}
    with patch.object(gp, "get_db", return_value=iter([session])):
        road = gp.get_nearest_named_road_db(38.68, -75.82, aoi)
    assert "full_name IS NOT NULL" in session.sql and '"Polygon"' in session.params["site"]
    assert road == {"name": "Whiteley Rd", "lat": 38.68, "lon": -75.82, "distance_miles": 0.01, "source": "road network"}
