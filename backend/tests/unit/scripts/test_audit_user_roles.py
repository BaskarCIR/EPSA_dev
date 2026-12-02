"""audit_user_roles flags role and organization anomalies without changing anything (#202)."""
import csv

import pytest

from scripts.audit_user_roles import audit, classify, write_csv

ORGS = {
    "org-a": {"adminUserId": "owner", "orgAdmins": ["listed-admin"]},
}


@pytest.mark.parametrize("role", ["SuperAdmin", "SUPERADMIN", " superadmin", "superadmin "])
def test_case_variant_superadmin(role):
    assert "case_variant_superadmin" in classify("u1", {"role": role}, ORGS, set())


def test_real_superadmin_listed_for_confirmation():
    flags = classify("u1", {"role": "superadmin"}, ORGS, set())
    assert flags == ["superadmin"]


@pytest.mark.parametrize("role", ["owner", "OrgAdmin", "orgadmin", 3])
def test_unknown_role(role):
    assert classify("u1", {"role": role}, ORGS, set()) == ["unknown_role"]


@pytest.mark.parametrize("role", ["member", "default", None, ""])
def test_ordinary_users_have_no_flags(role):
    assert classify("u1", {"role": role, "organizationId": "org-a", "userId": "u1"}, ORGS, set()) == []


def test_elevated_without_auth_user():
    assert "elevated_without_auth" in classify("manual_x", {"role": "orgAdmin"}, ORGS, {"manual_x"})
    assert "manual_doc" in classify("manual_x", {"role": "member"}, ORGS, set())
    assert "elevated_without_auth" not in classify("u1", {"role": "member"}, ORGS, {"u1"})


@pytest.mark.parametrize("uid,flagged", [("owner", False), ("listed-admin", False), ("someone", True)])
def test_org_admin_not_recorded_on_org(uid, flagged):
    flags = classify(uid, {"role": "orgAdmin", "organizationId": "org-a"}, ORGS, set())
    assert ("org_admin_not_on_org" in flags) is flagged


def test_missing_org_and_uid_mismatch():
    flags = classify("u1", {"role": "member", "organizationId": "gone", "userId": "u2"}, ORGS, set())
    assert flags == ["missing_org", "uid_mismatch"]


def test_pending_org_admin_request_is_listed():
    data = {"role": "member", "orgAdminRequest": {"status": "pending"}}
    assert classify("u1", data, ORGS, set()) == ["org_admin_request"]


def test_audit_keeps_only_flagged_users_and_writes_csv(tmp_path):
    users = [("u1", {"role": "member"}), ("u2", {"role": "SuperAdmin", "email": "x@example.com"})]
    rows = audit(users, ORGS, set())
    assert [uid for uid, _data, _flags in rows] == ["u2"]

    path = tmp_path / "sub" / "audit.csv"
    write_csv(path, rows)
    with path.open(encoding="utf-8") as fh:
        lines = list(csv.reader(fh))
    assert lines[0][0] == "uid"
    assert lines[1][:3] == ["u2", "x@example.com", "'SuperAdmin'"]
    assert "case_variant_superadmin" in lines[1][5]
