from app.services.entitlement_service import EntitlementService, NOTICE_ID, MAX_OMISSIONS
from tests.unit.services.fake_firestore import FakeFirestore


def _seed_basic_user(db: FakeFirestore, *, user_id="u1", email="basic@example.com", plan="basic"):
    db.collection("users").document(user_id).set(
        {
            "email": email,
            "firstName": "Pat",
            "organizationId": "org1",
            "status": "active",
        }
    )
    db.collection("organizations").document("org1").set({"subscriptionId": "sub1"})
    db.collection("subscriptions").document("sub1").set({"planType": plan})


def test_basic_user_without_inclusion_does_not_see_notice():
    db = FakeFirestore()
    _seed_basic_user(db)
    service = EntitlementService(db)

    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")

    assert result["showNotice"] is False
    assert result["showLaunchDiscount"] is False
    assert result["planType"] == "basic"


def test_included_email_sees_notice_and_launch_discount():
    db = FakeFirestore()
    _seed_basic_user(db)
    service = EntitlementService(db)
    service.add_omission(actor_user_id="admin", email="Basic@example.com")

    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")

    assert result["showNotice"] is True
    assert result["showLaunchDiscount"] is True
    assert result["notice"]["id"] == NOTICE_ID
    assert result["notices"][0]["uiComponent"] == "launchProOffer"


def test_notify_new_users_shows_notice_without_list():
    db = FakeFirestore()
    _seed_basic_user(db)
    service = EntitlementService(db)
    service.patch_config({"notifyNewUsers": True}, "admin")

    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")

    assert result["showNotice"] is True
    assert result["showLaunchDiscount"] is True


def test_remove_inclusion_hides_notice():
    db = FakeFirestore()
    _seed_basic_user(db)
    service = EntitlementService(db)
    added = service.add_omission(actor_user_id="admin", email="basic@example.com")

    service.remove_omission(added["id"], "admin")
    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")

    assert result["showNotice"] is False


def test_paid_plan_hides_notice():
    db = FakeFirestore()
    _seed_basic_user(db, plan="premium")
    service = EntitlementService(db)
    service.add_omission(actor_user_id="admin", email="basic@example.com")

    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")

    assert result["showNotice"] is False


def test_dismiss_does_not_stop_popup():
    db = FakeFirestore()
    _seed_basic_user(db)
    service = EntitlementService(db)
    service.add_omission(actor_user_id="admin", email="basic@example.com")
    service.dismiss_notice("u1")

    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")

    assert result["showNotice"] is True


def test_org_target_skips_other_orgs():
    db = FakeFirestore()
    _seed_basic_user(db)
    db.collection("organizations").document("org1").set({"subscriptionId": "sub1", "name": "Acme"})
    service = EntitlementService(db)
    service.patch_config({"notifyNewUsers": True, "targetOrgNames": ["Other Co"]}, "admin")

    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")
    assert result["showNotice"] is False


def test_bulk_include_is_idempotent():
    db = FakeFirestore()
    service = EntitlementService(db)
    first = service.add_omissions_bulk(["a@example.com", "a@example.com"], "admin")
    second = service.add_omissions_bulk(["a@example.com"], "admin")
    assert first["created"] == 1
    assert second["created"] == 0
    assert second["skipped"] == 1


def test_wildcard_email_rejected():
    service = EntitlementService(FakeFirestore())
    try:
        service.add_omission(actor_user_id="admin", email="*@epsa.app")
        assert False, "expected ValueError"
    except ValueError as exc:
        assert "Wildcard" in str(exc) or "Invalid" in str(exc)


def test_add_is_idempotent():
    db = FakeFirestore()
    service = EntitlementService(db)
    first = service.add_omission(actor_user_id="admin", email="a@example.com")
    second = service.add_omission(actor_user_id="admin", email="a@example.com")
    listed, total = service.list_omissions()

    assert first["created"] is True
    assert second["created"] is False
    assert total == 1
    assert listed[0]["value"] == "a@example.com"


def test_email_recipients_follow_inclusion_list():
    db = FakeFirestore()
    _seed_basic_user(db, user_id="u1", email="keep@example.com")
    db.collection("users").document("u2").set(
        {
            "email": "skip@example.com",
            "firstName": "Skip",
            "organizationId": "org1",
            "status": "active",
        }
    )
    service = EntitlementService(db)
    service.add_omission(actor_user_id="admin", email="keep@example.com")
    recipients = service.list_basic_email_recipients()
    emails = [r["email"] for r in recipients]

    assert emails == ["keep@example.com"]
    assert MAX_OMISSIONS >= 1


def test_delete_notice_removes_document():
    db = FakeFirestore()
    service = EntitlementService(db)
    created = service.create_notice({"name": "Temp", "title": "T"}, "admin")
    assert service.delete_notice(created["id"], "admin") is True
    ids = [row["id"] for row in service.list_notices()]
    assert created["id"] not in ids


def test_multiple_matching_notices_are_returned_together():
    db = FakeFirestore()
    _seed_basic_user(db)
    service = EntitlementService(db)
    service.patch_config({"notifyNewUsers": True}, "admin")
    service.create_notice(
        {
            "name": "Second",
            "title": "Second title",
            "targetPlanTypes": ["basic"],
            "enabled": True,
            "notifyNewUsers": True,
        },
        "admin",
    )
    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")
    assert result["showNotice"] is True
    assert len(result["notices"]) >= 2
    titles = {item["title"] for item in result["notices"]}
    assert "Second title" in titles


def test_parse_csv_emails():
    service = EntitlementService(FakeFirestore())
    content = b"email\nOne@Example.com\nbad\ntwo@example.com\n"
    emails = service.parse_omit_file("omit.csv", content)
    assert emails == ["one@example.com", "two@example.com"]


def test_notice_payload_does_not_leak_inclusion_list():
    db = FakeFirestore()
    _seed_basic_user(db)
    service = EntitlementService(db)
    service.patch_config({"notifyNewUsers": True}, "admin")
    service.add_omission(actor_user_id="admin", email="other@example.com")

    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")

    assert "inclusions" not in result
    assert "omissionEmails" not in result
    assert "other@example.com" not in str(result)


def test_html_notice_does_not_enable_launch_discount():
    db = FakeFirestore()
    _seed_basic_user(db)
    service = EntitlementService(db)
    service.patch_config({"notifyNewUsers": True, "uiComponent": "html"}, "admin")

    result = service.resolve_notice_for_user(user_id="u1", email="basic@example.com")

    assert result["showNotice"] is True
    assert result["showLaunchDiscount"] is False
    assert service.user_has_launch_offer(user_id="u1", email="basic@example.com") is False


def test_user_has_launch_offer_follows_inclusion_list():
    db = FakeFirestore()
    _seed_basic_user(db)
    service = EntitlementService(db)
    assert service.user_has_launch_offer(user_id="u1", email="basic@example.com") is False
    service.add_omission(actor_user_id="admin", email="basic@example.com")
    assert service.user_has_launch_offer(user_id="u1", email="basic@example.com") is True
