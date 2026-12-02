"""In-app notice campaigns: targeted popups with live, idempotent inclusion lists."""
from __future__ import annotations

import io
import logging
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from firebase_admin import firestore

from app.models.subscription import PlanType

logger = logging.getLogger(__name__)

NOTICE_ID = "plan_change_2026_09_28"
NOTICES_COLLECTION = "in_app_notices"
OMISSIONS_SUBCOLLECTION = "omissions"
INCLUSIONS_SUBCOLLECTION = "inclusions"
AUDIT_SUBCOLLECTION = "omission_audit"
MAX_OMISSIONS = 2000
CONFIG_CACHE_TTL_SECONDS = 60
VALID_PLAN_TYPES = {"basic", "pro", "premium", "enterprise", "trial"}

DEFAULT_BODY_HTML = (
    "<p>Starting <mark><strong>Monday, 10/19</strong></mark>, Constraints map generation "
    "and full map data access will be available only on <strong>paid plans</strong> "
    "(Pro, Premium, and Enterprise).</p>"
    "<p>On Basic, map layers move into packs. <strong>States, Counties and Parcels stay "
    "free.</strong> The rest are grouped into <strong>Explorer</strong>, "
    "<strong>Infrastructure</strong> and <strong>Market Intelligence</strong> &mdash; take one, "
    "or any combination, on <a href=\"/layer-packs\">Layer packs</a>.</p>"
    "<p>Prefer every layer at once? Upgrade to <strong>Pro</strong> today and save "
    "<strong>25%</strong> on annual billing. This limited offer ends at "
    "<mark><strong>the end of 10/23</strong></mark>.</p>"
)

DEFAULT_NOTICE = {
    "id": NOTICE_ID,
    "name": "Basic plan access change",
    "title": "Update to EPSA access",
    "body": DEFAULT_BODY_HTML,
    "ctaUrl": "/upgrade?plan=pro",
    "ctaLabel": "Upgrade to Pro",
    "offerEndsAt": "2026-10-24T00:00:00Z",
}

DEFAULT_CONFIG = {
    "name": DEFAULT_NOTICE["name"],
    "enabled": True,
    "title": DEFAULT_NOTICE["title"],
    "body": DEFAULT_BODY_HTML,
    "ctaLabel": DEFAULT_NOTICE["ctaLabel"],
    "ctaPath": "/upgrade?plan=pro",
    "offerEndsAt": DEFAULT_NOTICE["offerEndsAt"],
    "effectiveAt": "2026-10-19T00:00:00Z",
    "targetPlanTypes": ["basic"],
    "targetOrgNames": [],
    "omissionCount": 0,
    "inclusionCount": 0,
    "listRevision": 0,
    "uiComponent": "launchProOffer",
    "notifyNewUsers": False,
}

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_SCRIPT_RE = re.compile(r"<(script|iframe|object|embed|link|meta)[\s\S]*?>[\s\S]*?</\1>", re.I)
_EVENT_RE = re.compile(r"\son\w+\s*=\s*(['\"]).*?\1", re.I)
_UI_COMPONENT_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9_-]{0,63}$")


def normalize_ui_component(value: Optional[str], *, default: str = "html") -> str:
    raw = (value or "").strip()
    if raw and _UI_COMPONENT_RE.match(raw):
        return raw
    return default


def normalize_email(email: Optional[str]) -> str:
    return (email or "").strip().lower()


def normalize_org_name(name: Optional[str]) -> str:
    return re.sub(r"\s+", " ", (name or "").strip().lower())


def omission_doc_id(*, kind: str, value: str) -> str:
    if kind == "email":
        return f"email:{normalize_email(value)}"
    return f"uid:{value.strip()}"


def validate_omission_email(email: str) -> str:
    normalized = normalize_email(email)
    if not normalized:
        raise ValueError("Email is required")
    if "*" in normalized or normalized.startswith("@") or normalized.endswith("@"):
        raise ValueError("Wildcards and domain-only omissions are not allowed")
    if not _EMAIL_RE.match(normalized):
        raise ValueError("Invalid email address")
    return normalized


def sanitize_notice_html(html: str) -> str:
    cleaned = _SCRIPT_RE.sub("", html or "")
    cleaned = _EVENT_RE.sub("", cleaned)
    cleaned = re.sub(r"javascript:", "", cleaned, flags=re.I)
    return cleaned.strip()


def parse_emails_from_table(rows: List[List[Any]]) -> List[str]:
    emails: List[str] = []
    for row in rows:
        for cell in row:
            text = str(cell or "").strip()
            if not text:
                continue
            if "@" in text:
                try:
                    emails.append(validate_omission_email(text))
                except ValueError:
                    continue
    return emails


class EntitlementService:
    def __init__(self, db=None):
        self._db = db
        self._config_cache: Dict[str, Tuple[datetime, Dict[str, Any]]] = {}
        self._list_cache: Optional[Tuple[datetime, List[Dict[str, Any]]]] = None
        self._org_plan_cache: Dict[str, Tuple[datetime, Dict[str, str]]] = {}

    def _client(self):
        return self._db if self._db is not None else firestore.client()

    def _notice_ref(self, notice_id: str):
        return self._client().collection(NOTICES_COLLECTION).document(notice_id)

    def _parent_ref(self, notice_id: str = NOTICE_ID):
        return self._notice_ref(notice_id)

    def invalidate_config_cache(self, notice_id: Optional[str] = None) -> None:
        if notice_id:
            self._config_cache.pop(notice_id, None)
        else:
            self._config_cache.clear()
        self._list_cache = None

    def _now_iso(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def _public(self, notice_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "id": notice_id,
            "name": data.get("name") or notice_id,
            "enabled": bool(data.get("enabled", True)),
            "title": data.get("title") or DEFAULT_NOTICE["title"],
            "body": data.get("body") or DEFAULT_BODY_HTML,
            "ctaLabel": data.get("ctaLabel") or DEFAULT_NOTICE["ctaLabel"],
            "ctaPath": data.get("ctaPath") or DEFAULT_NOTICE["ctaUrl"],
            "offerEndsAt": data.get("offerEndsAt"),
            "effectiveAt": data.get("effectiveAt"),
            "targetPlanTypes": list(data.get("targetPlanTypes") or ["basic"]),
            "targetOrgNames": list(data.get("targetOrgNames") or []),
            "omissionCount": int(data.get("inclusionCount") or data.get("omissionCount") or 0),
            "inclusionCount": int(data.get("inclusionCount") or data.get("omissionCount") or 0),
            "listRevision": int(data.get("listRevision") or 0),
            "updatedAt": data.get("updatedAt"),
            "updatedBy": data.get("updatedBy"),
            "notifyNewUsers": bool(data.get("notifyNewUsers", False)),
            "uiComponent": normalize_ui_component(
                data.get("uiComponent"),
                default="launchProOffer" if notice_id == NOTICE_ID else "html",
            ),
        }

    def ensure_config(self, actor_user_id: Optional[str] = None, notice_id: str = NOTICE_ID) -> Dict[str, Any]:
        self.ensure_default_notice(actor_user_id)
        parent_ref = self._notice_ref(notice_id)
        snap = parent_ref.get()
        if snap.exists:
            return {**DEFAULT_CONFIG, **(snap.to_dict() or {})}
        raise ValueError("Notice not found")

    def ensure_default_notice(self, actor_user_id: Optional[str] = None) -> Dict[str, Any]:
        ref = self._notice_ref(NOTICE_ID)
        snap = ref.get()
        if getattr(snap, "exists", False):
            return {**DEFAULT_CONFIG, **(snap.to_dict() or {})}
        payload = {
            **DEFAULT_CONFIG,
            "updatedAt": self._now_iso(),
            "updatedBy": actor_user_id,
        }
        ref.set(payload, merge=True)
        self.invalidate_config_cache(NOTICE_ID)
        return payload

    def get_config(self, use_cache: bool = True, notice_id: str = NOTICE_ID) -> Dict[str, Any]:
        if use_cache and notice_id in self._config_cache:
            cached_at, cached = self._config_cache[notice_id]
            age = (datetime.now(timezone.utc) - cached_at).total_seconds()
            if age < CONFIG_CACHE_TTL_SECONDS:
                return cached
        config = self.ensure_config(notice_id=notice_id)
        self._config_cache[notice_id] = (datetime.now(timezone.utc), config)
        return config

    def list_notices(self) -> List[Dict[str, Any]]:
        if self._list_cache:
            cached_at, rows = self._list_cache
            age = (datetime.now(timezone.utc) - cached_at).total_seconds()
            if age < CONFIG_CACHE_TTL_SECONDS:
                return rows
        self.ensure_default_notice()
        rows = []
        for snap in self._client().collection(NOTICES_COLLECTION).stream():
            data = snap.to_dict() or {}
            rows.append(self._public(snap.id, data))
        rows.sort(key=lambda r: r.get("updatedAt") or "", reverse=True)
        self._list_cache = (datetime.now(timezone.utc), rows)
        return rows

    def create_notice(self, payload: Dict[str, Any], actor_user_id: str) -> Dict[str, Any]:
        name = (payload.get("name") or "Untitled notice").strip()
        slug = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:40] or "notice"
        notice_id = f"{slug}_{uuid.uuid4().hex[:8]}"
        body = sanitize_notice_html(payload.get("body") or DEFAULT_BODY_HTML)
        plan_types = [
            p.lower()
            for p in (payload.get("targetPlanTypes") or ["basic"])
            if str(p).lower() in VALID_PLAN_TYPES
        ] or ["basic"]
        org_names = [
            (n or "").strip()
            for n in (payload.get("targetOrgNames") or [])
            if (n or "").strip()
        ]
        doc = {
            **DEFAULT_CONFIG,
            "name": name,
            "enabled": bool(payload.get("enabled", True)),
            "title": (payload.get("title") or name).strip(),
            "body": body,
            "ctaLabel": (payload.get("ctaLabel") or "Continue").strip(),
            "ctaPath": (payload.get("ctaPath") or "/upgrade").strip() or "/upgrade",
            "offerEndsAt": payload.get("offerEndsAt"),
            "effectiveAt": payload.get("effectiveAt"),
            "targetPlanTypes": plan_types,
            "targetOrgNames": org_names,
            "uiComponent": normalize_ui_component(payload.get("uiComponent"), default="html"),
            "notifyNewUsers": bool(payload.get("notifyNewUsers", False)),
            "updatedAt": self._now_iso(),
            "updatedBy": actor_user_id,
        }
        self._notice_ref(notice_id).set(doc, merge=True)
        self.invalidate_config_cache(notice_id)
        return self._public(notice_id, doc)

    def delete_notice(self, notice_id: str, actor_user_id: str) -> bool:
        parent = self._notice_ref(notice_id)
        snap = parent.get()
        if not getattr(snap, "exists", False):
            return False
        for sub in (OMISSIONS_SUBCOLLECTION, INCLUSIONS_SUBCOLLECTION, AUDIT_SUBCOLLECTION):
            for child in list(parent.collection(sub).stream()):
                parent.collection(sub).document(child.id).delete()
        parent.delete()
        self.invalidate_config_cache(notice_id)
        logger.info("Deleted in-app notice %s by %s", notice_id, actor_user_id)
        return True

    def patch_config(
        self,
        updates: Dict[str, Any],
        actor_user_id: str,
        notice_id: str = NOTICE_ID,
    ) -> Dict[str, Any]:
        allowed = {
            "enabled",
            "name",
            "title",
            "body",
            "ctaLabel",
            "ctaPath",
            "offerEndsAt",
            "effectiveAt",
            "targetPlanTypes",
            "targetOrgNames",
            "uiComponent",
            "notifyNewUsers",
        }
        payload = {k: v for k, v in updates.items() if k in allowed and v is not None}
        if "notifyNewUsers" in updates:
            payload["notifyNewUsers"] = bool(updates.get("notifyNewUsers"))
        if "body" in payload:
            payload["body"] = sanitize_notice_html(str(payload["body"]))
        if "targetPlanTypes" in payload:
            payload["targetPlanTypes"] = [
                p.lower()
                for p in payload["targetPlanTypes"]
                if str(p).lower() in VALID_PLAN_TYPES
            ]
        if "uiComponent" in payload:
            payload["uiComponent"] = normalize_ui_component(payload.get("uiComponent"), default="html")
        if "targetOrgNames" in payload:
            payload["targetOrgNames"] = [
                str(n).strip() for n in payload["targetOrgNames"] if str(n).strip()
            ]
        current = self.ensure_config(actor_user_id, notice_id=notice_id)
        payload["updatedAt"] = self._now_iso()
        payload["updatedBy"] = actor_user_id
        payload["listRevision"] = int(current.get("listRevision") or 0) + 1
        self._notice_ref(notice_id).set(payload, merge=True)
        self.invalidate_config_cache(notice_id)
        return self.ensure_config(actor_user_id, notice_id=notice_id)

    def is_included(self, *, user_id: Optional[str], email: Optional[str], notice_id: str = NOTICE_ID) -> bool:
        members = self._notice_ref(notice_id).collection(INCLUSIONS_SUBCOLLECTION)
        if email:
            email_snap = members.document(omission_doc_id(kind="email", value=email)).get()
            if getattr(email_snap, "exists", False):
                return True
        if user_id:
            uid_snap = members.document(omission_doc_id(kind="uid", value=user_id)).get()
            if getattr(uid_snap, "exists", False):
                return True
        return False

    def is_omitted(self, *, user_id: Optional[str], email: Optional[str], notice_id: str = NOTICE_ID) -> bool:
        """Legacy name. Inclusion lists now gate who sees a notice."""
        return not self._audience_allows(
            self._public(notice_id, self.get_config(notice_id=notice_id)),
            user_id=user_id,
            email=email,
            notice_id=notice_id,
        )

    def _audience_allows(
        self,
        notice: Dict[str, Any],
        *,
        user_id: Optional[str],
        email: Optional[str],
        notice_id: str,
    ) -> bool:
        if bool(notice.get("notifyNewUsers")):
            return True
        return self.is_included(user_id=user_id, email=email, notice_id=notice_id)

    def _write_audit(self, *, action: str, kind: str, value: str, actor_user_id: str, notice_id: str) -> None:
        self._notice_ref(notice_id).collection(AUDIT_SUBCOLLECTION).document().set(
            {
                "action": action,
                "kind": kind,
                "target": value,
                "actorUserId": actor_user_id,
                "at": self._now_iso(),
            }
        )

    def add_omission(
        self,
        *,
        actor_user_id: str,
        email: Optional[str] = None,
        user_id: Optional[str] = None,
        note: Optional[str] = None,
        notice_id: str = NOTICE_ID,
    ) -> Dict[str, Any]:
        if bool(email) == bool(user_id):
            raise ValueError("Provide exactly one of email or userId")
        if email:
            kind = "email"
            value = validate_omission_email(email)
        else:
            kind = "uid"
            value = (user_id or "").strip()
            if not value:
                raise ValueError("userId is required")
            if "*" in value:
                raise ValueError("Wildcards are not allowed")

        doc_id = omission_doc_id(kind=kind, value=value)
        parent = self._notice_ref(notice_id)
        config = self.ensure_config(actor_user_id, notice_id=notice_id)
        member_ref = parent.collection(INCLUSIONS_SUBCOLLECTION).document(doc_id)
        existing = member_ref.get()
        if getattr(existing, "exists", False):
            return {"id": doc_id, "kind": kind, "value": value, "created": False}

        count = int(config.get("inclusionCount") or config.get("omissionCount") or 0)
        if count >= MAX_OMISSIONS:
            raise ValueError(f"Inclusion list is at the maximum of {MAX_OMISSIONS}")

        member_ref.set(
            {
                "kind": kind,
                "value": value,
                "note": (note or "").strip() or None,
                "addedBy": actor_user_id,
                "addedAt": self._now_iso(),
            }
        )
        parent.set(
            {
                "omissionCount": count + 1,
                "inclusionCount": count + 1,
                "listRevision": int(config.get("listRevision") or 0) + 1,
                "updatedAt": self._now_iso(),
                "updatedBy": actor_user_id,
            },
            merge=True,
        )
        self._write_audit(
            action="add", kind=kind, value=value, actor_user_id=actor_user_id, notice_id=notice_id
        )
        self.invalidate_config_cache(notice_id)
        return {"id": doc_id, "kind": kind, "value": value, "created": True}

    def add_omissions_bulk(self, emails: List[str], actor_user_id: str, notice_id: str = NOTICE_ID) -> Dict[str, int]:
        created = 0
        skipped = 0
        invalid = 0
        seen = set()
        for raw in emails:
            try:
                value = validate_omission_email(raw)
            except ValueError:
                invalid += 1
                continue
            if value in seen:
                skipped += 1
                continue
            seen.add(value)
            result = self.add_omission(actor_user_id=actor_user_id, email=value, notice_id=notice_id)
            if result.get("created"):
                created += 1
            else:
                skipped += 1
        return {"created": created, "skipped": skipped, "invalid": invalid, "total": len(emails)}

    def parse_omit_file(self, filename: str, content: bytes) -> List[str]:
        name = (filename or "").lower()
        if name.endswith(".csv") or name.endswith(".txt"):
            text = content.decode("utf-8-sig", errors="replace")
            rows = [line.replace(";", ",").split(",") for line in text.splitlines()]
            return parse_emails_from_table(rows)
        try:
            import pandas as pd

            buffer = io.BytesIO(content)
            frame = pd.read_excel(buffer) if name.endswith((".xlsx", ".xls")) else pd.read_csv(buffer)
            rows = frame.fillna("").astype(str).values.tolist()
            header = [str(c) for c in frame.columns.tolist()]
            return parse_emails_from_table([header] + rows)
        except Exception as exc:
            raise ValueError(f"Could not parse file. Upload CSV or Excel with an email column. ({exc})") from exc

    def remove_omission(self, omission_id: str, actor_user_id: str, notice_id: str = NOTICE_ID) -> bool:
        parent = self._notice_ref(notice_id)
        member_ref = parent.collection(INCLUSIONS_SUBCOLLECTION).document(omission_id)
        snap = member_ref.get()
        if not getattr(snap, "exists", False):
            return False
        data = snap.to_dict() or {}
        member_ref.delete()
        config = self.ensure_config(actor_user_id, notice_id=notice_id)
        next_count = max(0, int(config.get("inclusionCount") or config.get("omissionCount") or 1) - 1)
        parent.set(
            {
                "omissionCount": next_count,
                "inclusionCount": next_count,
                "listRevision": int(config.get("listRevision") or 0) + 1,
                "updatedAt": self._now_iso(),
                "updatedBy": actor_user_id,
            },
            merge=True,
        )
        self._write_audit(
            action="remove",
            kind=data.get("kind") or "unknown",
            value=data.get("value") or omission_id,
            actor_user_id=actor_user_id,
            notice_id=notice_id,
        )
        self.invalidate_config_cache(notice_id)
        return True

    def list_omissions(
        self, *, query: str = "", limit: int = 50, offset: int = 0, notice_id: str = NOTICE_ID
    ) -> Tuple[List[Dict[str, Any]], int]:
        snaps = list(self._notice_ref(notice_id).collection(INCLUSIONS_SUBCOLLECTION).stream())
        rows: List[Dict[str, Any]] = []
        q = (query or "").strip().lower()
        for snap in snaps:
            data = snap.to_dict() or {}
            value = str(data.get("value") or "")
            if q and q not in value.lower() and q not in str(snap.id).lower():
                continue
            rows.append(
                {
                    "id": snap.id,
                    "kind": data.get("kind"),
                    "value": value,
                    "note": data.get("note"),
                    "addedBy": data.get("addedBy"),
                    "addedAt": data.get("addedAt"),
                }
            )
        rows.sort(key=lambda r: (r.get("kind") or "", r.get("value") or ""))
        total = len(rows)
        return rows[offset : offset + limit], total

    def _plan_type_for_org(self, org_id: Optional[str], org_cache: Dict[str, Optional[Dict[str, str]]]) -> Optional[Dict[str, str]]:
        if not org_id:
            return None
        if org_id in org_cache:
            return org_cache[org_id]
        hot = self._org_plan_cache.get(org_id)
        if hot:
            cached_at, info = hot
            if (datetime.now(timezone.utc) - cached_at).total_seconds() < CONFIG_CACHE_TTL_SECONDS:
                org_cache[org_id] = info
                return info
        db = self._client()
        org_snap = db.collection("organizations").document(org_id).get()
        if not getattr(org_snap, "exists", False):
            org_cache[org_id] = None
            return None
        org = org_snap.to_dict() or {}
        org_name = org.get("name") or ""
        sub_id = org.get("subscriptionId")
        plan_type = PlanType.BASIC.value
        if sub_id:
            sub_snap = db.collection("subscriptions").document(sub_id).get()
            if getattr(sub_snap, "exists", False):
                sub = sub_snap.to_dict() or {}
                plan_type = str(sub.get("planType") or PlanType.BASIC.value).lower()
        info = {"planType": plan_type, "orgName": org_name}
        org_cache[org_id] = info
        self._org_plan_cache[org_id] = (datetime.now(timezone.utc), info)
        return info

    def _matches_campaign(self, config: Dict[str, Any], *, plan_type: str, org_name: str) -> bool:
        if not bool(config.get("enabled", True)):
            return False
        targets = [str(p).lower() for p in (config.get("targetPlanTypes") or [])]
        if targets and plan_type not in targets:
            return False
        org_targets = [normalize_org_name(n) for n in (config.get("targetOrgNames") or []) if n]
        if org_targets and normalize_org_name(org_name) not in org_targets:
            return False
        return True

    def resolve_notice_for_user(
        self,
        *,
        user_id: str,
        email: Optional[str],
        organization_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        resolved_email = normalize_email(email)
        org_id = organization_id
        if not org_id or not resolved_email:
            user_snap = self._client().collection("users").document(user_id).get()
            user_data = user_snap.to_dict() if getattr(user_snap, "exists", False) else {}
            user_data = user_data or {}
            resolved_email = resolved_email or normalize_email(user_data.get("email"))
            org_id = org_id or user_data.get("organizationId")
        org_info = self._plan_type_for_org(org_id, {}) or {
            "planType": PlanType.BASIC.value,
            "orgName": "",
        }
        plan_type = str(org_info.get("planType") or PlanType.BASIC.value).lower()
        org_name = org_info.get("orgName") or ""

        matched = []
        for notice in self.list_notices():
            if not self._matches_campaign(notice, plan_type=plan_type, org_name=org_name):
                continue
            if not self._audience_allows(
                notice, user_id=user_id, email=resolved_email, notice_id=notice["id"]
            ):
                continue
            matched.append(
                {
                    "id": notice["id"],
                    "title": notice["title"],
                    "body": notice["body"],
                    "ctaUrl": notice["ctaPath"],
                    "ctaLabel": notice["ctaLabel"],
                    "offerEndsAt": notice.get("offerEndsAt"),
                    "effectiveAt": notice.get("effectiveAt"),
                    "uiComponent": notice.get("uiComponent") or "html",
                }
            )

        if not matched:
            return {
                "planType": plan_type,
                "showNotice": False,
                "showLaunchDiscount": False,
                "notice": None,
                "notices": [],
            }

        show_launch = any((item.get("uiComponent") or "") == "launchProOffer" for item in matched)
        return {
            "planType": plan_type,
            "showNotice": True,
            "showLaunchDiscount": show_launch,
            "notice": matched[0],
            "notices": matched,
        }

    def user_has_launch_offer(
        self,
        *,
        user_id: str,
        email: Optional[str],
        organization_id: Optional[str] = None,
    ) -> bool:
        result = self.resolve_notice_for_user(
            user_id=user_id, email=email, organization_id=organization_id
        )
        return bool(result.get("showLaunchDiscount"))

    def dismiss_notice(self, user_id: str) -> None:
        """Closing the popup does not stop future shows."""
        return None

    def list_basic_email_recipients(self, notice_id: str = NOTICE_ID) -> List[Dict[str, str]]:
        db = self._client()
        config = self.ensure_config(notice_id=notice_id)
        included_emails = set()
        included_uids = set()
        for snap in self._notice_ref(notice_id).collection(INCLUSIONS_SUBCOLLECTION).stream():
            data = snap.to_dict() or {}
            kind = data.get("kind")
            value = data.get("value")
            if kind == "email" and value:
                included_emails.add(normalize_email(value))
            elif kind == "uid" and value:
                included_uids.add(str(value))
        notify_new = bool(config.get("notifyNewUsers"))

        org_cache: Dict[str, Optional[Dict[str, str]]] = {}
        recipients: List[Dict[str, str]] = []
        for snap in db.collection("users").stream():
            data = snap.to_dict() or {}
            uid = snap.id
            email = normalize_email(data.get("email"))
            if not email:
                continue
            status = str(data.get("status") or "").lower()
            if status and status not in ("active", ""):
                continue
            if not notify_new and uid not in included_uids and email not in included_emails:
                continue
            org_id = data.get("organizationId")
            org_info = self._plan_type_for_org(org_id, org_cache) or {
                "planType": PlanType.BASIC.value,
                "orgName": "",
            }
            if not self._matches_campaign(
                config,
                plan_type=str(org_info.get("planType") or ""),
                org_name=org_info.get("orgName") or "",
            ):
                continue
            recipients.append(
                {
                    "userId": uid,
                    "email": email,
                    "firstName": data.get("firstName") or "",
                }
            )
        recipients.sort(key=lambda r: r["email"])
        return recipients


entitlement_service = EntitlementService()
