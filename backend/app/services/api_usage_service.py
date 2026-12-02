from __future__ import annotations

from typing import Optional, Union

from sqlalchemy.orm import Session

from app.models.api_usage_log import ApiUsageLog


def record_api_usage(db: Session, endpoint: str, user_email: Optional[str], status: str = "running") -> Optional[int]:
    """Persist a simple API usage record.

    Parameters
    ----------
    db: Session
        Active SQLAlchemy session
    endpoint: str
        API path, e.g. "/api/v1/geoprocessing/constraint-map/stream"
    user_email: Optional[str]
        Email extracted from Firebase token, if available
    """
    log_entry = ApiUsageLog(user_email=user_email, endpoint=endpoint, status=status)
    db.add(log_entry)
    # Commit in a best-effort fashion; caller should not fail if logging fails
    try:
        db.commit()
        return getattr(log_entry, "id", None)
    except Exception:
        try:
            db.rollback()
        except Exception:
            # Swallow rollback errors to avoid impacting request flow
            pass
    return None


def update_api_usage_status(db: Session, log_id: int, status: str) -> None:
    """Best-effort update of an existing usage record's status.

    Parameters
    ----------
    db: Session
        Active SQLAlchemy session
    log_id: int
        Primary key of the log row to update
    status: str
        New status value such as "success" or "failed"
    """
    try:
        db.query(ApiUsageLog).filter(ApiUsageLog.id == log_id).update({"status": status})
        db.commit()
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass

