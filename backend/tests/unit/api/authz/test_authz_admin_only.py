"""Superadmin-only routes refuse an ordinary member — and an org admin.

check_superadmin isn't overridden: it reads the caller's role from (fake)
Firestore, exactly as in production. ADMIN_EMAIL is blanked by the conftest so
a developer's local allow-list can't make these pass.
"""
import re

import pytest

from authz.route_registry import ADMIN_ONLY, routes_of_kind

ADMIN_ROUTES = routes_of_kind(ADMIN_ONLY)


def _url(path):
    return re.sub(r"\{[^}]+\}", "x", path)


# Roles match exactly: a case variant of "superadmin" is not a superadmin.
@pytest.mark.parametrize("role", ["member", "orgAdmin", "SuperAdmin", "SUPERADMIN"])
@pytest.mark.parametrize("method,path", ADMIN_ROUTES, ids=[f"{m} {p}" for m, p in ADMIN_ROUTES])
async def test_non_superadmin_is_refused(client, fs, as_user, role, method, path):
    fs.store["users"]["uid-b"]["role"] = role
    as_user("uid-b")
    writes_before = len(fs.writes)
    resp = await client.request(method, _url(path), json={})
    assert resp.status_code == 403, f"{method} {path} as {role} -> {resp.status_code}: {resp.text[:200]}"
    assert fs.writes[writes_before:] == []


async def test_superadmin_passes_the_guard(client, as_user):
    """Positive control: the seeded superadmin gets past check_superadmin, so
    the refusals above come from the role check and not from broken seeding."""
    as_user("uid-admin")
    resp = await client.get("/api/v1/stripe/wallets")
    assert resp.status_code not in (401, 403), resp.text[:200]
