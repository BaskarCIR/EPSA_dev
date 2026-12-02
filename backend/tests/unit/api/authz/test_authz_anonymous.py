"""Without a valid login, every non-public route refuses — no override of
get_current_user here, so the real Firebase-token dependency runs."""
import re
import uuid
from unittest.mock import patch

import pytest

from authz.route_registry import ROUTES, UNAUTHENTICATED_KINDS

_UUID = str(uuid.UUID(int=1))
_NUMERIC = {"z", "x", "y"}


def _url(path):
    def fill(match):
        name = match.group(1)
        if "job_id" in name:
            return _UUID
        return "1" if name in _NUMERIC else "x"
    return re.sub(r"\{([^}]+)\}", fill, path)


PROTECTED = sorted(key for key, (kind, _) in ROUTES.items() if kind not in UNAUTHENTICATED_KINDS)

# These verify an ID token carried in the request body.
BODY_TOKEN_ROUTES = {
    "/api/v1/auth/sync-email-verification": {"idToken": "not-a-token"},
    "/api/v1/auth/google": {"idToken": "not-a-token"},
    "/api/v1/auth/microsoft": {"idToken": "not-a-token"},
    "/api/v1/auth/details": {"idToken": "not-a-token", "firstName": "X", "lastName": "Y",
                             "phoneNumber": "+15550000000", "email": "x@example.com", "organizationName": "X"},
}


@pytest.fixture
def reject_tokens():
    with patch("firebase_admin.auth.verify_id_token", side_effect=ValueError("invalid token")):
        yield


@pytest.mark.parametrize("method,path", PROTECTED, ids=[f"{m} {p}" for m, p in PROTECTED])
async def test_no_token_is_refused(anon_client, reject_tokens, method, path):
    resp = await anon_client.request(method, _url(path), json={})
    assert resp.status_code in (401, 403), f"{method} {path} -> {resp.status_code}: {resp.text[:200]}"


@pytest.mark.parametrize("method,path", PROTECTED, ids=[f"{m} {p}" for m, p in PROTECTED])
async def test_invalid_token_is_refused(anon_client, reject_tokens, method, path):
    resp = await anon_client.request(method, _url(path), json={}, headers={"Authorization": "Bearer junk"})
    assert resp.status_code in (401, 403), f"{method} {path} -> {resp.status_code}: {resp.text[:200]}"


@pytest.mark.parametrize("path,body", sorted(BODY_TOKEN_ROUTES.items()))
async def test_body_token_routes_reject_an_invalid_token(anon_client, reject_tokens, path, body):
    resp = await anon_client.post(path, json=body)
    assert resp.status_code == 401, f"{path} -> {resp.status_code}: {resp.text[:200]}"
