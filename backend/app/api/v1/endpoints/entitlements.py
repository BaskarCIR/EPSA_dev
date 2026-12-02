from fastapi import APIRouter, Depends, HTTPException, status

from app.core.auth import get_current_user
from app.models.user import User
from app.services.entitlement_service import NOTICE_ID, entitlement_service

router = APIRouter()


@router.get("/me")
async def get_my_entitlements(current_user: User = Depends(get_current_user)):
    return entitlement_service.resolve_notice_for_user(
        user_id=current_user.userId,
        email=str(current_user.email) if current_user.email else None,
        organization_id=current_user.organizationId,
    )


@router.post("/notices/{notice_id}/dismiss")
async def dismiss_notice(notice_id: str, current_user: User = Depends(get_current_user)):
    if notice_id != NOTICE_ID:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notice not found")
    entitlement_service.dismiss_notice(current_user.userId)
    return {"ok": True, "noticeId": notice_id}
