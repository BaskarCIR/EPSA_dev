from app.services.project_types import analytics_type_bucket


def test_single_type_projects_keep_their_stored_type():
    assert analytics_type_bucket({"projectType": "bess"}) == "bess"
    assert analytics_type_bucket({"projectType": "datacenter", "projectComponents": []}) == "datacenter"
    assert analytics_type_bucket({"type": "wind"}) == "wind"
    assert analytics_type_bucket({}) == "unknown"


def test_hybrid_projects_count_once_as_hybrid():
    assert analytics_type_bucket({"projectType": "solar", "projectComponents": ["bess"]}) == "hybrid"
    assert analytics_type_bucket({"projectType": "datacenter", "projectComponents": ["solar", "bess"]}) == "hybrid"


def test_component_equal_to_primary_is_not_hybrid():
    assert analytics_type_bucket({"projectType": "solar", "projectComponents": ["solar"]}) == "solar"
