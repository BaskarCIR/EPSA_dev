from datetime import datetime, timezone
from typing import Any, List

from sqlalchemy import Boolean, Column, DateTime, String, text
from sqlalchemy.dialects.postgresql import JSONB

from app.core.database import Base


class UserPushSubscription(Base):
    """One row per Firebase user id; FCM device tokens stored as JSONB array (capped in app code)."""

    __tablename__ = "epsa_user_push_subscriptions"

    user_id = Column(String(255), primary_key=True)
    fcm_tokens = Column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    enabled = Column(Boolean, nullable=False, default=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    def tokens_list(self) -> List[str]:
        raw: Any = self.fcm_tokens
        if raw is None:
            return []
        if isinstance(raw, list):
            return [str(t) for t in raw if t]
        return []
