"""POST /stripe/activate-basic only sets up the caller's own new organization.

The caller of an organization this call creates (or one they created earlier
that has no plan yet) becomes a member of it with a pending org-admin request;
only a superadmin grants orgAdmin. The route must not change anyone else's role
or status: not an existing member's, a superadmin's, or a deactivated account's.
"""
import sys

import pytest
from fastapi import HTTPException

import app.api.v1.endpoints.stripe as endpoint_module
from app.models.user import User
from tests.unit.api.authz.fake_firestore import FakeFirestore


@pytest.fixture
def db(monkeypatch):
    fake = FakeFirestore()
    monkeypatch.setattr(sys.modules["firebase_admin"].firestore, "client", lambda: fake)
    return fake


def _seed_user(db, uid="uid-1", **fields):
    data = {"userId": uid, "email": f"{uid}@example.com", "firstName": "Pat", "lastName": "Lee",
            "role": "default", "status": "active", "organizationName": "", **fields}
    db.seed("users", uid, data)
    return data


def _seed_org(db, org_id="org-1", admin="uid-owner", subscription_id="sub-1"):
    org = {"name": "Acme", "adminUserId": admin, "status": "active"}
    if subscription_id:
        org["subscriptionId"] = subscription_id
        db.seed("subscriptions", subscription_id, {"organizationId": org_id, "planType": "pro"})
    db.seed("organizations", org_id, org)


async def _activate(uid="uid-1", **user_fields):
    user = User(userId=uid, email=f"{uid}@example.com", firstName="Pat", lastName="Lee",
                isActive=True, email_verified=True, **user_fields)
    return await endpoint_module.activate_basic_plan(current_user=user)


async def test_new_user_gets_own_org_basic_plan_and_requests_org_admin(db):
    _seed_user(db)

    result = await _activate()

    org_id = result["organizationId"]
    assert db.store["organizations"][org_id]["adminUserId"] == "uid-1"
    assert db.store["subscriptions"][result["subscriptionId"]]["planType"] == "basic"
    user = db.store["users"]["uid-1"]
    assert (user["organizationId"], user["role"], user["status"]) == (org_id, "member", "active")
    assert user["orgAdminRequest"]["status"] == "pending"
    assert user["orgAdminRequest"]["organizationId"] == org_id
    assert result["orgAdminRequest"] == "pending"


async def test_creator_finishes_setup_of_own_org_without_a_plan(db):
    _seed_org(db, admin="uid-1", subscription_id=None)
    _seed_user(db, organizationId="org-1", role="default")

    result = await _activate()

    assert result["organizationId"] == "org-1"
    assert db.store["organizations"]["org-1"]["subscriptionId"] == result["subscriptionId"]
    user = db.store["users"]["uid-1"]
    assert user["role"] == "member"
    assert user["orgAdminRequest"]["status"] == "pending"


@pytest.mark.parametrize("status", ["active", "pending"])
async def test_member_of_org_with_a_plan_is_refused_and_unchanged(db, status):
    _seed_org(db)
    before = _seed_user(db, organizationId="org-1", role="member", status=status)

    with pytest.raises(HTTPException) as exc:
        await _activate()

    assert exc.value.status_code == 409
    assert db.store["users"]["uid-1"] == before
    assert db.writes == []


async def test_owner_of_org_with_a_plan_is_refused_and_unchanged(db):
    _seed_org(db, admin="uid-1")
    before = _seed_user(db, organizationId="org-1", role="orgAdmin")

    with pytest.raises(HTTPException) as exc:
        await _activate()

    assert exc.value.status_code == 409
    assert db.store["users"]["uid-1"] == before
    assert db.writes == []


async def test_member_of_org_without_a_plan_cannot_set_it_up(db):
    _seed_org(db, subscription_id=None)
    _seed_user(db, organizationId="org-1", role="member")

    with pytest.raises(HTTPException) as exc:
        await _activate()

    assert exc.value.status_code == 409
    assert db.writes == []
    assert "subscriptionId" not in db.store["organizations"]["org-1"]


@pytest.mark.parametrize("role", ["superadmin", "orgAdmin"])
async def test_superadmin_and_org_admin_keep_role_without_a_request(db, role):
    _seed_user(db, role=role)

    result = await _activate()

    user = db.store["users"]["uid-1"]
    assert user["role"] == role
    assert user["organizationId"] == result["organizationId"]
    assert "orgAdminRequest" not in user
    assert result["orgAdminRequest"] is None


@pytest.mark.parametrize("status", ["inactive", "suspended"])
async def test_deactivated_account_is_refused(db, status):
    _seed_user(db, status=status)

    with pytest.raises(HTTPException) as exc:
        await _activate()

    assert exc.value.status_code == 403
    assert db.writes == []
    assert db.store["users"]["uid-1"]["status"] == status
