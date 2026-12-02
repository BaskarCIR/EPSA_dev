"""Org billing access in stripe.py reads the caller's role by exact match only."""
import pytest
from fastapi import HTTPException

import app.api.v1.endpoints.stripe as endpoint_module
from tests.unit.api.authz.fake_firestore import FakeFirestore

ORG = {"orgAdmins": [], "adminUserId": "someone-else"}


@pytest.mark.parametrize(
    "role,org_id,allowed",
    [
        ("superadmin", "org-other", True),
        ("SuperAdmin", "org-other", False),
        ("SUPERADMIN", "org-other", False),
        ("orgAdmin", "org-1", True),
        ("org_admin", "org-1", True),
        ("admin", "org-1", True),
        ("orgAdmin", "org-other", False),
        ("OrgAdmin", "org-1", False),
        ("ORGADMIN", "org-1", False),
        ("member", "org-1", False),
    ],
)
def test_manage_billing_role(role, org_id, allowed):
    user = {"role": role, "organizationId": "org-1"}
    assert endpoint_module._user_can_manage_org_billing("uid-1", org_id, user, ORG) is allowed


def test_listed_org_admin_still_manages_billing_whatever_the_role():
    user = {"role": "member", "organizationId": "org-1"}
    assert endpoint_module._user_can_manage_org_billing("uid-1", "org-1", user, {"orgAdmins": ["uid-1"]})


@pytest.mark.parametrize("role,allowed", [("superadmin", True), ("SuperAdmin", False), ("Superadmin", False)])
def test_require_org_access_for_another_org(role, allowed):
    db = FakeFirestore()
    db.seed("users", "uid-1", {"role": role, "organizationId": "org-1"})
    if allowed:
        endpoint_module._require_org_access(db, "uid-1", "org-other")
    else:
        with pytest.raises(HTTPException) as exc:
            endpoint_module._require_org_access(db, "uid-1", "org-other")
        assert exc.value.status_code == 403
