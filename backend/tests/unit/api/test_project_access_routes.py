"""Routes that read or write projects/{id} through the Admin SDK must check project access.

The Admin SDK bypasses Firestore rules, so without these checks anyone who learned a project
id could overwrite its constraint map or BESS layout, or start (and download) its report.
"""

from types import SimpleNamespace
from unittest.mock import patch

import pytest

from app.models.user import UserRole

PROJECTS = {
    "owned": {"userId": "test-user-id"},
    "shared": {"userId": "owner-id", "sharedWith": ["test-user-id"]},
    "foreign": {"userId": "owner-id", "sharedWith": ["someone-else"]},
}


async def _get_document(collection, doc_id):
    if collection == "projects" and doc_id in PROJECTS:
        return {**PROJECTS[doc_id], "id": doc_id}
    return None


class _FakeFirestore:
    """Just enough of the Firestore client for require_project_access_sync."""

    def collection(self, name):
        return self

    def document(self, doc_id):
        project = PROJECTS.get(doc_id)
        return SimpleNamespace(get=lambda: SimpleNamespace(exists=project is not None, to_dict=lambda: dict(project)))


@pytest.fixture(autouse=True)
def fake_projects():
    with patch("app.services.fb_db_service.DatabaseService.get_document", side_effect=_get_document), \
            patch("app.services.storage_access._firestore_db", _FakeFirestore()):
        yield


@pytest.fixture
def superadmin(mock_current_user):
    mock_current_user.role = UserRole.SUPERADMIN
    return mock_current_user


# --- POST /geoprocessing/constraint-map/stream (writes projects/{id}.constraintMap) ---

_BOUNDARY = {"type": "FeatureCollection", "features": [{
    "type": "Feature", "properties": {},
    "geometry": {"type": "Polygon", "coordinates": [[[-90, 40], [-89.99, 40], [-89.99, 40.01], [-90, 40]]]},
}]}


class _Stop(Exception):
    pass


async def _post_constraint_map(async_client, project_id):
    """Returns (response, whether the request got past the access check into the computation)."""
    with patch("app.api.v1.endpoints.geoprocessing.get_db_connection", side_effect=_Stop) as compute:
        response = await async_client.post(
            "/api/v1/geoprocessing/constraint-map/stream",
            json={"boundary_geojson": _BOUNDARY, "project_id": project_id},
        )
    return response, compute.called


@pytest.mark.asyncio
@pytest.mark.parametrize("project_id", ["owned", "shared"])
async def test_constraint_map_runs_for_owner_and_collaborator(async_client, project_id):
    _, computed = await _post_constraint_map(async_client, project_id)
    assert computed


@pytest.mark.asyncio
async def test_constraint_map_refuses_someone_elses_project(async_client):
    response, computed = await _post_constraint_map(async_client, "foreign")
    assert response.status_code == 403
    assert not computed


@pytest.mark.asyncio
async def test_constraint_map_404s_for_a_missing_project(async_client):
    response, computed = await _post_constraint_map(async_client, "missing")
    assert response.status_code == 404
    assert not computed


@pytest.mark.asyncio
async def test_constraint_map_lets_superadmin_through(async_client, superadmin):
    _, computed = await _post_constraint_map(async_client, "foreign")
    assert computed


@pytest.mark.asyncio
async def test_constraint_map_without_project_skips_the_check(async_client):
    _, computed = await _post_constraint_map(async_client, None)
    assert computed


# --- POST /reports/jobs (job is created under the caller, so later owner checks pass) ---

@pytest.fixture
def no_subscription_gate(app):
    from app.core.subscription_auth import check_subscription_or_basic

    app.dependency_overrides[check_subscription_or_basic] = lambda: {"plan_type": "premium"}
    yield


async def _create_report_job(async_client, project_id):
    return await async_client.post(
        "/api/v1/reports/jobs",
        json={"project_id": project_id, "selected_sections": ["topography"], "project_type": "solar"},
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("project_id", ["owned", "shared"])
async def test_report_job_creation_allowed_for_owner_and_collaborator(async_client, no_subscription_gate, project_id):
    response = await _create_report_job(async_client, project_id)
    # Past the project check, the fake has no users/{id} doc: the next step's 404.
    assert response.status_code == 404
    assert response.json()["detail"] == "User not found in database"


@pytest.mark.asyncio
async def test_report_job_creation_refuses_someone_elses_project(async_client, no_subscription_gate):
    response = await _create_report_job(async_client, "foreign")
    assert response.status_code == 403
    assert response.json()["detail"] == "Access denied"


# --- POST /reports/jobs/{id}/retry goes through the same check ---

async def _retry_job(async_client, app, project_id):
    import uuid

    from app.core.database import get_db

    job = SimpleNamespace(
        project_id=project_id, user_id="test-user-id", status="failed",
        selected_sections=["topography"], project_type="solar", report_name="Site A",
    )
    app.dependency_overrides[get_db] = lambda: SimpleNamespace(get=lambda model, job_id: job)
    return await async_client.post(f"/api/v1/reports/jobs/{uuid.uuid4()}/retry")


@pytest.mark.asyncio
async def test_retry_by_the_creator_reaches_job_creation(async_client, app, no_subscription_gate):
    response = await _retry_job(async_client, app, "owned")
    # Past the project check, the fake has no users/{id} doc: create_report_job's next step.
    assert response.status_code == 404
    assert response.json()["detail"] == "User not found in database"


@pytest.mark.asyncio
async def test_retry_refuses_a_project_the_creator_lost_access_to(async_client, app, no_subscription_gate):
    response = await _retry_job(async_client, app, "foreign")
    assert response.status_code == 403
    assert response.json()["detail"] == "Access denied"


# --- POST /reports/generate-report (writes the project's reports doc) ---

async def _generate_report(async_client, project_id):
    with patch("app.services.fb_db_service.DatabaseService.query_documents", return_value=[]) as query:
        response = await async_client.post(
            "/api/v1/reports/generate-report",
            json={"projectNo": project_id, "projectName": "Site A", "location": "X", "format": "pdf",
                  "sections": []},
        )
    return response, query


@pytest.mark.asyncio
@pytest.mark.parametrize("project_id", ["owned", "shared"])
async def test_generate_report_allowed_for_owner_and_collaborator(async_client, no_subscription_gate, project_id):
    response, _ = await _generate_report(async_client, project_id)
    # Past the project check, the fake has no users/{id} doc (the route wraps it in a 500).
    assert "User not found in database" in response.json()["detail"]


@pytest.mark.asyncio
async def test_generate_report_refuses_someone_elses_project(async_client, no_subscription_gate):
    response, query = await _generate_report(async_client, "foreign")
    assert response.status_code == 403
    assert response.json()["detail"] == "Access denied"
    query.assert_not_called()


@pytest.mark.asyncio
async def test_report_job_creation_404s_for_a_missing_project(async_client, no_subscription_gate):
    response = await _create_report_job(async_client, "missing")
    assert response.status_code == 404
    assert response.json()["detail"] == "Project not found"


# --- POST /bess/layout/save and GET /bess/layout/{id} ---

_LAYOUT = {"type": "FeatureCollection", "features": []}


async def _save_bess_layout(async_client, project_id):
    with patch("app.services.bess_layout_store.load_layout", return_value={}), \
            patch("app.services.bess_layout_store.save_layout") as save:
        response = await async_client.post(
            "/api/v1/bess/layout/save",
            json={"project_id": project_id, "layout_geojson": _LAYOUT},
        )
    return response, save


@pytest.mark.asyncio
@pytest.mark.parametrize("project_id", ["owned", "shared"])
async def test_bess_save_allowed_for_owner_and_collaborator(async_client, project_id):
    response, save = await _save_bess_layout(async_client, project_id)
    assert response.status_code == 200
    save.assert_called_once()


@pytest.mark.asyncio
async def test_bess_save_refuses_someone_elses_project(async_client):
    response, save = await _save_bess_layout(async_client, "foreign")
    assert response.status_code == 403
    save.assert_not_called()


@pytest.mark.asyncio
async def test_bess_save_404s_for_a_missing_project(async_client):
    response, save = await _save_bess_layout(async_client, "missing")
    assert response.status_code == 404
    save.assert_not_called()


@pytest.mark.asyncio
async def test_bess_save_lets_superadmin_through(async_client, superadmin):
    response, save = await _save_bess_layout(async_client, "foreign")
    assert response.status_code == 200
    save.assert_called_once()


@pytest.mark.asyncio
async def test_bess_get_refuses_someone_elses_project(async_client):
    with patch("app.services.bess_layout_store.load_layout", return_value={"available": True}) as load:
        response = await async_client.get("/api/v1/bess/layout/foreign")
    assert response.status_code == 403
    load.assert_not_called()


# --- The other project-scoped routes refuse a foreign project too ---

@pytest.mark.asyncio
@pytest.mark.parametrize(
    "method, url, body",
    [
        ("POST", "/api/v1/geoprocessing/constraint-map/stream", {"boundary_geojson": _BOUNDARY, "project_id": "foreign"}),
        ("POST", "/api/v1/geoprocessing/pv-system-design", {"project_id": "foreign"}),
        ("POST", "/api/v1/geoprocessing/constraint-map/foreign/export-kml", None),
        ("POST", "/api/v1/full-report-data/stream", {"project_id": "foreign"}),
        ("DELETE", "/api/v1/full-report-data/cache/foreign", None),
        ("POST", "/api/v1/bess/layout", {"project_id": "foreign"}),
        ("POST", "/api/v1/bess/layout/manual", {"project_id": "foreign"}),
        ("POST", "/api/v1/county-sentiment", {"project_id": "foreign"}),
        ("POST", "/api/v1/parcels/parcel-analysis", {"project_id": "foreign", "geojson": _BOUNDARY}),
    ],
)
async def test_project_scoped_routes_refuse_a_foreign_project(async_client, app, method, url, body):
    from app.core.subscription_auth import check_subscription_or_basic

    app.dependency_overrides[check_subscription_or_basic] = lambda: {"plan_type": "premium", "organization_id": "org"}
    response = await async_client.request(method, url, json=body)
    assert response.status_code == 403, response.text
    assert response.json()["detail"] == "Access denied"


def _reached():
    """Stands in for the first step after the access check; 418 proves the request got there."""
    from fastapi import HTTPException

    return HTTPException(status_code=418, detail="reached")


@pytest.mark.asyncio
@pytest.mark.parametrize("project_id", ["owned", "shared"])
@pytest.mark.parametrize(
    "method, url, body, downstream, plan",
    [
        ("POST", "/api/v1/geoprocessing/pv-system-design", {"project_id": "{pid}"},
         "app.api.v1.endpoints.geoprocessing.design_pv_system", "premium"),
        ("POST", "/api/v1/full-report-data/stream", {"project_id": "{pid}"},
         "app.services.fb_db_service.DatabaseService.query_documents", "basic"),
        ("POST", "/api/v1/county-sentiment", {"project_id": "{pid}"},
         "app.api.v1.endpoints.county_sentiment.get_county_sentiment", "premium"),
        ("POST", "/api/v1/parcels/parcel-analysis", {"project_id": "{pid}", "geojson": _BOUNDARY},
         "app.api.v1.endpoints.parcel_analysis.analyze_parcels_for_aoi", "premium"),
        ("POST", "/api/v1/bess/layout", {"project_id": "{pid}", "buildable": _BOUNDARY},
         "app.api.v1.endpoints.bess_layout._extract_buildable_geometry", "premium"),
        ("POST", "/api/v1/bess/layout/manual", {"project_id": "{pid}", "params": {}, "buildable": _BOUNDARY},
         "app.api.v1.endpoints.bess_layout._extract_buildable_geometry", "premium"),
    ],
)
async def test_project_scoped_routes_let_owner_and_collaborator_through(
    async_client, app, method, url, body, downstream, plan, project_id,
):
    from app.core.subscription_auth import check_subscription_or_basic

    app.dependency_overrides[check_subscription_or_basic] = lambda: {
        "plan_type": plan, "is_basic": plan == "basic", "organization_id": "org",
    }
    body = {k: (project_id if v == "{pid}" else v) for k, v in body.items()} if body else None
    with patch(downstream, side_effect=_reached()):
        response = await async_client.request(method, url.replace("{pid}", project_id), json=body)
    assert response.status_code == 418, response.text


@pytest.mark.asyncio
async def test_non_streaming_constraint_map_route_is_gone(async_client):
    response = await async_client.post(
        "/api/v1/geoprocessing/constraint-map",
        json={"boundary_geojson": _BOUNDARY, "project_id": "owned"},
    )
    assert response.status_code in (404, 405)


# --- Read routes: POST /constraint-map/{id}/export-kml and GET /bess/layout/{id} ---

async def _export_kml(async_client, app, project_id):
    from app.core.subscription_auth import check_subscription_or_basic

    app.dependency_overrides[check_subscription_or_basic] = lambda: {"plan_type": "premium"}
    return await async_client.post(f"/api/v1/geoprocessing/constraint-map/{project_id}/export-kml")


@pytest.mark.asyncio
@pytest.mark.parametrize("project_id", ["owned", "shared"])
async def test_kml_export_reads_the_project_for_owner_and_collaborator(async_client, app, project_id):
    response = await _export_kml(async_client, app, project_id)
    # Past the check, the fake project has no constraint map: the route's own 404.
    assert response.status_code == 404
    assert "No constraint map found" in response.json()["detail"]


@pytest.mark.asyncio
async def test_kml_export_refuses_someone_elses_project(async_client, app):
    response = await _export_kml(async_client, app, "foreign")
    assert response.status_code == 403
    assert response.json()["detail"] == "Access denied"


@pytest.mark.asyncio
@pytest.mark.parametrize("project_id", ["owned", "shared"])
async def test_bess_get_allowed_for_owner_and_collaborator(async_client, project_id):
    with patch("app.services.bess_layout_store.load_layout", return_value={"available": True}):
        response = await async_client.get(f"/api/v1/bess/layout/{project_id}")
    assert response.status_code == 200
    assert response.json()["available"] is True


# --- Project readers that skip the check must stay internal (the full-report stream,
# which checks access first, is their only caller). Exposing one as a route needs a check.

def test_unchecked_project_readers_are_not_routes(app):
    from app.api.v1.endpoints import environmental, geoprocessing

    internal = {
        geoprocessing.get_existing_constraint_map, geoprocessing.design_pv_system,
        geoprocessing.generate_metadata, geoprocessing.electrical_infra, geoprocessing.powerplants_infra,
        geoprocessing.existing_datacenters_infra, geoprocessing.gas_pipelines_infra,
        geoprocessing.waterbodies_infra, geoprocessing.fiber_optics_infra, geoprocessing.state_datacenter_stats,
        geoprocessing.faa_obstacles_infra_endpoint, geoprocessing.fcc_tv_stations_infra_endpoint,
        geoprocessing.calculate_energy_yield, environmental.analyze_wetlands, environmental.analyze_land_cover,
    }
    exposed = [r.path for r in app.routes if getattr(r, "endpoint", None) in internal]
    assert exposed == []


@pytest.mark.asyncio
@pytest.mark.parametrize("project_id", ["owned", "shared"])
async def test_cache_delete_allowed_for_owner_and_collaborator(async_client, project_id):
    with patch("app.api.v1.endpoints.full_report_data.cache_service.clear_pattern", return_value=3) as clear:
        response = await async_client.delete(f"/api/v1/full-report-data/cache/{project_id}")
    assert response.status_code == 200
    assert response.json()["deleted_count"] == 3
    clear.assert_called_once_with(f"full_report:{project_id}:*")
