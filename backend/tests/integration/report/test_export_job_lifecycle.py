"""Integration tests for report export jobs (API + worker + DB)."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from tests.integration.report.helpers import insert_export_job, insert_report_job, parse_sse_payloads

pytestmark = pytest.mark.integration


@pytest.mark.asyncio
async def test_create_export_job_queues_and_persists(report_client, report_db_session):
    report_job = insert_report_job(
        report_db_session,
        status="completed",
        report_json_path="projects/p/reports/base.json",
    )

    with patch("app.services.job_queue_service.enqueue_export_job", return_value=True) as enqueue:
        response = await report_client.post(
            "/api/v1/reports/export",
            json={"job_id": str(report_job.id), "format": "pdf"},
        )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "queued"
    export_id = body["export_job_id"]
    enqueue.assert_called_once_with(export_id)

    from app.models.report_export_job import ReportExportJob

    export_job = report_db_session.get(ReportExportJob, uuid.UUID(export_id))
    assert export_job is not None
    assert export_job.format == "pdf"
    assert export_job.status == "queued"


@pytest.mark.asyncio
async def test_create_export_job_rejects_incomplete_report(report_client, report_db_session):
    report_job = insert_report_job(report_db_session, status="processing")

    response = await report_client.post(
        "/api/v1/reports/export",
        json={"job_id": str(report_job.id), "format": "pdf"},
    )

    assert response.status_code == 400
    assert "not ready" in response.json()["detail"].lower()


def test_export_worker_completes_linked_export_job(report_db_session, job_store):
    from app.models.report_export_job import ReportExportJob
    from app.workers.export_worker import _process_export_job

    report_job = insert_report_job(
        report_db_session,
        status="completed",
        report_json_path="projects/p/reports/export-src.json",
    )
    export_job = insert_export_job(report_db_session, report_job.id, fmt="pdf")
    export_id = export_job.id

    project_doc = {"projectName": "P", "projectLocation": "Austin, TX"}

    with patch("app.workers.export_worker.SessionLocal", return_value=report_db_session):
        with patch(
            "app.workers.export_worker.storage_service.get_file_by_path",
            return_value=json.dumps({"sections": {}, "screenshots": {}}).encode(),
        ), patch("app.workers.export_worker.storage_service.get_export_logo", return_value=None):
            with patch(
                "app.workers.export_worker.asyncio.run",
                return_value=project_doc,
            ):
                with patch(
                    "app.workers.export_worker.build_report_request",
                    return_value=MagicMock(),
                ):
                    with patch(
                        "app.api.v1.endpoints.reports.create_pdf_report",
                        return_value=b"%PDF-1.4",
                    ):
                        with patch(
                            "app.workers.export_worker.storage_service.upload_export_file",
                            return_value="projects/p/exports/out.pdf",
                        ):
                            ok = _process_export_job(str(export_id))

    assert ok is True
    report_db_session.expire_all()
    refreshed = report_db_session.get(ReportExportJob, export_id)
    assert refreshed.status == "completed"
    assert refreshed.file_path == "projects/p/exports/out.pdf"


@pytest.mark.asyncio
async def test_export_sse_stream_terminal_completed(report_client, report_db_session):
    report_job = insert_report_job(
        report_db_session,
        status="completed",
        report_json_path="projects/p/reports/x.json",
    )
    export_job = insert_export_job(
        report_db_session,
        report_job.id,
        status="completed",
        file_path="projects/p/exports/done.pdf",
    )

    with (
        patch(
            "app.api.v1.endpoints.reports.download_token_service.create_download_token",
            return_value=("sse-token", datetime(2026, 1, 1, tzinfo=timezone.utc)),
        ),
        patch(
            "app.api.v1.endpoints.reports.download_token_service.build_download_url",
            return_value="http://testserver/api/v1/reports/file/sse-token",
        ),
    ):
        async with report_client.stream(
            "GET",
            f"/api/v1/reports/export/{export_job.id}/status/stream",
            timeout=5.0,
        ) as stream:
            body = ""
            async for chunk in stream.aiter_text():
                body += chunk

    events = parse_sse_payloads(body)
    assert events
    assert events[-1]["type"] == "completed"
    assert events[-1]["status"] == "completed"
    assert events[-1]["file_path"] == "projects/p/exports/done.pdf"
    assert events[-1]["download_url"] == "http://testserver/api/v1/reports/file/sse-token"


@pytest.mark.asyncio
async def test_enqueue_export_job_goes_through_the_lease_queue():
    from app.services import report_job_lease
    from app.services.job_queue_service import enqueue_export_job

    export_id = str(uuid.uuid4())
    with patch("app.services.report_job_lease.push", return_value=True) as push:
        assert enqueue_export_job(export_id) is True
    push.assert_called_once_with(report_job_lease.EXPORT, export_id)
