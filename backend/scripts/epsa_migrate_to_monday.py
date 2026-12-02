"""
EPSA → Monday.com Migration Script
====================================
Migrates existing Firestore data into the 3 Monday.com EPSA boards.

Boards created:
  - EPSA Users          → 18412959376
  - EPSA Organizations  → 18412959380
  - EPSA Sales Pipeline → 18412959395

Usage:
  pip install firebase-admin requests python-dotenv
  python epsa_migrate_to_monday.py

.env file required:
  MONDAY_API_KEY=your_monday_api_token
  GOOGLE_APPLICATION_CREDENTIALS=path/to/serviceAccountKey.json
  # OR set FIREBASE_PROJECT_ID if using default credentials
"""

import os
import json
import time
import requests
from datetime import datetime, timezone
from dotenv import load_dotenv
import firebase_admin
from firebase_admin import credentials, firestore

load_dotenv()

# ─────────────────────────────────────────────
# CONFIG
# ─────────────────────────────────────────────
MONDAY_API_KEY   = os.getenv("MONDAY_API_KEY")
MONDAY_API_URL   = "https://api.monday.com/v2"

# Board IDs
BOARD_USERS      = 18412959376
BOARD_ORGS       = 18412959380
BOARD_PIPELINE   = 18412959395

# Column IDs — EPSA Users board
USER_COLS = {
    "first_name":        "text_mm3a5hq5",
    "last_name":         "text_mm3atwaz",
    "email":             "email_mm3attx2",
    "phone":             "phone_mm3af88h",
    "org_name":          "text_mm3a551j",
    "org_id":            "text_mm3abdff",
    "role":              "color_mm3ab882",
    "joined_date":       "date_mm3a31jr",
    "last_active":       "date_mm3avzpq",
}

# Column IDs — EPSA Organizations board
ORG_COLS = {
    "contact_email":     "email_mm3agy4m",
    "contact_phone":     "phone_mm3awk1n",
    "org_type":          "color_mm3a3r0w",
    "plan":              "color_mm3agvwh",
    "billing_status":    "color_mm3ak0wb",
    "is_trial":          "boolean_mm3aekc4",
    "reports_used":      "numeric_mm3atj86",
    "report_limit":      "numeric_mm3aj33",
    "member_limit":      "numeric_mm3a1jqx",
    "mrr_usd":           "numeric_mm3as6wt",
    "renewal_date":      "date_mm3axfge",
    "cancel_period_end": "boolean_mm3as1fj",
    "auto_renew":        "boolean_mm3agw1s",
    "stripe_sub_id":     "text_mm3a28r2",
    "org_id":            "text_mm3agpa1",
}

# CIR internal org ID — update this to your actual CIR org ID in Firestore
CIR_ORG_ID = "IjodGY4SLGS8oDbRclfR"

# ─────────────────────────────────────────────
# MONDAY.COM API HELPER
# ─────────────────────────────────────────────
def monday_request(query: str, variables: dict = None) -> dict:
    """Execute a Monday.com GraphQL query."""
    headers = {
        "Authorization": MONDAY_API_KEY,
        "Content-Type":  "application/json",
        "API-Version":   "2024-01",
    }
    payload = {"query": query}
    if variables:
        payload["variables"] = variables

    for attempt in range(3):
        resp = requests.post(MONDAY_API_URL, headers=headers, json=payload)
        if resp.status_code == 429:
            print("  ⚠ Rate limited — waiting 10s...")
            time.sleep(10)
            continue
        resp.raise_for_status()
        data = resp.json()
        if "errors" in data:
            raise Exception(f"Monday API error: {data['errors']}")
        return data
    raise Exception("Max retries exceeded")


def create_monday_item(board_id: int, group_id: str, item_name: str, col_values: dict) -> str:
    """Create an item in a Monday.com board, auto-creating status labels."""
    mutation = """
    mutation ($boardId: ID!, $groupId: String!, $itemName: String!, $colVals: JSON!) {
        create_item(
            board_id: $boardId,
            group_id: $groupId,
            item_name: $itemName,
            column_values: $colVals,
            create_labels_if_missing: true
        ) { id }
    }
    """
    variables = {
        "boardId":   str(board_id),
        "groupId":   group_id,
        "itemName":  item_name,
        "colVals":   json.dumps(col_values),
    }
    result = monday_request(mutation, variables)
    return result["data"]["create_item"]["id"]


# ─────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────
def ts_to_date(ts) -> str | None:
    """Convert Firestore timestamp or ISO string to YYYY-MM-DD."""
    if ts is None:
        return None
    try:
        if hasattr(ts, "strftime"):          # datetime object
            return ts.strftime("%Y-%m-%d")
        if hasattr(ts, "ToDatetime"):        # Firestore DatetimeWithNanoseconds
            return ts.ToDatetime().strftime("%Y-%m-%d")
        if isinstance(ts, str):
            return ts[:10]
    except Exception:
        pass
    return None


def price_to_mrr(price_cents: int, period: str) -> float:
    """Convert Stripe price in cents to monthly USD."""
    if not price_cents:
        return 0
    usd = price_cents / 100
    return round(usd / 12, 2) if period == "yearly" else round(usd, 2)


def determine_org_group(sub: dict, org_id: str) -> str:
    """Map subscription state to Monday.com group ID."""
    if org_id == CIR_ORG_ID:
        return "group_mm3amyz2"   # CIR Internal

    plan           = (sub.get("planType") or "basic").lower()
    is_trial       = sub.get("isTrial", False)
    billing_status = (sub.get("billingStatus") or "").lower()
    cancel_end     = sub.get("cancelAtPeriodEnd", False)

    if billing_status == "cancelled":
        return "group_mm3a4jra"   # Churned
    if cancel_end:
        return "group_mm3ahm14"   # ⚠️ Cancelling
    if is_trial:
        return "group_mm3atpyz"   # Trial Active
    if plan == "pro":
        return "group_mm3av03k"   # Pro Active
    if plan == "premium":
        return "group_mm3ah7dr"   # Premium Active
    if plan == "enterprise":
        return "group_mm3aq2e5"   # Enterprise
    return "group_mm3ar3gs"       # Basic Free


def determine_user_group(user: dict, org_id: str) -> str:
    """Map user state to Monday.com group ID."""
    if org_id == CIR_ORG_ID:
        return "group_mm3aw2v5"   # CIR Internal

    last_active = user.get("lastActive")
    if last_active is None:
        return "group_mm3ac4z6"   # Pending / Never Logged In

    try:
        if hasattr(last_active, "ToDatetime"):
            la_dt = last_active.ToDatetime().replace(tzinfo=timezone.utc)
        elif isinstance(last_active, str):
            la_dt = datetime.fromisoformat(last_active.replace("Z", "+00:00"))
        else:
            la_dt = last_active.replace(tzinfo=timezone.utc)

        days_ago = (datetime.now(timezone.utc) - la_dt).days
        if days_ago <= 30:
            return "group_mm3avbdy"   # Active
        return "group_mm3aechx"       # Inactive (30d+)
    except Exception:
        return "group_mm3ac4z6"       # Pending (fallback)


# ─────────────────────────────────────────────
# MIGRATION: ORGANIZATIONS
# ─────────────────────────────────────────────
def migrate_organizations(db) -> dict:
    """
    Migrate all orgs + subscriptions to EPSA Organizations board.
    Returns a map of { orgId: orgName } for use in user migration.
    """
    print("\n📋 Migrating Organizations...")
    orgs     = db.collection("organizations").stream()
    org_map  = {}
    success  = 0
    errors   = 0

    for org_doc in orgs:
        org = org_doc.to_dict()
        org_id   = org_doc.id
        org_name = org.get("name") or org_id
        org_map[org_id] = org_name

        # Fetch subscription
        sub = {}
        sub_id = org.get("subscriptionId")
        if sub_id:
            sub_doc = db.collection("subscriptions").document(sub_id).get()
            if sub_doc.exists:
                sub = sub_doc.to_dict()

        plan_type      = (sub.get("planType") or "basic").capitalize()
        billing_status = (sub.get("billingStatus") or "active").capitalize()
        period         = sub.get("period", "yearly")
        price_cents    = sub.get("price", 0)
        mrr            = price_to_mrr(price_cents, period)
        renewal_date   = ts_to_date(sub.get("currentPeriodEnd"))
        group_id       = determine_org_group(sub, org_id)
        org_type       = "CIR Internal" if org_id == CIR_ORG_ID else "External"

        col_values = {
            ORG_COLS["contact_email"]:     {"email": org.get("contactEmail", ""), "text": org.get("contactEmail", "")},
            ORG_COLS["contact_phone"]:     {"phone": org.get("contactPhone", ""), "countryShortName": "US"},
            ORG_COLS["org_type"]:          {"label": org_type},
            ORG_COLS["plan"]:              {"label": plan_type},
            ORG_COLS["billing_status"]:    {"label": billing_status},
            ORG_COLS["is_trial"]:          {"checked": "true" if sub.get("isTrial") else "false"},
            ORG_COLS["reports_used"]:      sub.get("usedReportLimit", 0),
            ORG_COLS["report_limit"]:      sub.get("totalReportLimit", 0),
            ORG_COLS["member_limit"]:      sub.get("memberLimit", 0),
            ORG_COLS["mrr_usd"]:           mrr,
            ORG_COLS["cancel_period_end"]: {"checked": "true" if sub.get("cancelAtPeriodEnd") else "false"},
            ORG_COLS["auto_renew"]:        {"checked": "true" if sub.get("isAutoRenew") else "false"},
            ORG_COLS["stripe_sub_id"]:     sub.get("stripeSubscriptionId", ""),
            ORG_COLS["org_id"]:            org_id,
        }

        if renewal_date:
            col_values[ORG_COLS["renewal_date"]] = {"date": renewal_date}

        try:
            item_id = create_monday_item(BOARD_ORGS, group_id, org_name, col_values)
            print(f"  ✓ {org_name} → group: {group_id} (item: {item_id})")
            success += 1
            time.sleep(0.3)   # respect rate limits
        except Exception as e:
            print(f"  ✗ {org_name} → ERROR: {e}")
            errors += 1

    print(f"\n  Organizations done: {success} ✓  {errors} ✗")
    return org_map


# ─────────────────────────────────────────────
# MIGRATION: USERS
# ─────────────────────────────────────────────
def migrate_users(db, org_map: dict):
    """Migrate all users to EPSA Users board."""
    print("\n👤 Migrating Users...")
    users   = db.collection("users").stream()
    success = 0
    errors  = 0

    for user_doc in users:
        user     = user_doc.to_dict()
        org_id   = user.get("organizationId", "")
        org_name = user.get("organizationName") or org_map.get(org_id, "")
        full_name = f"{user.get('firstName', '')} {user.get('lastName', '')}".strip() or user.get("email", "unknown")
        group_id  = determine_user_group(user, org_id)

        joined_date  = ts_to_date(user.get("createdAt"))
        last_active  = ts_to_date(user.get("lastActive"))

        col_values = {
            USER_COLS["first_name"]: user.get("firstName", ""),
            USER_COLS["last_name"]:  user.get("lastName", ""),
            USER_COLS["email"]:      {"email": user.get("email", ""), "text": user.get("email", "")},
            USER_COLS["phone"]:      {"phone": user.get("phoneNumber", ""), "countryShortName": "US"},
            USER_COLS["org_name"]:   org_name,
            USER_COLS["org_id"]:     org_id,
            USER_COLS["role"]:       {"label": (user.get("role") or "member").capitalize()},
        }

        if joined_date:
            col_values[USER_COLS["joined_date"]] = {"date": joined_date}
        if last_active:
            col_values[USER_COLS["last_active"]] = {"date": last_active}

        try:
            item_id = create_monday_item(BOARD_USERS, group_id, full_name, col_values)
            print(f"  ✓ {full_name} ({org_name}) → item: {item_id}")
            success += 1
            time.sleep(0.3)
        except Exception as e:
            print(f"  ✗ {full_name} → ERROR: {e}")
            errors += 1

    print(f"\n  Users done: {success} ✓  {errors} ✗")


# ─────────────────────────────────────────────
# MAIN
# ─────────────────────────────────────────────
def main():
    print("=" * 50)
    print("EPSA → Monday.com Migration")
    print("=" * 50)

    # Validate config
    if not MONDAY_API_KEY:
        raise EnvironmentError("MONDAY_API_KEY not set in .env")
    if CIR_ORG_ID == "IjodGY4SLGS8oDbRclfR":
        print("⚠ Warning: CIR_ORG_ID not set — CIR org will be treated as External")

    # Init Firebase
    cred_path = "C:/Users/rajnish/KrRajnish/EPSA_Dev/EPSA-Backend/credentials/firebase-admin.json"
    if cred_path:
        cred = credentials.Certificate(cred_path)
        firebase_admin.initialize_app(cred)
    else:
        firebase_admin.initialize_app()

    db = firestore.client()
    print("✓ Firebase connected")

    # Run migration
    org_map = migrate_organizations(db)
    migrate_users(db, org_map)

    print("\n" + "=" * 50)
    print("✅ Migration complete!")
    print("=" * 50)
    print("\nNext steps:")
    print("  1. Delete the 'Group Title' default group manually in Monday.com")
    print("  2. Verify status labels look correct (Org Type, Plan, Billing Status)")
    print("  3. Run this script again whenever you need a full re-sync")
    print("  4. Set up the real-time webhook sync for ongoing updates")


if __name__ == "__main__":
    main()

