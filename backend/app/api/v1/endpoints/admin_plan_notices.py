from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.api.dependencies import check_superadmin
from app.models.user import User
from app.services.entitlement_service import NOTICE_ID, entitlement_service

# Avoid FastAPI 307 slash redirects: browsers drop Authorization on the follow-up request,
# which surfaces as HTTPBearer 403 "Not authenticated".
router = APIRouter(redirect_slashes=False)


class PlanNoticePatch(BaseModel):
    enabled: Optional[bool] = None
    name: Optional[str] = None
    title: Optional[str] = None
    body: Optional[str] = None
    ctaLabel: Optional[str] = None
    ctaPath: Optional[str] = None
    offerEndsAt: Optional[str] = None
    effectiveAt: Optional[str] = None
    targetPlanTypes: Optional[List[str]] = None
    targetOrgNames: Optional[List[str]] = None
    uiComponent: Optional[str] = None
    notifyNewUsers: Optional[bool] = None


class CreateNoticeRequest(PlanNoticePatch):
    name: str
    title: Optional[str] = None
    body: Optional[str] = None
    enabled: bool = True


class AddOmissionRequest(BaseModel):
    email: Optional[str] = None
    userId: Optional[str] = None
    note: Optional[str] = Field(default=None, max_length=500)


class BulkOmissionRequest(BaseModel):
    emails: List[str] = Field(default_factory=list)


def _public_config(config: dict, notice_id: str = NOTICE_ID) -> dict:
    return entitlement_service._public(notice_id, config)


def _list_notices_payload():
    return {"items": entitlement_service.list_notices()}


@router.get("")
@router.get("/")
async def list_notices(current_user: User = Depends(check_superadmin)):
    return _list_notices_payload()


@router.post("")
@router.post("/")
async def create_notice(body: CreateNoticeRequest, current_user: User = Depends(check_superadmin)):
    return entitlement_service.create_notice(body.dict(exclude_unset=True), current_user.userId)


@router.get("/omissions-template")
async def omissions_template(current_user: User = Depends(check_superadmin)):
    csv_body = "email\ntester@example.com\n"
    return Response(
        content=csv_body,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="in-app-notice-inclusion-template.csv"'},
    )


@router.delete("/{notice_id}")
async def delete_notice(notice_id: str, current_user: User = Depends(check_superadmin)):
    deleted = entitlement_service.delete_notice(notice_id, current_user.userId)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notice not found")
    return {"ok": True, "id": notice_id}


@router.get("/{notice_id}")
async def get_plan_notice(notice_id: str, current_user: User = Depends(check_superadmin)):
    try:
        return _public_config(entitlement_service.ensure_config(current_user.userId, notice_id=notice_id), notice_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notice not found")


@router.patch("/{notice_id}")
async def patch_plan_notice(
    notice_id: str,
    body: PlanNoticePatch,
    current_user: User = Depends(check_superadmin),
):
    try:
        config = entitlement_service.patch_config(
            body.dict(exclude_unset=True),
            current_user.userId,
            notice_id=notice_id,
        )
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notice not found")
    return _public_config(config, notice_id)


@router.get("/{notice_id}/omissions")
async def list_omissions(
    notice_id: str,
    q: str = "",
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(check_superadmin),
):
    items, total = entitlement_service.list_omissions(
        query=q, limit=limit, offset=offset, notice_id=notice_id
    )
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.post("/{notice_id}/omissions")
async def add_omission(
    notice_id: str,
    body: AddOmissionRequest,
    current_user: User = Depends(check_superadmin),
):
    try:
        return entitlement_service.add_omission(
            actor_user_id=current_user.userId,
            email=body.email,
            user_id=body.userId,
            note=body.note,
            notice_id=notice_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/{notice_id}/omissions/bulk")
async def bulk_omissions(
    notice_id: str,
    body: BulkOmissionRequest,
    current_user: User = Depends(check_superadmin),
):
    try:
        return entitlement_service.add_omissions_bulk(body.emails, current_user.userId, notice_id=notice_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/{notice_id}/omissions/import")
async def import_omissions(
    notice_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(check_superadmin),
):
    content = await file.read()
    try:
        emails = entitlement_service.parse_omit_file(file.filename or "upload.csv", content)
        return entitlement_service.add_omissions_bulk(emails, current_user.userId, notice_id=notice_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.delete("/{notice_id}/omissions/{omission_id}")
async def delete_omission(
    notice_id: str,
    omission_id: str,
    current_user: User = Depends(check_superadmin),
):
    deleted = entitlement_service.remove_omission(omission_id, current_user.userId, notice_id=notice_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Omission not found")
    return {"ok": True, "id": omission_id}


@router.get("/{notice_id}/email-recipients")
async def email_recipients(notice_id: str, current_user: User = Depends(check_superadmin)):
    recipients = entitlement_service.list_basic_email_recipients(notice_id=notice_id)
    return {
        "count": len(recipients),
        "recipients": recipients,
        "subject": "Important: Update to EPSA subscription access",
    }
