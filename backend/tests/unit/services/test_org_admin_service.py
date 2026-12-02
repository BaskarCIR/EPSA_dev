from app.services.org_admin_service import (
    build_join_request_recipients,
    merge_org_admin_user_ids,
    normalize_user_role,
)


def test_normalize_user_role_handles_aliases():
    assert normalize_user_role("orgAdmin") == "orgadmin"
    assert normalize_user_role("org_admin") == "orgadmin"
    assert normalize_user_role("superadmin") == "superadmin"


def test_merge_includes_org_member_with_orgadmin_role():
    org_id = "prod-id"
    org_data = {"orgAdmins": [], "name": "Cleantech Industry Resources"}
    members = [
        ("admin-uid", {"organizationId": org_id, "role": "orgAdmin", "email": "admin@cleantechir.com"}),
        ("member-uid", {"organizationId": org_id, "role": "default", "email": "user@cleantechir.com"}),
    ]
    ids = merge_org_admin_user_ids(org_id=org_id, org_data=org_data, org_member_users=members)
    assert ids == ["admin-uid"]


def test_merge_excludes_superadmin_org_member():
    org_id = "prod-id"
    org_data = {"orgAdmins": []}
    members = [
        ("super-uid", {"organizationId": org_id, "role": "superadmin", "email": "super@epsa.app"}),
    ]
    ids = merge_org_admin_user_ids(org_id=org_id, org_data=org_data, org_member_users=members)
    assert ids == []


def test_build_recipients_org_admins_only(monkeypatch):
    monkeypatch.setattr(
        "app.services.org_admin_service.resolve_org_admin_emails",
        lambda db, org_id, org_data: ["orgadmin@cleantechir.com"],
    )

    recipients = build_join_request_recipients(db=None, org_id="x", org_data={})
    assert recipients == ["orgadmin@cleantechir.com"]
