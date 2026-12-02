from app.utils.cover_format import format_cover_data


def test_land_cover_dict_uses_acres_not_percent():
    assert (
        format_cover_data({"Forest": 12.5, "Grassland": 3}, unit="acres")
        == "Forest: 12.50 acres; Grassland: 3 acres"
    )


def test_land_cover_skips_zero_and_empty():
    assert format_cover_data({"Forest": 0, "Water": None}, unit="acres") == "-"


def test_land_cover_string_percent_converted_to_acres():
    assert format_cover_data("Forest: 12%", unit="acres") == "Forest: 12 acres"


def test_crop_cover_uses_acres():
    assert format_cover_data({"Developed/Open Space": 3.83}, unit="acres") == (
        "Developed/Open Space: 3.83 acres"
    )
    assert format_cover_data({"Corn": 80.0}) == "Corn: 80 acres"


def test_placeholder_cover():
    assert format_cover_data("-") == "-"
    assert format_cover_data(None) == "-"
