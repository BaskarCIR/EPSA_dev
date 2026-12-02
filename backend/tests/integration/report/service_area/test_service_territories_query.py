"""DB integration: service territories for saved AOI geometry."""

import os
import pickle
from pathlib import Path

import pytest

pytestmark = pytest.mark.integration


def _db_tests_enabled() -> bool:
    return (os.getenv("EPSA_RUN_DB_TESTS") or "").strip().lower() in {
        "1",
        "true",
        "yes",
        "y",
        "on",
    }


@pytest.mark.skipif(
    not _db_tests_enabled(),
    reason="Set EPSA_RUN_DB_TESTS=1 to run Postgres integration tests",
)
def test_service_territories_returns_features_for_saved_aoi():
    from app.api.v1.electric_infra import get_service_territories
    from shapely.wkb import dumps as dump_wkb

    default_aoi_path = Path(__file__).resolve().with_name("aoi_union.pkl")
    aoi_path = Path(os.getenv("EPSA_SERVICE_TERRITORY_AOI_PKL") or default_aoi_path)
    assert aoi_path.exists(), f"Expected AOI file at {aoi_path}"

    with aoi_path.open("rb") as f:
        geom = pickle.load(f)
    boundary_wkb_hex = dump_wkb(geom, hex=True)

    out = get_service_territories(boundary_wkb_hex)

    assert isinstance(out, dict)
    assert out.get("type") == "FeatureCollection"
    assert isinstance(out.get("features"), list)
    assert len(out["features"]) >= 1, (
        "Expected at least one intersecting service territory for saved AOI"
    )
