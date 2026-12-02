"""
Project sharing endpoints.

These move the project "Share" dialog off direct client-side Firestore access to
the `users` collection. The browser used to query `users` by email (to resolve a
share target) and by id (to show who a project is shared with); under the
tightened Firestore rules a regular user can no longer read other users, so those
lookups run here instead — authenticated, and authorized by project ownership.
Only the minimum is returned (userId + email); no role, org, phone or password.

Sharing also sends the recipient a notification email. The server writes it from
a fixed template and addresses it to the account it resolved, so the browser
controls neither the content nor the recipient (it used to call the superadmin
bulk-email endpoint, which only worked when the sharer was a superadmin).
"""
from html import escape
from urllib.parse import quote

from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends
from pydantic import BaseModel, EmailStr
from firebase_admin import firestore
import logging

from app.core.auth import get_current_user
from app.core.config import settings
from app.models.user import User
from app.services.email_service import EmailService

router = APIRouter()
logger = logging.getLogger(__name__)


class ShareRequest(BaseModel):
    email: EmailStr


class SharedUser(BaseModel):
    userId: str
    email: str


class ShareResult(SharedUser):
    # True when a notification email was scheduled (first time this user was
    # added). Scheduled is not delivered: failures are logged server-side.
    notified: bool = False


def _is_superadmin(db, user: User) -> bool:
    doc = db.collection("users").document(user.userId).get()
    return bool(doc.exists and (doc.to_dict() or {}).get("role") == "superadmin")


def _user_org(db, user_id: str) -> str:
    doc = db.collection("users").document(user_id).get() if user_id else None
    return ((doc.to_dict() or {}).get("organizationId") or "") if doc and doc.exists else ""


def _get_owned_project(db, project_id: str, user: User):
    """Return (ref, data) if the caller owns the project (or is superadmin)."""
    ref = db.collection("projects").document(project_id)
    snap = ref.get()
    if not snap.exists:
        raise HTTPException(status_code=404, detail="Project not found")
    data = snap.to_dict() or {}
    if data.get("userId") != user.userId and not _is_superadmin(db, user):
        # Do not reveal existence/ownership details to non-owners.
        raise HTTPException(status_code=403, detail="Not allowed to manage sharing for this project")
    return ref, data


def _resolve_user(db, user_id: str) -> SharedUser | None:
    doc = db.collection("users").document(user_id).get()
    if not doc.exists:
        return None
    d = doc.to_dict() or {}
    return SharedUser(userId=user_id, email=(d.get("email") or "").lower())


@router.get("/{project_id}/shared-users", response_model=list[SharedUser])
async def list_shared_users(project_id: str, current_user: User = Depends(get_current_user)):
    db = firestore.client()
    _, data = _get_owned_project(db, project_id, current_user)
    ids = data.get("sharedWith") or []
    if not isinstance(ids, list):
        return []
    out: list[SharedUser] = []
    for uid in ids:
        resolved = _resolve_user(db, uid)
        if resolved:
            out.append(resolved)
    return out


async def _send_share_email(to_email: str, sharer_email: str, project_name: str, project_id: str) -> None:
    link = f"{settings.APP_URL.rstrip('/')}/map?projectId={quote(project_id, safe='')}"
    who = escape(sharer_email or "An EPSA user")
    what = escape(project_name)
    sent = await EmailService.send_email_async(
        to_email=to_email,
        subject=f"{sharer_email or 'An EPSA user'} shared an EPSA project with you",
        html_content=(
            f"<p>Hello,</p><p>{who} has shared the project <strong>{what}</strong> "
            f"with you on EPSA.</p><p><a href=\"{escape(link)}\">Open shared project</a></p>"
        ),
        plain_content=f"{sharer_email or 'An EPSA user'} shared the project \"{project_name}\" with you on EPSA. Open: {link}",
    )
    if not sent:
        logger.warning("Share notification for project %s to %s was not sent", project_id, to_email)


@router.post("/{project_id}/share", response_model=ShareResult)
async def share_project(
    project_id: str,
    body: ShareRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
):
    db = firestore.client()
    ref, data = _get_owned_project(db, project_id, current_user)

    # Projects can only be shared within the project owner's organization (the
    # owner is the caller, except when a superadmin manages someone's project).
    owner_id = data.get("userId") or ""
    org_id = _user_org(db, owner_id)
    if not org_id:
        raise HTTPException(
            status_code=403,
            detail=(
                "You need to belong to an organization to share projects"
                if owner_id == current_user.userId
                else "The project owner doesn't belong to an organization, so it can't be shared"
            ),
        )

    email = str(body.email).strip().lower()
    match = db.collection("users").where("email", "==", email).limit(1).stream()
    target = next((d for d in match), None)
    target_data = (target.to_dict() or {}) if target is not None else {}
    # Unknown email and "exists, but in another org" get the same answer, so the
    # share box can't be used to discover who has an EPSA account.
    if target is None or target_data.get("organizationId") != org_id:
        raise HTTPException(status_code=404, detail="No user in your organization has that email")

    target_id = target_data.get("userId") or target.id
    if target_id == current_user.userId:
        raise HTTPException(status_code=400, detail="You can't share a project with yourself")

    already_shared = target_id in (data.get("sharedWith") or [])
    ref.update({"sharedWith": firestore.ArrayUnion([target_id])})
    logger.info("Project %s shared with %s by %s", project_id, target_id, current_user.userId)

    # Notify only on the first add, so repeated "Share" clicks can't be used to
    # flood someone's inbox. Send to the address on the resolved account.
    notified = False
    to_email = (target_data.get("email") or email).strip().lower()
    if not already_shared and to_email:
        background_tasks.add_task(
            _send_share_email,
            to_email,
            current_user.email or "",
            data.get("projectName") or "a project",
            project_id,
        )
        notified = True
    return ShareResult(userId=target_id, email=email, notified=notified)


@router.delete("/{project_id}/shared-users/{user_id}")
async def unshare_project(project_id: str, user_id: str, current_user: User = Depends(get_current_user)):
    db = firestore.client()
    ref, _ = _get_owned_project(db, project_id, current_user)
    ref.update({"sharedWith": firestore.ArrayRemove([user_id])})
    logger.info("Project %s unshared from %s by %s", project_id, user_id, current_user.userId)
    return {"status": "ok"}
