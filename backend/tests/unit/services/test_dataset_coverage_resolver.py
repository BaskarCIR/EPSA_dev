"""Unit tests for dataset catalogue coverage lookup."""

from app.services.dataset_coverage_resolver import (
    COVERED,
    UNAVAILABLE,
    DatasetCoverageResolver,
    extract_admin1_code,
)


def _resolver_with_rows(rows):
    resolver = DatasetCoverageResolver()
    resolver._cache[("US", "archaeological")] = rows
    return resolver


STATE_ROWS = [
    {
        "level": "state",
        "table_name": "us_s_archaeological",
        "status": "active",
        "coverage_states": ["AL", "AR", "CT", "DE", "MD"],
    }
]


def test_maryland_state_is_covered():
    resolver = _resolver_with_rows(STATE_ROWS)
    coverage = resolver.resolve("US", "archaeological", "md")
    assert coverage.state.status == COVERED
    assert coverage.state.table == "public.us_s_archaeological"
    assert coverage.state.is_covered


def test_alabama_state_is_covered():
    resolver = _resolver_with_rows(STATE_ROWS)
    coverage = resolver.resolve("us", "archaeological", "AL")
    assert coverage.state.is_covered


def test_texas_state_is_unavailable():
    resolver = _resolver_with_rows(STATE_ROWS)
    coverage = resolver.resolve("US", "archaeological", "TX")
    assert coverage.state.status == UNAVAILABLE
    assert not coverage.state.is_covered
    assert coverage.state.table is None


def test_national_is_independent_of_state_coverage():
    resolver = _resolver_with_rows(
        [
            {
                "level": "national",
                "table_name": "us_n_archaeological",
                "status": "active",
                "coverage_states": None,
            },
            *STATE_ROWS,
        ]
    )
    md = resolver.resolve("US", "archaeological", "MD")
    tx = resolver.resolve("US", "archaeological", "TX")
    assert md.national.is_covered
    assert tx.national.is_covered
    assert md.national.table == "public.us_n_archaeological"
    assert tx.national.table == "public.us_n_archaeological"
    assert md.state.is_covered
    assert not tx.state.is_covered


def test_planned_state_dataset_is_not_covered():
    resolver = _resolver_with_rows(
        [
            {
                "level": "state",
                "table_name": "us_s_archaeological",
                "status": "planned",
                "coverage_states": ["MD"],
            }
        ]
    )
    coverage = resolver.resolve("US", "archaeological", "MD")
    assert coverage.state.status == UNAVAILABLE


def test_extract_admin1_from_project_location():
    assert (
        extract_admin1_code({"projectLocation": {"state_code": "md"}}) == "MD"
    )
    assert extract_admin1_code({"state_code": "TX"}) == "TX"
    assert extract_admin1_code({}) is None
