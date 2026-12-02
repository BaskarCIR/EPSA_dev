"""
Role-scoped user directory for the admin console and MyOrgPage.

These endpoints replace every place the browser used to read other users'
documents straight from Firestore. With the users read rule locked to
"own document only", a client token can no longer list or fetch anyone else's
profile — the server decides what each caller may see:

  * superadmin  -> any user;
  * orgAdmin    -> users in their own organization, plus users who requested to
                   join it (pending join requests);
  * anyone else -> 403.

Password-hash fields are never returned, and timestamps are sent as ISO strings.
"""
from datetime import datetime
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from firebase_admin import firestore
import logging

from app.core.auth import get_current_user
from app.models.user import User

router = APIRouter()
logger = logging.getLogger(__name__)

_SECRET_FIELDS = {"hashedPassword", "hashed_password"}
_ORG_ADMIN_ROLES = {"orgAdmin", "org_admin"}


def _serialize(value: Any) -> Any:
    if isinstance(value, datetime):  # includes Firestore DatetimeWithNanoseconds
        return value.isoformat()
    if isinstance(value, dict):
        return {k: _serialize(v) for k, v in value.items() if k not in _SECRET_FIELDS}
    if isinstance(value, list):
        return [_serialize(v) for v in value]
    return value


def _user_out(snap) -> dict:
    data = _serialize(snap.to_dict() or {})
    data["docId"] = snap.id
    data.setdefault("userId", snap.id)
    return data


def _caller_profile(db, user: User) -> dict:
    snap = db.collection("users").document(user.userId).get()
    if snap.exists:
        return snap.to_dict() or {}
    if user.email:
        for doc in db.collection("users").where("email", "==", user.email.lower()).limit(1).stream():
            return doc.to_dict() or {}
    return {}


def _caller_scope(db, user: User) -> Optional[str]:
    """Return None for a superadmin (no scope), or the org id an orgAdmin may see.

    Raises 403 for everyone else.
    """
    profile = _caller_profile(db, user)
    role = profile.get("role") or ""
    if role == "superadmin":
        return None
    org_id = profile.get("organizationId") or ""
    if role in _ORG_ADMIN_ROLES and org_id:
        return org_id
    raise HTTPException(status_code=403, detail="Not allowed to view other users")


def _in_scope(data: dict, org_id: Optional[str]) -> bool:
    if org_id is None:
        return True
    return data.get("organizationId") == org_id or data.get("requestedOrganizationId") == org_id


@router.get("")
async def list_users(
    organizationId: Optional[str] = Query(None),
    email: Optional[str] = Query(None),
    emailPrefix: Optional[str] = Query(None, min_length=1),
    ids: Optional[str] = Query(None, description="Comma-separated user ids"),
    current_user: User = Depends(get_current_user),
):
    db = firestore.client()
    scope = _caller_scope(db, current_user)

    if scope is not None and organizationId and organizationId != scope:
        raise HTTPException(status_code=403, detail="Not allowed to view another organization's users")

    users_ref = db.collection("users")
    email_eq = email.strip().lower() if email else None
    prefix = emailPrefix.strip().lower() if emailPrefix else None
    id_list = [i for i in (s.strip() for s in (ids or "").split(",")) if i]

    # Pick one Firestore-side filter; apply the rest in memory.
    if id_list:
        snaps = [users_ref.document(i).get() for i in id_list[:100]]
        snaps = [s for s in snaps if s.exists]
    elif email_eq:
        snaps = list(users_ref.where("email", "==", email_eq).stream())
    elif prefix:
        snaps = list(
            users_ref.where("email", ">=", prefix).where("email", "<=", prefix + "").stream()
        )
    elif organizationId:
        snaps = list(users_ref.where("organizationId", "==", organizationId).stream())
    elif scope is not None:
        seen: dict[str, Any] = {}
        for field in ("organizationId", "requestedOrganizationId"):
            for s in users_ref.where(field, "==", scope).stream():
                seen[s.id] = s
        snaps = list(seen.values())
    else:
        snaps = list(users_ref.stream())

    out = []
    for snap in snaps:
        data = _user_out(snap)
        if organizationId and data.get("organizationId") != organizationId:
            continue
        if email_eq and (data.get("email") or "").lower() != email_eq:
            continue
        if prefix and not (data.get("email") or "").lower().startswith(prefix):
            continue
        if not _in_scope(data, scope):
            continue
        out.append(data)
    return out


@router.get("/{user_id}")
async def get_user(user_id: str, current_user: User = Depends(get_current_user)):
    db = firestore.client()
    snap = db.collection("users").document(user_id).get()
    if not snap.exists:
        snap = next(iter(db.collection("users").where("userId", "==", user_id).limit(1).stream()), None)
    found = snap is not None and snap.exists
    data = _user_out(snap) if found else None
    if data is not None and (user_id == current_user.userId or data.get("userId") == current_user.userId):
        return data

    # Scope check comes before any "not found" answer: a regular member gets the
    # same 403 whether or not the id exists, so ids can't be probed.
    scope = _caller_scope(db, current_user)
    if data is None or not _in_scope(data, scope):
        # Same answer as a missing user, so ids outside the caller's org can't be probed.
        raise HTTPException(status_code=404, detail="User not found")
    return data
