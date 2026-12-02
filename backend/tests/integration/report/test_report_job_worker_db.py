"""Integration tests: worker updates ReportJob rows in SQLAlchemy session."""

from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, patch

import pytest

from tests.integration.report.helpers import insert_report_job

pytestmark = pytest.mark.integration


@pytest.mark.asyncio
async def test_process_report_job_marks_completed_in_db(report_generator_module, report_db_session, job_store):
    from app.models.report_job import ReportJob

    job = insert_report_job(report_db_session, status="queued")
    job_id = job.id

    async def event_stream(*args, **kwargs):
        yield 'data: {"type": "status", "total": 1}\n\n'
        yield (
            'data: {"type": "section_complete", "section": "executive_summary", '
            '"data": {"ok": true}, "timing": {}, "completed": 1, "total": 1}\n\n'
        )
        yield 'data: {"type": "completion_summary"}\n\n'

    async def mock_streaming(**kwargs):
        ready_queue = kwargs["ready_queue"]
        done_event = kwargs["done_event"]
        while not (done_event.is_set() and ready_queue.empty()):
            try:
                item = await ready_queue.get()
                ready_queue.task_done()
            except Exception:
                break
        return {}

    with patch("app.workers.report_generator.SessionLocal", return_value=report_db_session):
        with patch(
            "app.workers.report_generator._load_project_context",
            new=AsyncMock(return_value=({}, "TX", "County", "solar", [])),
        ):
            with patch(
                "app.workers.report_generator.generate_report_events",
                side_effect=event_stream,
            ):
                with patch(
                    "app.workers.report_generator.capture_screenshots_streaming_async",
                    side_effect=mock_streaming,
                ):
                    with patch(
                        "app.workers.report_generator.storage_service.upload_report_manifest",
                        return_value="projects/p/reports/job/manifest.json",
                    ), patch("app.workers.report_generator.storage_service.upload_report_section"), \
                            patch("app.workers.report_generator.report_assembly.freeze_assets",
                                  new=AsyncMock(return_value={})), \
                            patch("app.workers.report_generator.report_assembly.project_details",
                                  new=AsyncMock(return_value={"name": "P", "location": "C, TX"})):
                        with patch(
                            "app.workers.report_generator.pop_report_job_notify_fingerprint",
                            return_value=None,
                        ):
                            with patch(
                                "app.workers.report_generator.send_report_ready_notification",
                            ):
                                await report_generator_module._run_job(str(job_id), {"attempts": 1})

    report_db_session.expire_all()
    refreshed = report_db_session.get(ReportJob, job_id)
    assert refreshed.status == "completed"
    assert refreshed.report_json_path == "projects/p/reports/job/manifest.json"
    assert refreshed.progress_completed == 1


@pytest.mark.asyncio
async def test_process_report_job_failure_persists_error(report_generator_module, report_db_session, job_store):
    from app.models.report_job import ReportJob

    job = insert_report_job(report_db_session, status="queued")
    job_id = job.id

    async def event_stream(*args, **kwargs):
        yield 'data: {"type": "error", "message": "integration failure"}\n\n'

    async def mock_streaming(**kwargs):
        return {}

    with patch("app.workers.report_generator.SessionLocal", return_value=report_db_session):
        with patch(
            "app.workers.report_generator._load_project_context",
            new=AsyncMock(return_value=({}, "TX", "County", "solar", [])),
        ):
            with patch(
                "app.workers.report_generator.generate_report_events",
                side_effect=event_stream,
            ):
                with patch(
                    "app.workers.report_generator.capture_screenshots_streaming_async",
                    side_effect=mock_streaming,
                ):
                    await report_generator_module._run_job(str(job_id), {"attempts": 1})

    report_db_session.expire_all()
    refreshed = report_db_session.get(ReportJob, job_id)
    assert refreshed.status == "failed"
    assert "integration failure" in refreshed.error_message
    assert refreshed.completed_at is not None
