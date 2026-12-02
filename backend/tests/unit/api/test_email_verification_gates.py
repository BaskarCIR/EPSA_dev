"""Superadmin comes from the Firestore role only, and account emails must be verified.

Before this, anyone who claimed an ADMIN_EMAIL address (register it, or switch
their login email to it via /auth/details) passed every superadmin check.
ADMIN_EMAIL is now only a notification recipient list.
"""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from app.api.dependencies import check_superadmin
from app.api.v1.endpoints import admin_users
from app.api.v1.endpoints import auth as auth_ep
from app.core.auth import get_current_user
from app.models.user import User

ADMIN = "boss@example.com"


def _user(email=ADMIN, verified=False):
    return User(userId="u1", email=email, firstName="A", lastName="B",
                isActive=True, email_verified=verified)


def _db_with_role(role):
    db = MagicMock()
    snap = db.collection.return_value.document.return_value.get.return_value
    snap.exists = True
    snap.to_dict.return_value = {"role": role, "organizationId": ""}
    return db


@pytest.fixture
def allowlist():
    with patch("app.core.config.settings.ADMIN_EMAIL", f" other@x.com , {ADMIN.upper()} "):
        yield


# ── ADMIN_EMAIL grants nothing ───────────────────────────────────────────────

@pytest.mark.asyncio
@pytest.mark.parametrize("verified", [False, True])
async def test_check_superadmin_ignores_admin_email_list(allowlist, verified):
    with patch("app.api.dependencies.firestore.client", return_value=_db_with_role("default")):
        with pytest.raises(HTTPException) as exc:
            await check_superadmin(_user(verified=verified))
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_check_superadmin_allows_firestore_superadmin_role(allowlist):
    user = _user("someone@example.com", verified=False)
    with patch("app.api.dependencies.firestore.client", return_value=_db_with_role("superadmin")):
        assert await check_superadmin(user) is user


@pytest.mark.parametrize("verified", [False, True])
def test_caller_scope_ignores_admin_email_list(allowlist, verified):
    with pytest.raises(HTTPException) as exc:
        admin_users._caller_scope(_db_with_role("default"), _user(verified=verified))
    assert exc.value.status_code == 403


def test_caller_scope_allows_firestore_superadmin_role(allowlist):
    assert admin_users._caller_scope(_db_with_role("superadmin"), _user()) is None


# ── get_current_user carries the claim ───────────────────────────────────────

@pytest.mark.asyncio
@pytest.mark.parametrize("claims,expected", [
    ({"email_verified": True}, True),
    ({"email_verified": False}, False),
    ({}, False),
])
async def test_get_current_user_exposes_email_verified(claims, expected):
    decoded = {"uid": "u1", "email": ADMIN, **claims}
    creds = SimpleNamespace(credentials="tok")
    with patch("app.core.auth.auth.verify_id_token", return_value=decoded), \
         patch("app.core.auth.firestore.client", return_value=_db_with_role("default")):
        user = await get_current_user(creds)
    assert user.email_verified is expected


# ── /auth/details ────────────────────────────────────────────────────────────

_DETAILS = {
    "idToken": "tok", "firstName": "A", "lastName": "B",
    "phoneNumber": "+15550000000", "organizationName": "Acme",
}
_MATCH = SimpleNamespace(organization_id="org-a", organization_name="Acme",
                         is_generic_email_domain=False)


_SAME_AS_TOKEN = object()


async def _post_details(client, decoded, email, match=None, account_email=_SAME_AS_TOKEN,
                        violation=None):
    """POST /auth/details with Firebase, Firestore and org matching patched.

    account_email is the Firebase user record's email (defaults to the token's).
    """
    if account_email is _SAME_AS_TOKEN:
        account_email = decoded.get("email")
    fb_auth = MagicMock()
    fb_auth.verify_id_token.return_value = decoded
    fb_auth.get_user.return_value = SimpleNamespace(email=account_email)
    db = MagicMock()
    user_ref = db.collection.return_value.document.return_value
    user_ref.get.return_value.exists = True
    db.collection.return_value.stream.return_value = iter([])
    oms = MagicMock()
    oms.fetch_member_domain_org_map.return_value = {}
    oms.get_org_email_requirement_violation.return_value = violation
    oms.match_existing_org.return_value = match
    notify = AsyncMock()
    send_verification = AsyncMock(return_value=True)
    with patch("app.api.v1.endpoints.auth.auth", fb_auth), \
         patch("app.api.v1.endpoints.auth.firestore.client", return_value=db), \
         patch("app.api.v1.endpoints.auth.OrgMatchingService", oms), \
         patch("app.api.v1.endpoints.auth.notify_pending_org_join_request", notify), \
         patch("app.api.v1.endpoints.auth._send_email_verification", send_verification):
        r = await client.post("/api/v1/auth/details", json={**_DETAILS, "email": email})
    return SimpleNamespace(r=r, fb_auth=fb_auth, user_ref=user_ref, notify=notify,
                           send_verification=send_verification)


@pytest.mark.asyncio
async def test_details_rejects_email_change(async_client):
    decoded = {"uid": "u1", "email": "me@example.com", "email_verified": True}
    out = await _post_details(async_client, decoded, ADMIN)
    assert out.r.status_code == 400
    assert out.r.json()["detail"]["code"] == "EMAIL_CHANGE_NOT_ALLOWED"
    out.fb_auth.update_user.assert_not_called()
    out.user_ref.update.assert_not_called()


@pytest.mark.asyncio
async def test_details_keeps_login_email_when_unchanged(async_client):
    decoded = {"uid": "u1", "email": "me@example.com", "email_verified": True}
    out = await _post_details(async_client, decoded, " Me@Example.com ")
    assert out.r.status_code == 200
    out.fb_auth.update_user.assert_called_once_with("u1", phone_number=_DETAILS["phoneNumber"])
    out.send_verification.assert_not_awaited()


@pytest.mark.asyncio
async def test_details_sets_missing_email_as_unverified_and_sends_link(async_client):
    decoded = {"uid": "u1", "email_verified": False}
    out = await _post_details(async_client, decoded, "new@example.com")
    assert out.r.status_code == 200
    out.fb_auth.update_user.assert_called_once_with(
        "u1", email="new@example.com", email_verified=False,
        phone_number=_DETAILS["phoneNumber"],
    )
    out.send_verification.assert_awaited_once_with("new@example.com")


@pytest.mark.asyncio
async def test_details_second_call_with_same_stale_token_cannot_reset_email(async_client):
    # The token predates the first call, so it still has no email claim, but
    # the Firebase record now does.
    decoded = {"uid": "u1", "email_verified": False}
    out = await _post_details(async_client, decoded, "victim@example.com",
                              account_email="new@example.com")
    assert out.r.status_code == 400
    assert out.r.json()["detail"]["code"] == "EMAIL_CHANGE_NOT_ALLOWED"
    out.fb_auth.update_user.assert_not_called()
    out.send_verification.assert_not_awaited()


@pytest.mark.asyncio
async def test_details_sends_no_link_when_validation_fails(async_client):
    decoded = {"uid": "u1", "email_verified": False}
    out = await _post_details(async_client, decoded, "new@gmail.com",
                              violation="Use your organization email.")
    assert out.r.status_code == 400
    assert out.r.json()["detail"]["code"] == "ORG_EMAIL_REQUIRED"
    out.send_verification.assert_not_awaited()


@pytest.mark.asyncio
async def test_details_stale_token_email_is_not_trusted_as_verified(async_client):
    # Token says verified for an email the account no longer has.
    decoded = {"uid": "u1", "email": "old@acme.com", "email_verified": True}
    out = await _post_details(async_client, decoded, "me@acme.com", _MATCH,
                              account_email="me@acme.com")
    assert out.r.status_code == 200
    out.notify.assert_not_awaited()


@pytest.mark.asyncio
async def test_details_holds_org_join_for_unverified_email(async_client):
    decoded = {"uid": "u1", "email": "me@acme.com", "email_verified": False}
    out = await _post_details(async_client, decoded, "me@acme.com", _MATCH)
    assert out.r.status_code == 200
    out.notify.assert_not_awaited()
    for call in out.user_ref.update.call_args_list:
        assert "requestedOrganizationId" not in call.args[0]


@pytest.mark.asyncio
async def test_details_requests_org_join_for_verified_email(async_client):
    decoded = {"uid": "u1", "email": "me@acme.com", "email_verified": True}
    out = await _post_details(async_client, decoded, "me@acme.com", _MATCH)
    assert out.r.status_code == 409
    assert out.r.json()["detail"]["code"] == "ORG_APPROVAL_REQUIRED"
    out.notify.assert_awaited_once()


# ── /auth/register ───────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_register_does_not_request_org_join_before_verification(async_client):
    oms = MagicMock()
    oms.get_org_email_requirement_violation.return_value = None
    created = SimpleNamespace(userId="u1", dict=lambda: {"userId": "u1"})
    apply_join = AsyncMock()
    with patch("app.api.v1.endpoints.auth.firestore.client", return_value=MagicMock()), \
         patch("app.api.v1.endpoints.auth.OrgMatchingService", oms), \
         patch("app.api.v1.endpoints.auth.UserService.create_user", AsyncMock(return_value=created)), \
         patch("app.api.v1.endpoints.auth.apply_pending_org_join_if_eligible", apply_join):
        r = await async_client.post("/api/v1/auth/register", json={
            "firstName": "A", "lastName": "B", "email": "me@acme.com", "password": "pw-123456!",
            "phoneNumber": "+15550000000", "organizationName": "Acme", "termsAccepted": True,
        })
    assert r.status_code == 201
    apply_join.assert_not_awaited()


# ── verification link sender ─────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_send_email_verification_emails_firebase_link():
    fb_auth = MagicMock()
    fb_auth.generate_email_verification_link.return_value = "https://verify.example/link"
    send = AsyncMock(return_value=True)
    with patch.object(auth_ep, "auth", fb_auth), \
         patch.object(auth_ep.EmailService, "send_email_verification_async", send):
        assert await auth_ep._send_email_verification("me@example.com") is True
    assert fb_auth.generate_email_verification_link.call_args.args[0] == "me@example.com"
    send.assert_awaited_once_with("me@example.com", "https://verify.example/link")


@pytest.mark.asyncio
async def test_send_email_verification_logs_and_swallows_failures():
    fb_auth = MagicMock()
    fb_auth.generate_email_verification_link.side_effect = RuntimeError("boom")
    with patch.object(auth_ep, "auth", fb_auth):
        assert await auth_ep._send_email_verification("me@example.com") is False


# ── SSO sign-in sends verification links ─────────────────────────────────────

_NOW = datetime.now(timezone.utc)


async def _post_sso(client, provider, email_verified, existing):
    """existing=None means no Firestore user doc yet (first sign-in)."""
    fb_auth = MagicMock()
    fb_auth.verify_id_token.return_value = {"uid": "u1"}
    fb_auth.get_user.return_value = SimpleNamespace(
        email="me@contoso.com", email_verified=email_verified,
        display_name="A B", phone_number=None,
    )
    fb_auth.create_custom_token.return_value = b"custom"
    db = MagicMock()
    user_ref = db.collection.return_value.document.return_value
    user_ref.get.return_value.exists = existing is not None
    user_ref.get.return_value.to_dict.return_value = existing
    send = AsyncMock(return_value=True)
    with patch("app.api.v1.endpoints.auth.auth", fb_auth), \
         patch("app.api.v1.endpoints.auth.firestore.client", return_value=db), \
         patch("app.api.v1.endpoints.auth._send_email_verification", send):
        r = await client.post(f"/api/v1/auth/{provider}", json={"idToken": "tok", "termsAccepted": True})
    return r, send, user_ref


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["microsoft", "google"])
@pytest.mark.parametrize("existing", [
    None,
    {"role": "default"},
    {"role": "default", "emailVerificationSentAt": _NOW - timedelta(hours=25)},
])
async def test_sso_unverified_email_gets_a_verification_link(async_client, provider, existing):
    r, send, user_ref = await _post_sso(async_client, provider, False, existing)
    assert r.status_code == 200
    send.assert_awaited_once_with("me@contoso.com")
    assert any("emailVerificationSentAt" in c.args[0] for c in user_ref.update.call_args_list)


@pytest.mark.asyncio
@pytest.mark.parametrize("provider", ["microsoft", "google"])
@pytest.mark.parametrize("verified,existing", [
    (True, {"role": "default"}),
    (False, {"role": "default", "emailVerificationSentAt": _NOW - timedelta(hours=1)}),
    (False, {"role": "member", "organizationId": "org-a"}),
])
async def test_sso_skips_verification_link(async_client, provider, verified, existing):
    r, send, _ = await _post_sso(async_client, provider, verified, existing)
    assert r.status_code == 200
    send.assert_not_awaited()


# ── Stripe onboarding must not raise org joins for unverified emails ─────────

def _stripe_env(match):
    db = MagicMock()
    user_ref = db.collection.return_value.document.return_value
    user_ref.get.return_value.exists = True
    user_ref.get.return_value.to_dict.return_value = {
        "firstName": "A", "lastName": "B", "organizationName": "Acme",
    }
    db.collection.return_value.stream.return_value = iter([])
    oms = MagicMock()
    oms.fetch_member_domain_org_map.return_value = {}
    oms.match_existing_org.return_value = match
    notify = AsyncMock()
    patches = (
        patch("firebase_admin.firestore.client", return_value=db),
        patch("app.api.v1.endpoints.stripe.OrgMatchingService", oms),
        patch("app.api.v1.endpoints.stripe.notify_pending_org_join_request", notify),
        patch("app.api.v1.endpoints.stripe._ensure_org_email_for_existing_org_name"),
    )
    return patches, user_ref, notify


async def _call_stripe(name, user):
    from app.api.v1.endpoints import stripe as stripe_ep
    request = SimpleNamespace(organizationId=None)
    if name == "activate_basic_plan":
        return await stripe_ep.activate_basic_plan(current_user=user)
    return await getattr(stripe_ep, name)(request, current_user=user)


_STRIPE_JOIN_PATHS = ["create_premium_checkout", "create_pro_checkout", "activate_basic_plan"]


@pytest.mark.asyncio
@pytest.mark.parametrize("name", _STRIPE_JOIN_PATHS)
async def test_stripe_onboarding_holds_org_join_for_unverified_email(name):
    patches, user_ref, notify = _stripe_env(_MATCH)
    with patches[0], patches[1], patches[2], patches[3]:
        with pytest.raises(HTTPException) as exc:
            await _call_stripe(name, _user("me@acme.com", verified=False))
    assert exc.value.status_code == 403
    notify.assert_not_awaited()
    for call in user_ref.update.call_args_list:
        assert "requestedOrganizationId" not in call.args[0]


@pytest.mark.asyncio
@pytest.mark.parametrize("name", _STRIPE_JOIN_PATHS)
async def test_stripe_onboarding_requests_org_join_for_verified_email(name):
    patches, user_ref, notify = _stripe_env(_MATCH)
    with patches[0], patches[1], patches[2], patches[3]:
        with pytest.raises(HTTPException) as exc:
            await _call_stripe(name, _user("me@acme.com", verified=True))
    assert exc.value.status_code == 409
    notify.assert_awaited_once()
