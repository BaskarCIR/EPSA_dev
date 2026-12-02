"""
EPSA Monday.com Sync Script  — v3 (single file, does everything)
=================================================================
Run this whenever you want Monday.com to reflect current state.

What it does:
  1. PostHog  → fetch $last_seen per user (distinct_id = email)
  2. Firestore users → update lastActive from PostHog
  3. Monday Users board:
       - New user registered?   → CREATE item
       - Existing user?         → UPDATE lastActive + move to correct group
  4. Firestore orgs + subscriptions → read latest plan/billing data
  5. Monday Orgs board:
       - New org registered?    → CREATE item
       - Existing org?          → UPDATE subscription columns + move to correct group

Safe to re-run anytime — no duplicates, no data loss.

Usage:
  python epsa_monday_sync.py                # full sync
  python epsa_monday_sync.py --users-only   # only users + PostHog
  python epsa_monday_sync.py --orgs-only    # only orgs + subscriptions
  python epsa_monday_sync.py --dry-run      # preview without writing anything

.env file required:
  MONDAY_API_KEY=your_monday_token
  POSTHOG_API_KEY=your_posthog_personal_api_key
  POSTHOG_PROJECT_ID=286641                        (optional, this is the default)
  POSTHOG_HOST=https://app.posthog.com             (optional, this is the default)
  GOOGLE_APPLICATION_CREDENTIALS=path/to/serviceAccountKey.json
"""

import os
import sys
import json
import time
import argparse
import requests
from datetime import datetime, timezone
from dotenv import load_dotenv
import firebase_admin
from firebase_admin import credentials, firestore

load_dotenv()

# ─────────────────────────────────────────────
# CONFIG
# ─────────────────────────────────────────────
MONDAY_API_KEY     = os.getenv("MONDAY_API_KEY")
MONDAY_API_URL     = "https://api.monday.com/v2"

POSTHOG_API_KEY    = os.getenv("POSTHOG_API_KEY")
POSTHOG_PROJECT_ID = os.getenv("POSTHOG_PROJECT_ID", "286641")
POSTHOG_HOST       = os.getenv("POSTHOG_HOST", "https://app.posthog.com")

CIR_ORG_ID         = "IjodGY4SLGS8oDbRclfR"

# Board IDs
BOARD_USERS = 18412959376
BOARD_ORGS  = 18412959380

# ── Users board column IDs ──
USER_COLS = {
    "first_name":  "text_mm3a5hq5",
    "last_name":   "text_mm3atwaz",
    "email":       "email_mm3attx2",
    "phone":       "phone_mm3af88h",
    "org_name":    "text_mm3a551j",
    "org_id":      "text_mm3abdff",
    "role":        "color_mm3ab882",
    "joined_date": "date_mm3a31jr",
    "last_active": "date_mm3avzpq",
}

# ── Users board group IDs ──
USER_GROUPS = {
    "cir_internal": "group_mm3aw2v5",
    "active":       "group_mm3avbdy",
    "inactive":     "group_mm3aechx",
    "pending":      "group_mm3ac4z6",
}

# ── Orgs board column IDs ──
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

# ── Orgs board group IDs ──
ORG_GROUPS = {
    "enterprise": "group_mm3aq2e5",
    "premium":    "group_mm3ah7dr",
    "pro":        "group_mm3av03k",
    "basic":      "group_mm3ar3gs",
    "trial":      "group_mm3atpyz",
    "churned":    "group_mm3a4jra",
}

DRY_RUN = False


# ─────────────────────────────────────────────
# POSTHOG
# ─────────────────────────────────────────────
def posthog_get(path: str, params: dict = None) -> dict:
    resp = requests.get(
        f"{POSTHOG_HOST}/api/projects/{POSTHOG_PROJECT_ID}{path}",
        headers={"Authorization": f"Bearer {POSTHOG_API_KEY}"},
        params=params or {},
        timeout=30,
    )
    resp.raise_for_status()
    return resp.json()


def fetch_posthog_last_seen() -> dict:
    """
    Returns { email_lowercase: last_seen_datetime }
    Uses PostHog $last_seen property per person.
    """
    print("\n🔍 Fetching last seen from PostHog...")
    result = {}
    path   = "/persons/"
    params = {"limit": 100}

    while path:
        data    = posthog_get(path, params)
        persons = data.get("results", [])

        for person in persons:
            props      = person.get("properties", {})
            last_seen  = (
                person.get("last_seen_at")              # ← top level field ✅
                or props.get("$last_seen")              # ← fallback just in case
            )
            email = next(
                (d.lower() for d in person.get("distinct_ids", []) if "@" in d),
                None
            )
            if email and last_seen:
                try:
                    dt = datetime.fromisoformat(last_seen.replace("Z", "+00:00"))
                    result[email] = dt
                except Exception:
                    pass

        next_link = data.get("next")
        if next_link:
            path   = next_link.replace(f"{POSTHOG_HOST}/api/projects/{POSTHOG_PROJECT_ID}", "")
            params = {}
        else:
            path = None
        time.sleep(0.2)

    print(f"  → {len(result)} persons found in PostHog")
    return result


# ─────────────────────────────────────────────
# MONDAY.COM API
# ─────────────────────────────────────────────
def monday_request(query: str, variables: dict = None) -> dict:
    headers = {
        "Authorization": MONDAY_API_KEY,
        "Content-Type":  "application/json",
        "API-Version":   "2024-01",
    }
    for attempt in range(3):
        resp = requests.post(
            MONDAY_API_URL,
            headers=headers,
            json={"query": query, **({"variables": variables} if variables else {})},
            timeout=30,
        )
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


def fetch_monday_items(board_id: int, id_col: str) -> dict:
    """
    Returns { lookup_key: { id, group_id } } for all items on a board.
    lookup_key = value in id_col (email for users, org_id for orgs).
    """
    lookup = {}
    cursor = None
    print(f"  → Scanning Monday board {board_id}...")

    while True:
        if cursor:
            query = """
            query ($boardId: ID!, $cursor: String!, $colId: String!) {
                boards(ids: [$boardId]) {
                    items_page(limit: 100, cursor: $cursor) {
                        cursor
                        items { id group { id } column_values(ids: [$colId]) { text } }
                    }
                }
            }
            """
            variables = {"boardId": str(board_id), "cursor": cursor, "colId": id_col}
        else:
            query = """
            query ($boardId: ID!, $colId: String!) {
                boards(ids: [$boardId]) {
                    items_page(limit: 100) {
                        cursor
                        items { id group { id } column_values(ids: [$colId]) { text } }
                    }
                }
            }
            """
            variables = {"boardId": str(board_id), "colId": id_col}

        result = monday_request(query, variables)
        page   = result["data"]["boards"][0]["items_page"]
        cursor = page.get("cursor")

        for item in page["items"]:
            key = (item["column_values"][0]["text"] if item["column_values"] else "").strip()
            if key:
                lookup[key] = {"id": item["id"], "group_id": item["group"]["id"]}

        if not cursor or not page["items"]:
            break
        time.sleep(0.2)

    print(f"  → {len(lookup)} existing items found")
    return lookup


def create_monday_item(board_id: int, group_id: str, name: str, col_values: dict) -> str:
    if DRY_RUN:
        return "dry-run"
    mutation = """
    mutation ($boardId: ID!, $groupId: String!, $name: String!, $cols: JSON!) {
        create_item(
            board_id: $boardId,
            group_id: $groupId,
            item_name: $name,
            column_values: $cols,
            create_labels_if_missing: true
        ) { id }
    }
    """
    result = monday_request(mutation, {
        "boardId": str(board_id),
        "groupId": group_id,
        "name":    name,
        "cols":    json.dumps(col_values),
    })
    return result["data"]["create_item"]["id"]


def update_monday_item(board_id: int, item_id: str, col_values: dict):
    if DRY_RUN:
        return
    mutation = """
    mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
        change_multiple_column_values(
            board_id: $boardId,
            item_id: $itemId,
            column_values: $cols,
            create_labels_if_missing: true
        ) { id }
    }
    """
    monday_request(mutation, {
        "boardId": str(board_id),
        "itemId":  str(item_id),
        "cols":    json.dumps(col_values),
    })


def move_monday_item(item_id: str, group_id: str):
    if DRY_RUN:
        return
    monday_request(
        "mutation ($itemId: ID!, $groupId: String!) { move_item_to_group(item_id: $itemId, group_id: $groupId) { id } }",
        {"itemId": str(item_id), "groupId": group_id},
    )


# ─────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────
def ts_to_date(ts) -> str | None:
    if ts is None:
        return None
    try:
        if hasattr(ts, "strftime"):
            return ts.strftime("%Y-%m-%d")
        if hasattr(ts, "ToDatetime"):
            return ts.ToDatetime().strftime("%Y-%m-%d")
        if isinstance(ts, str):
            return ts[:10]
    except Exception:
        pass
    return None


def ts_to_dt(ts) -> datetime | None:
    if ts is None:
        return None
    try:
        if hasattr(ts, "ToDatetime"):
            return ts.ToDatetime().replace(tzinfo=timezone.utc)
        if hasattr(ts, "tzinfo"):
            return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
        if isinstance(ts, str):
            return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except Exception:
        pass
    return None


def price_to_mrr(price_cents: int, period: str) -> float:
    if not price_cents:
        return 0
    usd = price_cents / 100
    return round(usd / 12, 2) if period == "yearly" else round(usd, 2)


def user_group(last_active_dt: datetime | None, org_id: str) -> str:
    if org_id == CIR_ORG_ID:
        return USER_GROUPS["cir_internal"]
    if last_active_dt is None:
        return USER_GROUPS["pending"]
    days = (datetime.now(timezone.utc) - last_active_dt).days
    return USER_GROUPS["active"] if days <= 30 else USER_GROUPS["inactive"]


def org_group(sub: dict, org_id: str) -> str:
    if org_id == CIR_ORG_ID:
        return ORG_GROUPS["enterprise"]
    plan   = (sub.get("planType") or "basic").lower()
    status = (sub.get("billingStatus") or "").lower()
    if status == "cancelled":
        return ORG_GROUPS["churned"]
    if sub.get("isTrial"):
        return ORG_GROUPS["trial"]
    return ORG_GROUPS.get(plan, ORG_GROUPS["basic"])


# ─────────────────────────────────────────────
# SYNC USERS  (create new + update existing)
# ─────────────────────────────────────────────
def sync_users(db, posthog_map: dict):
    print("\n👤 Syncing Users...")

    monday_users = fetch_monday_items(BOARD_USERS, USER_COLS["email"])
    users        = list(db.collection("users").stream())

    created = updated = moved = firestore_upd = skipped = errors = 0

    for user_doc in users:
        user     = user_doc.to_dict()
        uid      = user_doc.id
        email    = (user.get("email") or "").lower().strip()
        org_id   = user.get("organizationId", "")
        org_name = user.get("organizationName", "")

        if not email:
            skipped += 1
            continue

        # ── Determine lastActive ──
        posthog_dt        = posthog_map.get(email)
        firestore_dt      = ts_to_dt(user.get("lastActive"))
        last_active_dt    = posthog_dt or firestore_dt
        last_active_str   = last_active_dt.strftime("%Y-%m-%d") if last_active_dt else None

        # ── Update Firestore if PostHog has newer date ──
        if posthog_dt and posthog_dt != firestore_dt:
            if not DRY_RUN:
                db.collection("users").document(uid).update({"lastActive": posthog_dt})
            firestore_upd += 1

        # ── Build Monday column values ──
        joined_date = ts_to_date(user.get("createdAt"))
        full_name   = f"{user.get('firstName','').strip()} {user.get('lastName','').strip()}".strip() or email

        col_values = {
            USER_COLS["first_name"]: user.get("firstName", ""),
            USER_COLS["last_name"]:  user.get("lastName", ""),
            USER_COLS["email"]:      {"email": email, "text": email},
            USER_COLS["phone"]:      user.get("phoneNumber", ""),
            USER_COLS["org_name"]:   org_name,
            USER_COLS["org_id"]:     org_id,
            USER_COLS["role"]:       {"label": (user.get("role") or "member").capitalize()},
        }
        if joined_date:
            col_values[USER_COLS["joined_date"]] = {"date": joined_date}
        if last_active_str:
            col_values[USER_COLS["last_active"]] = {"date": last_active_str}

        correct_grp = user_group(last_active_dt, org_id)

        try:
            existing = monday_users.get(email)

            if existing:
                # ── UPDATE existing item ──
                update_monday_item(BOARD_USERS, existing["id"], col_values)
                updated += 1

                if existing["group_id"] != correct_grp:
                    move_monday_item(existing["id"], correct_grp)
                    moved += 1
                    print(f"  ↪ Moved {email} → {correct_grp}")
            else:
                # ── CREATE new item ──
                item_id = create_monday_item(BOARD_USERS, correct_grp, full_name, col_values)
                monday_users[email] = {"id": item_id, "group_id": correct_grp}
                created += 1
                print(f"  ✓ Created {full_name} ({org_name})")

            time.sleep(0.2)

        except Exception as e:
            print(f"  ✗ {email} → ERROR: {e}")
            errors += 1

    print(f"\n  Users — created: {created}  updated: {updated}  moved: {moved}  Firestore upd: {firestore_upd}  errors: {errors}")


# ─────────────────────────────────────────────
# SYNC ORGS  (create new + update existing)
# ─────────────────────────────────────────────
def sync_orgs(db):
    print("\n📋 Syncing Organizations...")

    monday_orgs = fetch_monday_items(BOARD_ORGS, ORG_COLS["org_id"])
    orgs        = list(db.collection("organizations").stream())

    created = updated = moved = skipped = errors = 0

    for org_doc in orgs:
        org      = org_doc.to_dict()
        org_id   = org_doc.id
        org_name = org.get("name") or org_id

        # ── Fetch latest subscription ──
        sub    = {}
        sub_id = org.get("subscriptionId")
        if sub_id:
            sub_doc = db.collection("subscriptions").document(sub_id).get()
            if sub_doc.exists:
                sub = sub_doc.to_dict()

        plan_type      = (sub.get("planType") or "basic").capitalize()
        billing_status = (sub.get("billingStatus") or "active").capitalize()
        mrr            = price_to_mrr(sub.get("price", 0), sub.get("period", "yearly"))
        renewal_date   = ts_to_date(sub.get("currentPeriodEnd"))
        correct_grp    = org_group(sub, org_id)
        org_type       = "CIR Internal" if org_id == CIR_ORG_ID else "External"

        col_values = {
            ORG_COLS["contact_email"]:     {"email": org.get("contactEmail", ""), "text": org.get("contactEmail", "")},
            ORG_COLS["contact_phone"]:     org.get("contactPhone", ""),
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
            existing = monday_orgs.get(org_id)

            if existing:
                # ── UPDATE existing item ──
                update_monday_item(BOARD_ORGS, existing["id"], col_values)
                updated += 1

                if existing["group_id"] != correct_grp:
                    move_monday_item(existing["id"], correct_grp)
                    moved += 1
                    print(f"  ↪ Moved {org_name} → {correct_grp}")
            else:
                # ── CREATE new item ──
                item_id = create_monday_item(BOARD_ORGS, correct_grp, org_name, col_values)
                monday_orgs[org_id] = {"id": item_id, "group_id": correct_grp}
                created += 1
                print(f"  ✓ Created {org_name}")

            time.sleep(0.3)

        except Exception as e:
            print(f"  ✗ {org_name} → ERROR: {e}")
            errors += 1

    print(f"\n  Orgs — created: {created}  updated: {updated}  moved: {moved}  errors: {errors}")


# ─────────────────────────────────────────────
# MAIN
# ─────────────────────────────────────────────
def main():
    global DRY_RUN

    parser = argparse.ArgumentParser(description="EPSA full sync")
    parser.add_argument("--users-only", action="store_true")
    parser.add_argument("--orgs-only",  action="store_true")
    parser.add_argument("--dry-run",    action="store_true")
    args   = parser.parse_args()
    DRY_RUN = args.dry_run

    print("=" * 55)
    print("EPSA Sync  —  PostHog + Firebase + Monday.com")
    if DRY_RUN:
        print("⚠  DRY RUN — no writes will happen")
    print("=" * 55)

    # Validate env vars
    missing = [k for k in ["MONDAY_API_KEY", "POSTHOG_API_KEY"] if not os.getenv(k)]
    if missing:
        raise EnvironmentError(f"Missing .env vars: {', '.join(missing)}")

    # Init Firebase
    cred_path = "C:/Users/rajnish/KrRajnish/EPSA_Dev/EPSA-Backend/credentials/firebase-admin.json"
    firebase_admin.initialize_app(
        credentials.Certificate(cred_path) if cred_path else None
    )
    db = firestore.client()
    print("✓ Firebase connected")

    run_users = not args.orgs_only
    run_orgs  = not args.users_only

    # Fetch PostHog once (only needed for users)
    posthog_map = fetch_posthog_last_seen() if run_users else {}

    if run_users:
        sync_users(db, posthog_map)

    if run_orgs:
        sync_orgs(db)

    print("\n" + "=" * 55)
    print("✅ Sync complete")
    print("=" * 55)
    print()
    print("Usage:")
    print("  python epsa_monday_sync.py               → full sync")
    print("  python epsa_monday_sync.py --users-only  → users only")
    print("  python epsa_monday_sync.py --orgs-only   → orgs only")
    print("  python epsa_monday_sync.py --dry-run     → preview only")


if __name__ == "__main__":
    main()
