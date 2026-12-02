"""Shared helpers for worker unit tests."""

from __future__ import annotations

import uuid
from unittest.mock import MagicMock

from app.models.report_export_job import ReportExportJob
from app.models.report_job import ReportJob


def make_report_job(**overrides) -> MagicMock:
    job = MagicMock(spec=ReportJob)
    job.id = overrides.get("id", uuid.uuid4())
    job.project_id = overrides.get("project_id", "project-test-1")
    job.user_id = overrides.get("user_id", "user-test-1")
    job.organization_id = overrides.get("organization_id", "org-test-1")
    job.selected_sections = overrides.get("selected_sections", ["executive_summary"])
    job.project_type = overrides.get("project_type", "solar")
    job.report_name = overrides.get("report_name", "Test Report")
    job.status = overrides.get("status", "queued")
    job.progress_completed = overrides.get("progress_completed", 0)
    job.progress_total = overrides.get("progress_total", 0)
    job.progress_message = overrides.get("progress_message", "")
    job.report_json_path = overrides.get("report_json_path", None)
    job.screenshots_path = overrides.get("screenshots_path", None)
    job.error_message = overrides.get("error_message", None)
    job.completed_at = overrides.get("completed_at", None)
    return job


def make_export_job(report_job_id, **overrides) -> MagicMock:
    job = MagicMock(spec=ReportExportJob)
    job.id = overrides.get("id", uuid.uuid4())
    job.report_job_id = report_job_id
    job.format = overrides.get("format", "pdf")
    job.status = overrides.get("status", "queued")
    job.file_path = overrides.get("file_path", None)
    job.error_message = overrides.get("error_message", None)
    job.completed_at = overrides.get("completed_at", None)
    return job


def mock_db_session(*first_results):
    """Return a mock session whose query().filter().first() cycles through results."""
    session = MagicMock()
    first = session.query.return_value.filter.return_value.first
    if len(first_results) == 1:
        first.return_value = first_results[0]
        first.side_effect = None
    else:
        first.side_effect = list(first_results)
        first.return_value = None
    return session
