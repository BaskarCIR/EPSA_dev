"""Resolve organization administrators and send join-request notifications."""

import logging
import re
from typing import Optional

from firebase_admin.firestore import SERVER_TIMESTAMP

from app.services.org_matching_service import OrgMatchingService

logger = logging.getLogger(__name__)

_PRIVILEGED_ROLES = frozenset({"orgadmin"})
_DEFAULT_ACTION_URL = "https://epsa.app/myorg"

ORG_JOIN_STATUS_PENDING = "pending"
ORG_JOIN_STATUS_APPROVED = "approved"
ORG_JOIN_STATUS_REJECTED = "rejected"


def normalize_user_role(role: str) -> str:
    return re.sub(r"[-_\s]", "", (role or "").strip().lower())


def merge_org_admin_user_ids(
    *,
    org_id: str,
    org_data: dict,
    org_member_users: list[tuple[str, dict]],
) -> list[str]:
    """
    Collect user IDs who should receive org join-request emails:
    - orgAdmins array and legacy adminUserId on the org document
    - members of this org with orgAdmin role
    """
    admin_ids: list[str] = []

    org_admins = org_data.get("orgAdmins") or []
    if isinstance(org_admins, list):
        admin_ids.extend([str(x) for x in org_admins if str(x)])

    admin_user_id = org_data.get("adminUserId")
    if admin_user_id:
        admin_ids.append(str(admin_user_id))

    for user_id, user_data in org_member_users:
        if str(user_data.get("organizationId") or "") != str(org_id):
            continue
        role = normalize_user_role(str(user_data.get("role") or ""))
        if role in _PRIVILEGED_ROLES:
            admin_ids.append(str(user_id))

    seen: set[str] = set()
    unique: list[str] = []
    for uid in admin_ids:
        if uid and uid not in seen:
            seen.add(uid)
            unique.append(uid)
    return unique


def collect_org_admin_user_ids(db, org_id: str, org_data: dict) -> list[str]:
    org_member_users: list[tuple[str, dict]] = []
    try:
        for doc in db.collection("users").where("organizationId", "==", org_id).stream():
            org_member_users.append((doc.id, doc.to_dict() or {}))
    except Exception:
        logger.exception("Failed to query org members for admin roles (org_id=%s)", org_id)

    return merge_org_admin_user_ids(
        org_id=org_id,
        org_data=org_data,
        org_member_users=org_member_users,
    )


def resolve_org_admin_emails(db, org_id: str, org_data: dict) -> list[str]:
    emails: list[str] = []
    for admin_id in collect_org_admin_user_ids(db, org_id, org_data):
        try:
            admin_doc = db.collection("users").document(admin_id).get()
            if not admin_doc.exists:
                continue
            admin_email = (admin_doc.to_dict() or {}).get("email")
            if admin_email:
                emails.append(str(admin_email).strip())
        except Exception:
            logger.exception("Failed to resolve org admin email (user_id=%s)", admin_id)

    return _dedupe_emails(emails)


def build_join_request_recipients(db, org_id: str, org_data: dict) -> list[str]:
    """Org admins only (not platform super admins from ADMIN_EMAIL)."""
    return resolve_org_admin_emails(db, org_id, org_data)


def org_has_admin(db, org_id: str, org_data: dict) -> bool:
    return bool(collect_org_admin_user_ids(db, org_id, org_data))


def pending_org_user_fields(org_id: str, org_name: str) -> dict:
    return {
        "organizationId": None,
        "status": "pending",
        "requestedOrganizationId": org_id,
        "requestedOrganizationName": org_name,
        "orgJoinApprovalStatus": ORG_JOIN_STATUS_PENDING,
    }


def user_has_pending_org_join(user_data: dict) -> bool:
    if user_data.get("organizationId"):
        return False
    if str(user_data.get("orgJoinApprovalStatus") or "").lower() == ORG_JOIN_STATUS_PENDING:
        return True
    if user_data.get("requestedOrganizationId"):
        return True
    return str(user_data.get("status") or "").lower() == "pending"


def _dedupe_emails(emails: list[str]) -> list[str]:
    seen: set[str] = set()
    unique: list[str] = []
    for email in emails:
        key = email.lower()
        if key and key not in seen:
            seen.add(key)
            unique.append(email)
    return unique


async def notify_pending_org_join_request(
    *,
    db,
    org_id: str,
    org_data: dict,
    user_email: str,
    user_name: str,
    action_hint_url: Optional[str] = None,
) -> None:
    """
    Email org admins that a user is pending approval.
    Uses the join-request template so approvers can act from My Org.
    """
    from app.services.email_service import EmailService

    recipients = build_join_request_recipients(db, org_id, org_data)
    if not recipients:
        logger.warning("No recipients for org join request (org_id=%s)", org_id)
        return

    org_name = org_data.get("name") or ""
    action_url = action_hint_url or _DEFAULT_ACTION_URL
    for recipient in recipients:
        try:
            await EmailService.send_org_join_request_email_async(
                admin_email=recipient,
                org_name=org_name,
                user_email=user_email,
                user_name=user_name or user_email,
                action_hint_url=action_url,
            )
        except Exception:
            logger.exception("Failed to send org join request email to %s", recipient)


async def apply_pending_org_join_if_eligible(
    *,
    db,
    user_id: str,
    user_email: str,
    user_org_name: str,
    user_name: str,
) -> bool:
    """
    Put the user into pending org-approval state when they matched an existing org
    that has admins and registered with a valid org email.
    Returns True when pending state was applied.
    """
    user_ref = db.collection("users").document(user_id)
    user_doc = user_ref.get()
    if not user_doc.exists:
        return False

    user_data = user_doc.to_dict() or {}
    if user_data.get("organizationId") or user_data.get("requestedOrganizationId"):
        return False
    if str(user_data.get("orgJoinApprovalStatus") or "").lower() == ORG_JOIN_STATUS_PENDING:
        return False

    resolved = OrgMatchingService.resolve_pending_org_join(
        db,
        user_email=user_email,
        user_org_name=user_org_name,
    )
    if not resolved:
        return False

    org_id, org_name, org_data = resolved
    user_ref.update({
        **pending_org_user_fields(org_id, org_name),
        "updatedAt": SERVER_TIMESTAMP,
    })
    await notify_pending_org_join_request(
        db=db,
        org_id=org_id,
        org_data=org_data,
        user_email=user_email,
        user_name=user_name,
    )
    return True
