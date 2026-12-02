from app.services.csa_analysis_map import display_place_name


def test_display_place_name():
    assert display_place_name("grand_traverse") == "Grand Traverse"
    assert display_place_name("alabama") == "Alabama"
    assert display_place_name("") == ""
