"""
Audit Firestore user documents for role and organization anomalies (issue #202).

Read-only: it changes nothing. It lists users/{uid} documents that need a person
to look at them before any clean-up:

  case_variant_superadmin   role is a case/space variant of "superadmin"
                            (e.g. "SuperAdmin"): the escalation in #202
  unknown_role              role is not one of the stored values the app uses
  superadmin                every real superadmin, to confirm by name
  elevated_without_auth     orgAdmin/admin/superadmin doc with no Firebase Auth user
  manual_doc                document id starts with "manual_"
  org_admin_not_on_org      orgAdmin who is neither the org's adminUserId nor in
                            its orgAdmins list (promoted in the browser: review)
  missing_org               organizationId points at no organization document
  uid_mismatch              the userId field differs from the document id
  org_admin_request         a pending org-admin request (information only)

The detail (uid, email, role, org, flags) goes to a CSV under the repo's
gitignored .cursor/ folder; the terminal shows counts only.

Usage (from backend/):
    python -m scripts.audit_user_roles
    python -m scripts.audit_user_roles --out ../.cursor/security/user-audit.csv
"""
import argparse
import csv
import os
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

STORED_ROLES = {"superadmin", "orgAdmin", "org_admin", "admin", "member", "default"}
ADMIN_ROLES = {"orgAdmin", "org_admin", "admin"}
ELEVATED_ROLES = ADMIN_ROLES | {"superadmin"}
FLAGS = (
    "case_variant_superadmin", "unknown_role", "superadmin", "elevated_without_auth", "manual_doc",
    "org_admin_not_on_org", "missing_org", "uid_mismatch", "org_admin_request",
)


def classify(uid: str, data: dict, orgs: dict, auth_missing: set) -> list:
    """Flags for one users/{uid} document. `orgs` maps org id -> org data."""
    flags = []
    role = data.get("role")
    if isinstance(role, str) and role != "superadmin" and role.strip().lower() == "superadmin":
        flags.append("case_variant_superadmin")
    elif role not in STORED_ROLES and role not in (None, ""):
        flags.append("unknown_role")
    if role == "superadmin":
        flags.append("superadmin")
    elevated = role in ELEVATED_ROLES or "case_variant_superadmin" in flags
    if elevated and uid in auth_missing:
        flags.append("elevated_without_auth")
    if uid.startswith("manual_"):
        flags.append("manual_doc")
    org_id = data.get("organizationId") or ""
    if org_id:
        org = orgs.get(org_id)
        if org is None:
            flags.append("missing_org")
        elif role in ADMIN_ROLES and uid != org.get("adminUserId") and uid not in (org.get("orgAdmins") or []):
            flags.append("org_admin_not_on_org")
    if data.get("userId") and data.get("userId") != uid:
        flags.append("uid_mismatch")
    request = data.get("orgAdminRequest")
    if isinstance(request, dict) and request.get("status") == "pending":
        flags.append("org_admin_request")
    return flags


def audit(users, orgs: dict, auth_missing: set) -> list:
    """[(uid, data, flags)] for every user document that has at least one flag."""
    rows = []
    for uid, data in users:
        flags = classify(uid, data, orgs, auth_missing)
        if flags:
            rows.append((uid, data, flags))
    return rows


def missing_auth_users(uids) -> set:
    """Document ids with no Firebase Auth account (looked up 100 at a time)."""
    from firebase_admin import auth

    uids = list(uids)
    missing = set()
    for start in range(0, len(uids), 100):
        batch = uids[start:start + 100]
        result = auth.get_users([auth.UidIdentifier(uid) for uid in batch])
        missing.update(identifier.uid for identifier in result.not_found)
    return missing


def write_csv(path: Path, rows) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        out = csv.writer(fh)
        out.writerow(["uid", "email", "role", "status", "organizationId", "flags"])
        for uid, data, flags in rows:
            out.writerow([uid, data.get("email") or "", repr(data.get("role")), data.get("status") or "",
                          data.get("organizationId") or "", " ".join(flags)])


def _init_firestore():
    import firebase_admin
    from dotenv import load_dotenv
    from firebase_admin import credentials, firestore, initialize_app

    load_dotenv()
    from app.core.config import settings

    try:
        firebase_admin.get_app()
    except ValueError:
        path = settings.FIREBASE_CREDENTIALS_PATH
        if not path or not os.path.exists(path):
            raise SystemExit("FIREBASE_CREDENTIALS_PATH must point to the Firebase service account JSON.")
        initialize_app(credentials.Certificate(path))
    return firestore.client()


def main(argv=None) -> int:
    default_out = Path(__file__).resolve().parents[2] / ".cursor" / "security" / f"user-audit-{date.today():%Y%m%d}.csv"
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=default_out, help=f"CSV path (default: {default_out})")
    args = parser.parse_args(argv)

    db = _init_firestore()
    users = [(snap.id, snap.to_dict() or {}) for snap in db.collection("users").stream()]
    orgs = {snap.id: snap.to_dict() or {} for snap in db.collection("organizations").stream()}
    elevated = [uid for uid, data in users if data.get("role") in ELEVATED_ROLES
                or (isinstance(data.get("role"), str) and data["role"].strip().lower() == "superadmin")]
    rows = audit(users, orgs, missing_auth_users(elevated))

    write_csv(args.out, rows)
    print(f"Scanned {len(users)} user and {len(orgs)} organization documents. Nothing was changed.")
    for flag in FLAGS:
        count = sum(1 for _uid, _data, flags in rows if flag in flags)
        print(f"  {flag:<26} {count}")
    print(f"Details: {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
