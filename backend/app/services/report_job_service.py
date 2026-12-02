"""Status transitions of report and export jobs in Postgres, and refunds for failed reports.

Postgres keeps only the outcome; the in-flight state lives in Redis (report_job_lease). Every
write here is guarded so a job that already ended is never changed again: a cancel that lands
while a worker finishes cannot be overwritten by "completed", nor the reverse.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import update

from app.core.database import SessionLocal
from app.models.report_export_job import ReportExportJob
from app.models.report_job import ReportJob
from app.services import report_job_lease as lease
from app.services import report_job_status as js

logger = logging.getLogger(__name__)


def _uuid(job_id: Any) -> uuid.UUID:
    return job_id if isinstance(job_id, uuid.UUID) else uuid.UUID(str(job_id))


def _set(model, job_id: Any, from_statuses, **fields: Any) -> bool:
    """UPDATE ... WHERE status IN from_statuses. Returns True when the row changed."""
    if fields.get("status") in js.TERMINAL:
        fields.setdefault("completed_at", datetime.now(timezone.utc))
    db = SessionLocal()
    try:
        result = db.execute(
            update(model).where(model.id == _uuid(job_id), model.status.in_(from_statuses)).values(**fields)
        )
        db.commit()
        return result.rowcount > 0
    finally:
        db.close()


def mark_report(job_id: Any, **fields: Any) -> bool:
    """Write fields of a report job that has not ended yet."""
    return _set(ReportJob, job_id, js.ACTIVE, **fields)


def mark_export(job_id: Any, **fields: Any) -> bool:
    return _set(ReportExportJob, job_id, js.ACTIVE, **fields)


def get_report(job_id: Any) -> Optional[ReportJob]:
    db = SessionLocal()
    try:
        job = db.get(ReportJob, _uuid(job_id))
        if job is not None:
            db.expunge(job)
        return job
    finally:
        db.close()


async def refund_report(job_id: Any) -> bool:
    """Refund the credit of a failed or cancelled report, once. Never raises."""
    job_id = str(job_id)
    client = lease._redis()
    lock = f"report_refund_lock:{job_id}"
    if client and not client.set(lock, "1", nx=True, ex=300):
        return False  # another process is refunding this job right now
    try:
        job = await asyncio.to_thread(get_report, job_id)
        if job is None or job.status not in js.REFUNDABLE:
            return False
        from app.services.wallet_service import wallet_service

        refunded = await wallet_service.refund_report_credit(job.organization_id, job.project_id, job_id)
        lease.set_state(lease.REPORT, job_id, refunded=True)
        return refunded
    except Exception as exc:
        logger.error("Refund failed for report job %s: %s", job_id, exc, exc_info=True)
        return False
    finally:
        if client:
            client.delete(lock)


def refund_report_sync(job_id: Any) -> bool:
    return asyncio.run(refund_report(job_id))


async def end_report(job_id: Any, status: str, *, error_code: Optional[str] = None,
                     message: Optional[str] = None, **fields: Any) -> bool:
    """Move a running report to a terminal status, refunding when it is failed or cancelled."""
    if error_code:
        lease.set_state(lease.REPORT, str(job_id), error_code=error_code)
    if message is not None:
        fields["error_message"] = message
    changed = await asyncio.to_thread(mark_report, job_id, status=status, **fields)
    if changed and status in js.REFUNDABLE:
        await refund_report(job_id)
    return changed
