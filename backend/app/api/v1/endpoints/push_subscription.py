from typing import Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.database import get_db
from app.models.user import User
from app.services import push_notification_service as push_svc
from app.utils.push_token_utils import is_fingerprint_in_token_list

router = APIRouter()


class PushSubscriptionPut(BaseModel):
    fcm_token: Optional[str] = Field(None, min_length=1)
    enabled: bool = True

    @model_validator(mode="after")
    def require_token_when_enabled(self):
        if self.enabled and (not self.fcm_token or not str(self.fcm_token).strip()):
            raise ValueError("fcm_token is required when enabled is true")
        return self


class PushSubscriptionPatch(BaseModel):
    enabled: bool


class PushSubscriptionResponse(BaseModel):
    enabled: bool
    has_token: bool
    token_count: int
    # When GET includes optional fcm_fingerprint query: whether that digest matches a stored token.
    fingerprint_registered: Optional[bool] = None


@router.get("/me/push-subscription", response_model=PushSubscriptionResponse)
async def get_push_subscription(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    fcm_fingerprint: Optional[str] = Query(
        None,
        description="64-char SHA-256 hex of this browser's FCM token; if set, response includes fingerprint_registered.",
    ),
):
    enabled, tokens = push_svc.get_subscription_state(db, current_user.userId)
    fp_reg: Optional[bool] = None
    if fcm_fingerprint is not None and str(fcm_fingerprint).strip():
        fp_reg = bool(enabled) and is_fingerprint_in_token_list(tokens, str(fcm_fingerprint))
    return PushSubscriptionResponse(
        enabled=enabled,
        has_token=len(tokens) > 0,
        token_count=len(tokens),
        fingerprint_registered=fp_reg,
    )


@router.put("/me/push-subscription", response_model=PushSubscriptionResponse)
async def put_push_subscription(
    body: PushSubscriptionPut,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not body.enabled:
        push_svc.set_subscription_enabled(db, current_user.userId, False)
        enabled, tokens = push_svc.get_subscription_state(db, current_user.userId)
        return PushSubscriptionResponse(
            enabled=enabled,
            has_token=len(tokens) > 0,
            token_count=len(tokens),
        )
    push_svc.upsert_fcm_token(db, current_user.userId, body.fcm_token, enabled=True)
    enabled, tokens = push_svc.get_subscription_state(db, current_user.userId)
    return PushSubscriptionResponse(
        enabled=enabled,
        has_token=len(tokens) > 0,
        token_count=len(tokens),
    )


@router.patch("/me/push-subscription", response_model=PushSubscriptionResponse)
async def patch_push_subscription(
    body: PushSubscriptionPatch,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    push_svc.set_subscription_enabled(db, current_user.userId, body.enabled)
    enabled, tokens = push_svc.get_subscription_state(db, current_user.userId)
    return PushSubscriptionResponse(
        enabled=enabled,
        has_token=len(tokens) > 0,
        token_count=len(tokens),
    )


@router.delete("/me/push-subscription", response_model=PushSubscriptionResponse)
async def delete_push_subscription(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    push_svc.delete_subscription(db, current_user.userId)
    return PushSubscriptionResponse(enabled=False, has_token=False, token_count=0)
