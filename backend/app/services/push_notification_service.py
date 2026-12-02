"""
FCM push notifications (report ready). Uses firebase_admin.messaging after app init.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import List, Optional, Tuple

from firebase_admin import messaging
from sqlalchemy.orm import Session

from app.models.user_push_subscription import UserPushSubscription
from app.utils.push_token_utils import (
    merge_fcm_tokens,
    normalize_client_fcm_fingerprint_hex,
    sha256_hex_fingerprint_for_fcm_token,
)

logger = logging.getLogger(__name__)


def _is_invalid_registration_error(exc: Optional[BaseException]) -> bool:
    if exc is None:
        return False
    msg = str(exc).lower()
    if "unregistered" in msg or "registration-token-not-registered" in msg or "not a valid" in msg:
        return True
    code = getattr(exc, "code", None) or getattr(exc, "http_response", None)
    if code == "UNREGISTERED":
        return True
    return False


def send_report_ready_notification(
    db: Session,
    user_id: str,
    job_id: str,
    project_id: str,
    notify_fcm_fingerprint: Optional[str] = None,
) -> None:
    """
    Send FCM data payload for report ready.
    If notify_fcm_fingerprint is set (64-char SHA-256 hex of the FCM token, same as web client),
    only that device receives the message. Otherwise all stored tokens receive it (legacy behavior).
    Prunes dead tokens only among tokens we attempted to send.
    Never raises to callers (logs only).
    """
    try:
        row = db.query(UserPushSubscription).filter(UserPushSubscription.user_id == user_id).first()
        if not row or not row.enabled:
            return
        all_tokens = row.tokens_list()
        if not all_tokens:
            return

        fp = normalize_client_fcm_fingerprint_hex(notify_fcm_fingerprint or "")
        if fp:
            tokens = [t for t in all_tokens if sha256_hex_fingerprint_for_fcm_token(t) == fp]
            if not tokens:
                logger.info(
                    "Report ready push skipped: no FCM token matched fingerprint for user %s job %s",
                    user_id,
                    job_id,
                )
                return
        else:
            if (notify_fcm_fingerprint or "").strip():
                logger.warning(
                    "Report ready push: invalid notify_fcm_fingerprint for user %s; sending to all tokens",
                    user_id,
                )
            tokens = list(all_tokens)

        # Data-only payload: Firebase's SW already calls showNotification when a `notification` block is
        # present, and then runs onBackgroundMessage — which would duplicate OS toasts. Data-only lets our
        # SW show a single notification and keeps click handling predictable.
        messages: List[messaging.Message] = []
        for t in tokens:
            messages.append(
                messaging.Message(
                    token=t,
                    data={
                        "type": "report_ready",
                        "title": "Report is ready",
                        "body": "Your report is generated and ready to view. Click to open.",
                        "job_id": str(job_id),
                        "project_id": str(project_id),
                        "url": f"/report/{project_id}?jobId={job_id}",
                    },
                )
            )

        batch = messaging.send_each(messages)
        invalid: List[str] = []
        responses = getattr(batch, "responses", None) or []
        for idx, resp in enumerate(responses):
            if resp.success:
                continue
            exc = resp.exception
            logger.warning("FCM send failed for user %s token index %s: %s", user_id, idx, exc)
            if idx < len(tokens) and _is_invalid_registration_error(exc):
                invalid.append(tokens[idx])

        if invalid:
            pruned = [t for t in all_tokens if t not in invalid]
            row.fcm_tokens = pruned
            row.updated_at = datetime.now(timezone.utc)
            db.commit()
            logger.info("Pruned %s invalid FCM token(s) for user %s", len(invalid), user_id)
    except Exception as e:
        logger.exception("send_report_ready_notification failed for user %s: %s", user_id, e)


def upsert_fcm_token(db: Session, user_id: str, fcm_token: str, enabled: bool = True) -> UserPushSubscription:
    """Insert or update subscription row; merges token into JSONB array with cap."""
    now = datetime.now(timezone.utc)
    row = db.query(UserPushSubscription).filter(UserPushSubscription.user_id == user_id).first()
    if not row:
        row = UserPushSubscription(
            user_id=user_id,
            fcm_tokens=merge_fcm_tokens([], fcm_token),
            enabled=enabled,
            created_at=now,
            updated_at=now,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
        return row

    existing = row.tokens_list()
    merged = merge_fcm_tokens(existing, fcm_token)
    if merged == existing and row.enabled == enabled:
        return row

    row.fcm_tokens = merged
    row.enabled = enabled
    row.updated_at = now
    db.commit()
    db.refresh(row)
    return row


def set_subscription_enabled(db: Session, user_id: str, enabled: bool) -> None:
    row = db.query(UserPushSubscription).filter(UserPushSubscription.user_id == user_id).first()
    now = datetime.now(timezone.utc)
    if not row:
        row = UserPushSubscription(
            user_id=user_id,
            fcm_tokens=[],
            enabled=enabled,
            created_at=now,
            updated_at=now,
        )
        db.add(row)
    else:
        row.enabled = enabled
        row.updated_at = now
    db.commit()


def delete_subscription(db: Session, user_id: str) -> None:
    row = db.query(UserPushSubscription).filter(UserPushSubscription.user_id == user_id).first()
    if row:
        db.delete(row)
        db.commit()


def get_subscription_state(db: Session, user_id: str) -> Tuple[bool, List[str]]:
    """Returns (enabled, tokens) for GET /me/push-subscription."""
    row = db.query(UserPushSubscription).filter(UserPushSubscription.user_id == user_id).first()
    if not row:
        return False, []
    return row.enabled, row.tokens_list()
