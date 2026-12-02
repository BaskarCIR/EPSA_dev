from app.utils.narrative_format import format_distance_miles, is_placeholder_value


def test_format_distance_miles_near_zero_shows_dash():
    assert format_distance_miles(0) == "-"
    assert format_distance_miles(0.0) == "-"
    assert format_distance_miles(0.004) == "-"
    assert format_distance_miles("0") == "-"


def test_format_distance_miles_real_values():
    assert format_distance_miles(1.5) == "1.50"
    assert format_distance_miles(12.345) == "12.35"
    assert format_distance_miles(None) == "-"
    assert format_distance_miles("") == "-"


def test_is_placeholder_value():
    assert is_placeholder_value("N/A")
    assert not is_placeholder_value("Facility A")
