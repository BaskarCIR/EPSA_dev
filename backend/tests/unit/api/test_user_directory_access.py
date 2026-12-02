"""Access-control tests for the endpoints that replaced client-side reads of
other users' documents (admin user directory + project sharing).

The caller is always `test-user-id` (see conftest `mock_current_user`); each
test seeds that caller's role/org in an in-memory Firestore.
"""
from datetime import datetime, timezone
from unittest.mock import patch

import pytest


class _Snap:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self._data = data
        self.exists = data is not None

    def to_dict(self):
        return dict(self._data) if self._data is not None else {}


class _Doc:
    def __init__(self, db, coll, doc_id):
        self._db, self._coll, self.id = db, coll, doc_id

    def get(self):
        return _Snap(self.id, self._db.data[self._coll].get(self.id))

    def update(self, patch_data):
        doc = self._db.data[self._coll][self.id]
        for key, value in patch_data.items():
            doc[key] = value(doc.get(key)) if callable(value) else value


class _Query:
    _OPS = {
        "==": lambda a, b: a == b,
        ">=": lambda a, b: a is not None and a >= b,
        "<=": lambda a, b: a is not None and a <= b,
    }

    def __init__(self, db, coll, filters=(), limit=None):
        self._db, self._coll, self._filters, self._limit = db, coll, list(filters), limit

    def where(self, field, op, value):
        return _Query(self._db, self._coll, self._filters + [(field, op, value)], self._limit)

    def limit(self, n):
        return _Query(self._db, self._coll, self._filters, n)

    def stream(self):
        out = [
            _Snap(doc_id, data)
            for doc_id, data in self._db.data[self._coll].items()
            if all(self._OPS[op](data.get(f), v) for f, op, v in self._filters)
        ]
        return iter(out[: self._limit] if self._limit else out)


class _Coll(_Query):
    def document(self, doc_id):
        return _Doc(self._db, self._coll, doc_id)


class FakeDb:
    def __init__(self, users=None, projects=None):
        self.data = {"users": users or {}, "projects": projects or {}}

    def collection(self, name):
        self.data.setdefault(name, {})
        return _Coll(self, name)


def _users(caller_role, caller_org="org-a"):
    created = datetime(2026, 1, 2, tzinfo=timezone.utc)
    return {
        "test-user-id": {"userId": "test-user-id", "email": "test@example.com",
                         "role": caller_role, "organizationId": caller_org},
        "u-same": {"userId": "u-same", "email": "same@a.com", "role": "member",
                   "organizationId": "org-a", "hashedPassword": "pbkdf2$secret",
                   "createdAt": created},
        "u-pending": {"userId": "u-pending", "email": "pending@x.com", "role": "default",
                      "organizationId": "", "requestedOrganizationId": "org-a",
                      "orgJoinApprovalStatus": "pending"},
        "u-other": {"userId": "u-other", "email": "other@b.com", "role": "member",
                    "organizationId": "org-b", "hashedPassword": "pbkdf2$other"},
    }


def _patch(db):
    return patch("app.api.v1.endpoints.admin_users.firestore.client", return_value=db)


# ── /admin/users ─────────────────────────────────────────────────────────────

@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["default", "member"])
async def test_regular_user_cannot_list_users(async_client, role):
    with _patch(FakeDb(_users(role))):
        r = await async_client.get("/api/v1/admin/users")
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_superadmin_lists_everyone_without_password_hashes(async_client):
    with _patch(FakeDb(_users("superadmin"))):
        r = await async_client.get("/api/v1/admin/users")
    assert r.status_code == 200
    body = r.json()
    assert {u["docId"] for u in body} == {"test-user-id", "u-same", "u-pending", "u-other"}
    assert all("hashedPassword" not in u for u in body)
    same = next(u for u in body if u["docId"] == "u-same")
    assert same["createdAt"].startswith("2026-01-02")


@pytest.mark.asyncio
async def test_org_admin_sees_only_own_org_and_pending_requests(async_client):
    with _patch(FakeDb(_users("orgAdmin"))):
        r = await async_client.get("/api/v1/admin/users")
    assert r.status_code == 200
    assert {u["docId"] for u in r.json()} == {"test-user-id", "u-same", "u-pending"}


@pytest.mark.asyncio
async def test_org_admin_cannot_target_another_org(async_client):
    with _patch(FakeDb(_users("orgAdmin"))):
        r = await async_client.get("/api/v1/admin/users", params={"organizationId": "org-b"})
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_org_admin_email_search_is_scoped(async_client):
    with _patch(FakeDb(_users("orgAdmin"))):
        r = await async_client.get("/api/v1/admin/users", params={"emailPrefix": "o"})
    assert r.status_code == 200
    assert r.json() == []  # other@b.com exists but is outside org-a


@pytest.mark.asyncio
async def test_superadmin_email_prefix_search(async_client):
    with _patch(FakeDb(_users("superadmin"))):
        r = await async_client.get("/api/v1/admin/users", params={"emailPrefix": "OTH"})
    assert [u["docId"] for u in r.json()] == ["u-other"]


@pytest.mark.asyncio
async def test_get_user_out_of_scope_looks_missing(async_client):
    with _patch(FakeDb(_users("orgAdmin"))):
        r = await async_client.get("/api/v1/admin/users/u-other")
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_regular_user_cannot_fetch_other_user(async_client):
    with _patch(FakeDb(_users("member"))):
        r = await async_client.get("/api/v1/admin/users/u-same")
    assert r.status_code == 403


@pytest.mark.asyncio
@pytest.mark.parametrize("user_id", ["u-same", "u-does-not-exist"])
async def test_regular_user_gets_same_answer_for_missing_and_existing_ids(async_client, user_id):
    with _patch(FakeDb(_users("member"))):
        r = await async_client.get(f"/api/v1/admin/users/{user_id}")
    assert r.status_code == 403


@pytest.mark.asyncio
@pytest.mark.parametrize("user_id", ["u-other", "u-does-not-exist"])
async def test_org_admin_gets_same_404_for_missing_and_out_of_scope(async_client, user_id):
    with _patch(FakeDb(_users("orgAdmin"))):
        r = await async_client.get(f"/api/v1/admin/users/{user_id}")
    assert r.status_code == 404
    assert r.json()["detail"] == "User not found"


@pytest.mark.asyncio
async def test_user_can_fetch_self(async_client):
    with _patch(FakeDb(_users("member"))):
        r = await async_client.get("/api/v1/admin/users/test-user-id")
    assert r.status_code == 200
    assert r.json()["docId"] == "test-user-id"


# ── /projects/{id}/share ─────────────────────────────────────────────────────

def _share_db(owner, caller_role="member", caller_org="org-a"):
    users = _users(caller_role, caller_org)
    # A colleague in the caller's org (org-a) who hasn't been shared with yet.
    users["u-mate"] = {"userId": "u-mate", "email": "mate@a.com", "role": "member",
                       "organizationId": "org-a"}
    return FakeDb(
        users=users,
        projects={"p1": {"userId": owner, "sharedWith": ["u-same"]}},
    )


def _patch_share(db):
    from firebase_admin import firestore as real_fs

    class _FS:
        client = staticmethod(lambda: db)
        ArrayUnion = staticmethod(lambda vals: lambda cur: list(dict.fromkeys((cur or []) + vals)))
        ArrayRemove = staticmethod(lambda vals: lambda cur: [v for v in (cur or []) if v not in vals])

    assert real_fs  # module exists; we swap the reference the router uses
    return patch("app.api.v1.endpoints.project_sharing.firestore", _FS)


@pytest.mark.asyncio
async def test_non_owner_cannot_list_or_share(async_client):
    db = _share_db(owner="someone-else")
    with _patch_share(db):
        r1 = await async_client.get("/api/v1/projects/p1/shared-users")
        r2 = await async_client.post("/api/v1/projects/p1/share", json={"email": "other@b.com"})
    assert r1.status_code == 403
    assert r2.status_code == 403
    assert db.data["projects"]["p1"]["sharedWith"] == ["u-same"]


def _patch_mail():
    from unittest.mock import AsyncMock

    return patch(
        "app.api.v1.endpoints.project_sharing.EmailService.send_email_async",
        new=AsyncMock(return_value=True),
    )


@pytest.mark.asyncio
async def test_owner_shares_by_email_and_sees_minimal_fields(async_client):
    db = _share_db(owner="test-user-id")
    with _patch_share(db), _patch_mail():
        r = await async_client.post("/api/v1/projects/p1/share", json={"email": "Mate@A.com"})
        listed = await async_client.get("/api/v1/projects/p1/shared-users")
    assert r.status_code == 200
    assert r.json() == {"userId": "u-mate", "email": "mate@a.com", "notified": True}
    assert db.data["projects"]["p1"]["sharedWith"] == ["u-same", "u-mate"]
    assert listed.json() == [
        {"userId": "u-same", "email": "same@a.com"},
        {"userId": "u-mate", "email": "mate@a.com"},
    ]


@pytest.mark.asyncio
async def test_share_notification_is_server_built_and_sent_once(async_client):
    db = _share_db(owner="test-user-id")
    db.data["projects"]["p1"]["projectName"] = "Solar <b>Farm</b>"
    with _patch_share(db), _patch_mail() as send:
        first = await async_client.post("/api/v1/projects/p1/share", json={"email": "mate@a.com"})
        again = await async_client.post("/api/v1/projects/p1/share", json={"email": "mate@a.com"})
    assert first.json()["notified"] is True
    assert again.json()["notified"] is False
    assert send.await_count == 1
    kwargs = send.await_args.kwargs
    assert kwargs["to_email"] == "mate@a.com"
    assert "test@example.com" in kwargs["subject"]
    # Project name is escaped, and the link points at the shared project.
    assert "Solar &lt;b&gt;Farm&lt;/b&gt;" in kwargs["html_content"]
    assert "/map?projectId=p1" in kwargs["html_content"]


@pytest.mark.asyncio
async def test_already_shared_user_is_not_re_notified(async_client):
    with _patch_share(_share_db(owner="test-user-id")), _patch_mail() as send:
        r = await async_client.post("/api/v1/projects/p1/share", json={"email": "same@a.com"})
    assert r.status_code == 200
    assert r.json()["notified"] is False
    send.assert_not_awaited()


@pytest.mark.asyncio
async def test_cannot_share_with_yourself(async_client):
    with _patch_share(_share_db(owner="test-user-id")), _patch_mail() as send:
        r = await async_client.post("/api/v1/projects/p1/share", json={"email": "test@example.com"})
    assert r.status_code == 400
    send.assert_not_awaited()


@pytest.mark.asyncio
async def test_share_unknown_email_is_404(async_client):
    with _patch_share(_share_db(owner="test-user-id")):
        r = await async_client.post("/api/v1/projects/p1/share", json={"email": "nobody@x.com"})
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_cannot_share_outside_own_org_and_answer_matches_unknown_email(async_client):
    db = _share_db(owner="test-user-id")
    with _patch_share(db), _patch_mail() as send:
        other_org = await async_client.post("/api/v1/projects/p1/share", json={"email": "other@b.com"})
        unknown = await async_client.post("/api/v1/projects/p1/share", json={"email": "nobody@x.com"})
        pending = await async_client.post("/api/v1/projects/p1/share", json={"email": "pending@x.com"})
    # Same status and message whether the address exists elsewhere or not at all,
    # so the share box can't reveal who has an account.
    assert other_org.status_code == unknown.status_code == pending.status_code == 404
    assert other_org.json() == unknown.json() == pending.json()
    assert db.data["projects"]["p1"]["sharedWith"] == ["u-same"]
    send.assert_not_awaited()


@pytest.mark.asyncio
async def test_user_without_org_cannot_share(async_client):
    db = _share_db(owner="test-user-id", caller_org="")
    with _patch_share(db), _patch_mail() as send:
        r = await async_client.post("/api/v1/projects/p1/share", json={"email": "mate@a.com"})
    assert r.status_code == 403
    assert "organization" in r.json()["detail"]
    assert db.data["projects"]["p1"]["sharedWith"] == ["u-same"]
    send.assert_not_awaited()


@pytest.mark.asyncio
async def test_superadmin_shares_within_the_project_owners_org(async_client):
    # Superadmin (no org of their own) manages a project owned by u-same (org-a).
    db = _share_db(owner="u-same", caller_role="superadmin", caller_org="")
    db.data["projects"]["p1"]["sharedWith"] = []
    with _patch_share(db), _patch_mail():
        ok = await async_client.post("/api/v1/projects/p1/share", json={"email": "mate@a.com"})
        refused = await async_client.post("/api/v1/projects/p1/share", json={"email": "other@b.com"})
    assert ok.status_code == 200
    assert refused.status_code == 404
    assert db.data["projects"]["p1"]["sharedWith"] == ["u-mate"]


@pytest.mark.asyncio
async def test_owner_unshares(async_client):
    db = _share_db(owner="test-user-id")
    with _patch_share(db):
        r = await async_client.delete("/api/v1/projects/p1/shared-users/u-same")
    assert r.status_code == 200
    assert db.data["projects"]["p1"]["sharedWith"] == []
