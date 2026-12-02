"""Integration tests for /api/v1/reports/jobs HTTP lifecycle."""

from __future__ import annotations

import json
import uuid
from unittest.mock import patch

import pytest

from tests.integration.report.helpers import (
    insert_report_job,
    parse_sse_payloads,
    status_payload_fields,
)

pytestmark = pytest.mark.integration

_CREATE_BODY = {
    "project_id": "project-api-1",
    "selected_sections": ["executive_summary", "topography"],
    "project_type": "solar",
    "report_name": "API Integration Report",
}


@pytest.mark.asyncio
async def test_create_report_job_enqueues_and_persists_queued(report_client, report_db_session):
    with patch("app.services.job_queue_service.enqueue_report_job", return_value=True) as enqueue:
        response = await report_client.post("/api/v1/reports/jobs", json=_CREATE_BODY)

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "queued"
    job_id = body["job_id"]
    enqueue.assert_called_once_with(job_id)

    from app.models.report_job import ReportJob

    job = report_db_session.get(ReportJob, uuid.UUID(job_id))
    assert job is not None
    assert job.status == "queued"
    assert job.project_id == _CREATE_BODY["project_id"]
    assert job.progress_total == len(_CREATE_BODY["selected_sections"])


@pytest.mark.asyncio
async def test_create_report_job_rejects_duplicate_active_job(report_client, report_db_session):
    insert_report_job(
        report_db_session,
        project_id=_CREATE_BODY["project_id"],
        status="processing",
    )
    with patch("app.services.job_queue_service.enqueue_report_job", return_value=True):
        response = await report_client.post("/api/v1/reports/jobs", json=_CREATE_BODY)

    assert response.status_code == 409
    assert "existing_job_id" in response.json()


@pytest.mark.asyncio
async def test_list_report_jobs_scoped_to_project_access(report_client, report_db_session):
    """Everyone with access to the project (owner or shared) sees all its reports."""
    insert_report_job(
        report_db_session,
        project_id="project-list-1",
        status="completed",
        report_json_path="projects/p/reports/a.json",
    )
    insert_report_job(
        report_db_session,
        project_id="project-list-1",
        selected_sections=["zoning"],  # a different report, not one a later job retried
        status="failed",
        error_message="boom",
    )
    insert_report_job(
        report_db_session,
        project_id="project-list-1",
        user_id="other-user-id",
        status="completed",
    )

    insert_report_job(
        report_db_session,
        project_id="project-list-2",
        status="completed",
    )

    access = "app.services.storage_access.user_can_access_project"
    with patch(access, return_value=True):
        response = await report_client.get(
            "/api/v1/reports/jobs",
            params={"project_id": "project-list-1"},
        )

    assert response.status_code == 200
    jobs = response.json()
    assert len(jobs) == 3  # every job on the project, whoever started it; none from other projects
    assert sorted(j["status"] for j in jobs) == ["completed", "completed", "failed"]

    with patch(access, return_value=False):
        denied = await report_client.get("/api/v1/reports/jobs", params={"project_id": "project-list-1"})
    assert denied.status_code == 403


@pytest.mark.asyncio
async def test_get_job_status_matches_db_fields(report_client, report_db_session):
    job = insert_report_job(
        report_db_session,
        status="processing",
        progress_completed=2,
        progress_total=5,
        progress_message="Working",
    )

    response = await report_client.get(f"/api/v1/reports/jobs/{job.id}/status")

    assert response.status_code == 200
    payload = response.json()
    assert payload["type"] == "progress"
    assert payload["status"] == "processing"
    assert payload["completed"] == 2
    assert payload["total"] == 5
    assert payload["message"] == "Working"


@pytest.mark.asyncio
async def test_get_job_status_completed_includes_report_json_path(report_client, report_db_session):
    job = insert_report_job(
        report_db_session,
        status="completed",
        progress_completed=3,
        progress_total=3,
        report_json_path="projects/p/reports/done.json",
    )

    response = await report_client.get(f"/api/v1/reports/jobs/{job.id}/status")

    assert response.status_code == 200
    payload = response.json()
    assert payload["type"] == "completed"
    assert payload["status"] == "completed"
    assert payload["reportJsonPath"] == "projects/p/reports/done.json"


@pytest.mark.asyncio
async def test_sse_status_matches_rest_snapshot(report_client, report_db_session):
    job = insert_report_job(
        report_db_session,
        status="completed",
        progress_completed=2,
        progress_total=2,
        progress_message="Done",
        report_json_path="projects/p/reports/sse.json",
    )

    rest = await report_client.get(f"/api/v1/reports/jobs/{job.id}/status")
    assert rest.status_code == 200

    async with report_client.stream(
        "GET",
        f"/api/v1/reports/jobs/{job.id}/status/stream",
    ) as stream:
        body = ""
        async for chunk in stream.aiter_text():
            body += chunk

    events = parse_sse_payloads(body)
    assert len(events) >= 1
    terminal = events[-1]
    assert status_payload_fields(rest.json()) == status_payload_fields(terminal)


@pytest.mark.asyncio
async def test_sse_stream_emits_progress_for_processing_job(report_client, report_db_session):
    job = insert_report_job(
        report_db_session,
        status="processing",
        progress_completed=1,
        progress_total=2,
        progress_message="Halfway",
    )

    original_range = range

    def short_range(*args, **kwargs):
        if args and args[0] == 600:
            return original_range(2)
        return original_range(*args, **kwargs)

    with patch("app.api.v1.endpoints.reports.asyncio.sleep", return_value=None):
        with patch("app.api.v1.endpoints.reports.range", side_effect=short_range):
            async with report_client.stream(
                "GET",
                f"/api/v1/reports/jobs/{job.id}/status/stream",
                timeout=5.0,
            ) as stream:
                body = ""
                async for chunk in stream.aiter_text():
                    body += chunk

    events = parse_sse_payloads(body)
    assert events
    assert events[0]["status"] == "processing"
    assert events[0]["type"] == "progress"
    assert events[0]["completed"] == 1
    assert events[0]["total"] == 2


@pytest.mark.asyncio
async def test_get_job_status_wrong_user_returns_403(
    report_app,
    report_db_session,
    report_other_user,
):
    from httpx import ASGITransport, AsyncClient

    from app.core.auth import get_current_user

    job = insert_report_job(report_db_session, user_id="test-user-id")

    async def _other_user():
        return report_other_user

    report_app.dependency_overrides[get_current_user] = _other_user
    try:
        transport = ASGITransport(app=report_app)
        async with AsyncClient(transport=transport, base_url="http://testserver") as client:
            response = await client.get(f"/api/v1/reports/jobs/{job.id}/status")
    finally:
        report_app.dependency_overrides.pop(get_current_user, None)

    assert response.status_code == 403


@pytest.mark.asyncio
async def test_get_job_status_invalid_uuid_returns_400(report_client):
    response = await report_client.get("/api/v1/reports/jobs/not-a-uuid/status")
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_enqueue_report_job_goes_through_the_lease_queue():
    from app.services import report_job_lease
    from app.services.job_queue_service import enqueue_report_job

    job_id = str(uuid.uuid4())
    with patch("app.services.report_job_lease.push", return_value=True) as push:
        assert enqueue_report_job(job_id) is True
    push.assert_called_once_with(report_job_lease.REPORT, job_id)


@pytest.mark.asyncio
async def test_cancel_only_before_the_first_section(report_client, report_db_session, job_store):
    """Cancelling is for a report that has not really started; after a section it runs to the end."""
    from app.models.report_job import ReportJob

    started = insert_report_job(report_db_session, status="processing", progress_completed=1, progress_total=5)
    status = await report_client.get(f"/api/v1/reports/jobs/{started.id}/status")
    assert status.json()["canCancel"] is False
    response = await report_client.post(f"/api/v1/reports/jobs/{started.id}/cancel")
    assert response.status_code == 409
    report_db_session.expire_all()
    assert report_db_session.get(ReportJob, started.id).status == "processing"

    loading = insert_report_job(report_db_session, project_id="p-2", status="processing", progress_completed=0)
    assert (await report_client.get(f"/api/v1/reports/jobs/{loading.id}/status")).json()["canCancel"] is True
    with patch("app.services.report_job_lease.request_cancel", return_value="requested"):
        response = await report_client.post(f"/api/v1/reports/jobs/{loading.id}/cancel")
    assert response.status_code == 200 and response.json()["cancel_requested"] is True

    queued = insert_report_job(report_db_session, project_id="p-3", status="queued")
    with patch("app.services.report_job_lease.request_cancel", return_value="dequeued"):
        response = await report_client.post(f"/api/v1/reports/jobs/{queued.id}/cancel")
    assert response.json()["status"] == "cancelled"
    report_db_session.expire_all()
    assert report_db_session.get(ReportJob, queued.id).status == "cancelled"
