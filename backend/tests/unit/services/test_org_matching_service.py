from app.services.org_matching_service import (
    OrgMatchingService,
    is_test_org_name,
    is_org_match_candidate,
)


def test_is_test_org_name_detects_suffix_patterns():
    assert is_test_org_name("CIR-Test") is True
    assert is_test_org_name("CIR_Test") is True
    assert is_test_org_name("Acme Corp Test") is True
    assert is_test_org_name("Cleantech Industry Resources") is False
    assert is_test_org_name("CIR") is False


def test_match_prefers_production_org_over_test_when_user_enters_acronym():
    orgs = [
        ("test-id", {"name": "CIR-Test", "status": "active"}),
        ("prod-id", {"name": "Cleantech Industry Resources", "status": "active"}),
    ]
    match = OrgMatchingService.match_existing_org(
        user_email="user@cleantechir.com",
        user_org_name="CIR",
        organizations=orgs,
    )
    assert match is not None
    assert match.organization_id == "prod-id"
    assert match.organization_name == "Cleantech Industry Resources"


def test_match_uses_test_org_only_when_no_production_match():
    orgs = [
        ("test-id", {"name": "CIR-Test", "status": "active"}),
    ]
    match = OrgMatchingService.match_existing_org(
        user_email="user@example.com",
        user_org_name="CIR-Test",
        organizations=orgs,
    )
    assert match is not None
    assert match.organization_id == "test-id"


def test_match_by_member_email_domain_when_org_name_differs():
    orgs = [
        ("prod-id", {"name": "Cleantech Industry Resources", "status": "active"}),
        ("other-id", {"name": "Other Corp", "status": "active"}),
    ]
    member_map = {"cleantechir.com": "prod-id"}
    match = OrgMatchingService.match_existing_org(
        user_email="user@cleantechir.com",
        user_org_name="Totally Wrong Name",
        organizations=orgs,
        member_domain_org_map=member_map,
    )
    assert match is not None
    assert match.organization_id == "prod-id"
    assert match.reason == "member_email_domain"


def test_org_email_violation_blocks_generic_email_when_org_name_matches():
    orgs = [
        (
            "prod-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contactEmail": "info@cleantechir.com",
            },
        ),
    ]
    violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email="user@gmail.com",
        user_org_name="Cleantech Industry Resources",
        organizations=orgs,
    )
    assert violation is not None
    assert "gmail.com" in violation


def test_org_email_violation_blocks_generic_email_when_duplicate_org_names():
    """Ambiguous duplicate names must still block Gmail — not silently allow a new org."""
    orgs = [
        (
            "real-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contactEmail": "info@cleantechir.com",
                "subscriptionId": "sub-1",
            },
        ),
        (
            "dup-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contactEmail": "user@gmail.com",
            },
        ),
    ]
    violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email="user@gmail.com",
        user_org_name="Cleantech Industry Resources",
        organizations=orgs,
    )
    assert violation is not None
    assert "gmail.com" in violation

    match = OrgMatchingService.match_existing_org(
        user_email="user@gmail.com",
        user_org_name="Cleantech Industry Resources",
        organizations=orgs,
    )
    assert match is not None
    assert match.is_generic_email_domain is True
    assert match.organization_id == "real-id"


def test_org_email_violation_allows_new_org_name():
    orgs = [
        (
            "prod-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contactEmail": "info@cleantechir.com",
            },
        ),
    ]
    violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email="user@gmail.com",
        user_org_name="Totally New Company LLC",
        organizations=orgs,
    )
    assert violation is None


def test_org_email_violation_allows_matching_org_email():
    orgs = [
        (
            "prod-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contactEmail": "info@cleantechir.com",
            },
        ),
    ]
    violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email="user@cleantechir.com",
        user_org_name="Cleantech Industry Resources",
        organizations=orgs,
    )
    assert violation is None


def test_org_email_violation_blocks_wrong_corporate_domain():
    orgs = [
        (
            "prod-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contactEmail": "info@cleantechir.com",
            },
        ),
    ]
    violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email="user@othercorp.com",
        user_org_name="Cleantech Industry Resources",
        organizations=orgs,
    )
    assert violation is not None


def test_org_email_violation_uses_snake_case_contact_email():
    orgs = [
        (
            "prod-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contact_email": "info@cleantechir.com",
            },
        ),
    ]
    violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email="user@gmail.com",
        user_org_name="Cleantech Industry Resources",
        organizations=orgs,
    )
    assert violation is not None
    assert "cleantechir.com" in violation


def test_org_match_candidate_requires_active_org():
    assert is_org_match_candidate({"status": "active"}) is True
    assert is_org_match_candidate({"isActive": True}) is True
    assert is_org_match_candidate({"status": "inactive", "subscriptionId": "sub-1"}) is False
    assert is_org_match_candidate({"isActive": False, "subscriptionId": "sub-1"}) is False
    assert is_org_match_candidate({"status": "pending"}) is False
    assert is_org_match_candidate({
        "name": "Cleantech Industry Resources_am",
        "status": "inactive",
        "subscriptionId": "sub-1",
    }) is False


def test_org_email_violation_ignores_inactive_similar_org_name():
    orgs = [
        (
            "inactive-am",
            {
                "name": "Cleantech Industry Resources_am",
                "status": "inactive",
                "contactEmail": "info@cleantechir.com",
                "subscriptionId": "sub-old",
            },
        ),
    ]
    violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email="user@gmail.com",
        user_org_name="Cleantech Industry Resources",
        organizations=orgs,
    )
    assert violation is None


def test_org_email_violation_blocks_against_active_org_not_inactive_am():
    orgs = [
        (
            "inactive-am",
            {
                "name": "Cleantech Industry Resources_am",
                "status": "inactive",
                "contactEmail": "info@cleantechir.com",
                "subscriptionId": "sub-old",
            },
        ),
        (
            "prod-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contactEmail": "info@cleantechir.com",
                "subscriptionId": "sub-1",
            },
        ),
    ]
    violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email="user@gmail.com",
        user_org_name="Cleantech Industry Resources",
        organizations=orgs,
    )
    assert violation is not None
    assert "Cleantech Industry Resources_am" not in violation
    assert "cleantechir.com" in violation


def test_resolve_pending_org_join_when_org_has_admin(monkeypatch):
    orgs = [
        (
            "prod-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contactEmail": "info@cleantechir.com",
                "orgAdmins": ["admin-1"],
            },
        ),
    ]
    monkeypatch.setattr(
        OrgMatchingService,
        "list_active_organizations",
        lambda db: orgs,
    )
    monkeypatch.setattr(
        OrgMatchingService,
        "fetch_member_domain_org_map",
        lambda db: {"cleantechir.com": "prod-id"},
    )
    monkeypatch.setattr(
        "app.services.org_admin_service.org_has_admin",
        lambda db, org_id, org_data: True,
    )

    resolved = OrgMatchingService.resolve_pending_org_join(
        db=None,
        user_email="user@cleantechir.com",
        user_org_name="Cleantech Industry Resources",
    )
    assert resolved is not None
    org_id, org_name, _org_data = resolved
    assert org_id == "prod-id"
    assert org_name == "Cleantech Industry Resources"


def test_resolve_pending_org_join_skips_when_no_admin(monkeypatch):
    orgs = [
        (
            "prod-id",
            {
                "name": "Cleantech Industry Resources",
                "status": "active",
                "contactEmail": "info@cleantechir.com",
            },
        ),
    ]
    monkeypatch.setattr(
        OrgMatchingService,
        "list_active_organizations",
        lambda db: orgs,
    )
    monkeypatch.setattr(
        OrgMatchingService,
        "fetch_member_domain_org_map",
        lambda db: {"cleantechir.com": "prod-id"},
    )
    monkeypatch.setattr(
        "app.services.org_admin_service.org_has_admin",
        lambda db, org_id, org_data: False,
    )

    resolved = OrgMatchingService.resolve_pending_org_join(
        db=None,
        user_email="user@cleantechir.com",
        user_org_name="Cleantech Industry Resources",
    )
    assert resolved is None
