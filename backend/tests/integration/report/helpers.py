"""Shared helpers for report job integration tests."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from app.models.report_export_job import ReportExportJob
from app.models.report_job import ReportJob

_slim_reports_app = None


def get_slim_reports_app():
    """
    FastAPI app with only the reports router (not app.main).

    Avoids importing geoprocessing/geopandas and the rest of the API surface,
    which is slow and triggers heavy OneDrive sync when .venv lives under Documents.
    """
    global _slim_reports_app
    if _slim_reports_app is None:
        from fastapi import FastAPI

        from app.api.v1.endpoints.reports import router as reports_router

        _slim_reports_app = FastAPI(title="EPSA Report Jobs Integration")
        _slim_reports_app.include_router(
            reports_router,
            prefix="/api/v1/reports",
            tags=["reports"],
        )
    return _slim_reports_app


def parse_sse_payloads(text: str) -> List[Dict[str, Any]]:
    events = []
    for line in text.splitlines():
        if line.startswith("data: "):
            events.append(json.loads(line[6:].strip()))
    return events


def insert_report_job(
    session,
    *,
    user_id: str = "test-user-id",
    organization_id: str = "test-org-id",
    project_id: str = "project-integration-1",
    selected_sections: Optional[List[str]] = None,
    status: str = "queued",
    progress_completed: int = 0,
    progress_total: int = 1,
    progress_message: str = "",
    report_json_path: Optional[str] = None,
    error_message: Optional[str] = None,
) -> ReportJob:
    job = ReportJob(
        id=uuid.uuid4(),
        project_id=project_id,
        organization_id=organization_id,
        user_id=user_id,
        selected_sections=selected_sections or ["executive_summary"],
        project_type="solar",
        report_name="Integration Report",
        status=status,
        progress_completed=progress_completed,
        progress_total=progress_total,
        progress_message=progress_message,
        report_json_path=report_json_path,
        error_message=error_message,
        created_at=datetime.now(timezone.utc),
    )
    if status in ("completed", "failed"):
        job.completed_at = datetime.now(timezone.utc)
    session.add(job)
    session.commit()
    session.refresh(job)
    return job


def insert_export_job(
    session,
    report_job_id: uuid.UUID,
    *,
    fmt: str = "pdf",
    status: str = "queued",
    file_path: Optional[str] = None,
) -> ReportExportJob:
    job = ReportExportJob(
        id=uuid.uuid4(),
        report_job_id=report_job_id,
        format=fmt,
        status=status,
        file_path=file_path,
        created_at=datetime.now(timezone.utc),
    )
    if status in ("completed", "failed"):
        job.completed_at = datetime.now(timezone.utc)
    session.add(job)
    session.commit()
    session.refresh(job)
    return job


def status_payload_fields(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize REST/SSE status payloads for comparison."""
    return {
        "status": payload.get("status"),
        "completed": payload.get("completed"),
        "total": payload.get("total"),
        "message": payload.get("message"),
        "reportJsonPath": payload.get("reportJsonPath"),
    }
