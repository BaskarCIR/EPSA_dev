"""State incentives endpoints: login required, parameters validated before any query.

Anonymous / bad-token refusal for both routes is also covered by
tests/unit/api/authz/test_authz_anonymous.py through route_registry.py.
"""
from unittest.mock import MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1.endpoints import state_incentives_map as endpoint
from app.core.auth import get_current_user
from app.core.database import get_db


@pytest.fixture
def app():
    app = FastAPI()
    app.include_router(endpoint.router, prefix="/api/v1/state-incentives")
    app.dependency_overrides[get_db] = lambda: MagicMock()
    return app


@pytest.fixture
def client(app):
    app.dependency_overrides[get_current_user] = lambda: MagicMock(uid="uid-a")
    return TestClient(app)


@pytest.mark.parametrize("path", ["/api/v1/state-incentives/map/geojson?technology=solar",
                                  "/api/v1/state-incentives/map/programs?state=TX&technology=solar"])
def test_requires_login(app, path):
    response = TestClient(app).get(path)
    assert response.status_code in (401, 403)


def test_geojson_uses_technology(client):
    with patch.object(endpoint, "fetch_incentives_geojson", return_value={"type": "FeatureCollection", "features": []}) as fetch:
        response = client.get("/api/v1/state-incentives/map/geojson", params=[("technology", "bess"), ("technology", "SOLAR")])
    assert response.status_code == 200
    assert fetch.call_args.args[1] == ["solar", "bess"]


def test_geojson_uses_project_type(client):
    with patch.object(endpoint, "fetch_incentives_geojson", return_value={}) as fetch:
        response = client.get(
            "/api/v1/state-incentives/map/geojson",
            params=[("project_type", "datacenter"), ("project_components", "bess")],
        )
    assert response.status_code == 200
    assert fetch.call_args.args[1] == ["bess"]


@pytest.mark.parametrize("query", ["technology=wind", "", "technology=solar%27--"])
def test_geojson_rejects_bad_technology(client, query):
    with patch.object(endpoint, "fetch_incentives_geojson") as fetch:
        response = client.get(f"/api/v1/state-incentives/map/geojson?{query}")
    assert response.status_code == 400
    fetch.assert_not_called()


@pytest.mark.parametrize("state", ["Texas", "T", "TX'"])
def test_programs_rejects_bad_state(client, state):
    with patch.object(endpoint, "fetch_state_programs") as fetch:
        response = client.get("/api/v1/state-incentives/map/programs", params={"state": state, "technology": "solar"})
    assert response.status_code == 400
    fetch.assert_not_called()


def test_programs_returns_programs(client):
    payload = {
        "state_code": "TX",
        "state_name": "Texas",
        "technologies": ["bess"],
        "programs": [{"name": "GVEC rebates", "technology": "BESS", "incentive_type": "Rebate Program"}],
        "message": None,
    }
    with patch.object(endpoint, "fetch_state_programs", return_value=payload) as fetch:
        response = client.get("/api/v1/state-incentives/map/programs", params={"state": "tx", "technology": "bess"})
    assert response.status_code == 200
    assert fetch.call_args.args[1:] == ("TX", ["bess"])
    assert response.json()["programs"][0]["name"] == "GVEC rebates"
