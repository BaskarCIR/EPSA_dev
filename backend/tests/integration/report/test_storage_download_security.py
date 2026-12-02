"""Integration tests for secured legacy report downloads and export signed URLs."""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest

from app.services.storage_service import REPORT_DOWNLOAD_URL_SECONDS
from tests.integration.report.conftest import _OTHER_USER_ID, _TEST_ORG_ID, _TEST_USER_ID
from tests.integration.report.helpers import get_slim_reports_app, insert_export_job, insert_report_job

pytestmark = pytest.mark.integration


@pytest.fixture
def report_app_no_auth(report_db_session, mock_report_firestore_docs):
    from app.core.database import get_db

    fastapi_app = get_slim_reports_app()
    get_document, query_documents = mock_report_firestore_docs

    def _override_get_db():
        try:
            yield report_db_session
        finally:
            pass

    fastapi_app.dependency_overrides[get_db] = _override_get_db

    with (
        patch(
            "app.services.fb_db_service.DatabaseService.get_document",
            side_effect=get_document,
        ),
        patch(
            "app.services.fb_db_service.DatabaseService.query_documents",
            side_effect=query_documents,
        ),
    ):
        yield fastapi_app

    fastapi_app.dependency_overrides.clear()


@pytest.fixture
async def report_client_no_auth(report_app_no_auth):
    from httpx import ASGITransport, AsyncClient

    transport = ASGITransport(app=report_app_no_auth)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.mark.asyncio
async def test_legacy_download_requires_authentication(report_client_no_auth):
    response = await report_client_no_auth.get("/api/v1/reports/download-report/legacy.pdf")
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_legacy_download_denied_without_firestore_record(report_client):
    with (
        patch(
            "app.api.v1.endpoints.reports.storage_service.file_exists",
            return_value=True,
        ),
        patch(
            "app.api.v1.endpoints.reports.download_token_service.create_download_token",
        ) as create_token,
    ):
        response = await report_client.get("/api/v1/reports/download-report/orphan.pdf")

    assert response.status_code == 403
    create_token.assert_not_called()


@pytest.mark.asyncio
async def test_legacy_download_returns_five_minute_token_url(report_client):
    async def query_reports(collection, filters):
        if collection == "reports" and filters == [("filename", "==", "owned.pdf")]:
            return [{"createdBy": _TEST_USER_ID, "organizationId": _TEST_ORG_ID}]
        return []

    expires = datetime(2026, 1, 1, tzinfo=timezone.utc)

    with (
        patch(
            "app.services.storage_access.DatabaseService.query_documents",
            side_effect=query_reports,
        ),
        patch(
            "app.api.v1.endpoints.reports.storage_service.file_exists",
            return_value=True,
        ),
        patch(
            "app.api.v1.endpoints.reports.download_token_service.create_download_token",
            return_value=("secret-token", expires),
        ),
        patch(
            "app.api.v1.endpoints.reports.download_token_service.build_download_url",
            return_value="http://testserver/api/v1/reports/file/secret-token",
        ),
    ):
        response = await report_client.get("/api/v1/reports/download-report/owned.pdf")

    assert response.status_code == 200
    payload = response.json()
    assert payload["download_url"] == "http://testserver/api/v1/reports/file/secret-token"
    assert payload["expires_at"] == expires.isoformat()


@pytest.mark.asyncio
async def test_job_export_download_returns_token_url(report_client, report_db_session):
    report_job = insert_report_job(
        report_db_session,
        user_id=_TEST_USER_ID,
        status="completed",
        report_json_path="projects/p1/reports/j1/report.json",
    )
    insert_export_job(
        report_db_session,
        report_job.id,
        fmt="pdf",
        status="completed",
        file_path="projects/p1/reports/j1/exports/report.pdf",
    )

    expires = datetime(2026, 1, 1, tzinfo=timezone.utc)

    with (
        patch(
            "app.api.v1.endpoints.reports.download_token_service.create_download_token",
            return_value=("export-token", expires),
        ),
        patch(
            "app.api.v1.endpoints.reports.download_token_service.build_download_url",
            return_value="http://testserver/api/v1/reports/file/export-token",
        ),
    ):
        response = await report_client.get(
            f"/api/v1/reports/jobs/{report_job.id}/download",
            params={"format": "pdf"},
        )

    assert response.status_code == 200
    assert response.json()["download_url"] == "http://testserver/api/v1/reports/file/export-token"


@pytest.mark.asyncio
async def test_redeem_download_token_redirects_to_short_signed_url(report_client):
    with (
        patch(
            "app.api.v1.endpoints.reports.download_token_service.consume_download_token",
            return_value={
                "storage_path": "reports/owned.pdf",
                "user_id": _TEST_USER_ID,
                "disposition": 'attachment; filename="owned.pdf"',
            },
        ),
        patch(
            "app.api.v1.endpoints.reports.storage_service.get_signed_url",
            return_value="https://storage.example/signed",
        ) as get_signed_url,
    ):
        response = await report_client.get(
            "/api/v1/reports/file/secret-token",
            follow_redirects=False,
        )

    assert response.status_code == 302
    assert response.headers["location"] == "https://storage.example/signed"
    get_signed_url.assert_called_once()
    assert get_signed_url.call_args.kwargs["expiration_seconds"] == REPORT_DOWNLOAD_URL_SECONDS
    assert REPORT_DOWNLOAD_URL_SECONDS == 300


@pytest.mark.asyncio
async def test_job_export_download_denied_for_other_user(report_client, report_db_session):
    report_job = insert_report_job(
        report_db_session,
        user_id=_OTHER_USER_ID,
        status="completed",
    )
    insert_export_job(
        report_db_session,
        report_job.id,
        fmt="pdf",
        status="completed",
        file_path="projects/p1/reports/j1/exports/report.pdf",
    )

    response = await report_client.get(
        f"/api/v1/reports/jobs/{report_job.id}/download",
        params={"format": "pdf"},
    )
    assert response.status_code == 403
