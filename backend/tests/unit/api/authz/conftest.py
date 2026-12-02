"""Fixtures for the cross-user authorization suite.

The world: two members of two different organizations.

* user A (``uid-a``, org ``org-a``) owns project ``proj-a``, report ``rep-a``,
  transaction ``tx-a`` (checkout ``cs_a``, invoice ``in_a``), report job
  ``JOB_A`` and its export ``EXPORT_A``;
* user B (``uid-b``, org ``org-b``) owns nothing of A's.

``as_user("uid-b")`` makes the next requests run as that user. Superadmin
checks read the role from Firestore, so they see the seeded role too.
"""
from __future__ import annotations

import socket
import sys
import uuid
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from authz.fake_firestore import FakeFirestore, FieldFilter

JOB_A = uuid.UUID("00000000-0000-4000-8000-00000000000a")
EXPORT_A = uuid.UUID("00000000-0000-4000-8000-0000000000ea")

USERS = {
    "uid-a": {"userId": "uid-a", "email": "a@a.example.com", "firstName": "Ann", "lastName": "A",
              "role": "member", "organizationId": "org-a", "status": "active", "isActive": True},
    "uid-a2": {"userId": "uid-a2", "email": "a2@a.example.com", "firstName": "Alex", "lastName": "A",
               "role": "member", "organizationId": "org-a", "status": "active", "isActive": True},
    "uid-b": {"userId": "uid-b", "email": "b@b.example.com", "firstName": "Bob", "lastName": "B",
              "role": "member", "organizationId": "org-b", "status": "active", "isActive": True},
    "uid-admin": {"userId": "uid-admin", "email": "root@admin.example.com", "firstName": "Root", "lastName": "Admin",
                  "role": "superadmin", "organizationId": "", "status": "active", "isActive": True},
}


def _seed_world(fs: FakeFirestore) -> None:
    for uid, data in USERS.items():
        fs.seed("users", uid, data)
    for org, sub, admin in (("org-a", "sub-a", "uid-a"), ("org-b", "sub-b", "uid-b")):
        fs.seed("organizations", org, {"name": org.upper(), "subscriptionId": sub, "orgAdmins": [admin],
                                       "contactEmail": f"{admin}@{org}.example.com", "isActive": True})
        fs.seed("subscriptions", sub, {"organizationId": org, "planType": "premium", "status": "active",
                                       "billingStatus": "active", "stripeSubscriptionId": f"stripe_{sub}"})
        fs.seed("wallets", org, {"organizationId": org, "credits": 5, "totalCreditsEarned": 5, "totalCreditsUsed": 0})
    fs.seed("projects", "proj-a", {
        "userId": "uid-a", "projectName": "A site", "sharedWith": [], "organizationId": "org-a",
        "constraintMap": {"features": [], "geojson": {"type": "FeatureCollection", "features": []}},
    })
    fs.seed("reports", "rep-a", {"filename": "a_report.pdf", "createdBy": "uid-a", "organizationId": "org-a",
                                 "projectNo": "proj-a", "userEmail": USERS["uid-a"]["email"]})
    fs.seed("transactions", "tx-a", {"organizationId": "org-a", "stripeCheckoutSessionId": "cs_a",
                                     "stripeInvoiceId": "in_a", "status": "pending", "type": "credit_topup",
                                     "amount": 1000, "userId": "uid-a"})


@pytest.fixture(autouse=True)
def _no_network(monkeypatch):
    """Fail loudly instead of reaching a real service.

    ``app.core.config`` runs ``load_dotenv()``, so a developer's backend/.env
    puts real ReportAll/Stripe/SMTP keys in reach of these tests. Loopback stays
    open because the event loop itself uses a local socket pair on Windows.
    """
    real_connect = socket.socket.connect
    real_getaddrinfo = socket.getaddrinfo
    local = {"127.0.0.1", "::1", "localhost", "testserver"}

    def guarded_connect(self, address, *args, **kwargs):
        host = address[0] if isinstance(address, tuple) else address
        if host not in local:
            raise RuntimeError(f"authz tests must not open network connections (to {address!r})")
        return real_connect(self, address, *args, **kwargs)

    def guarded_getaddrinfo(host, *args, **kwargs):
        if host not in local and host is not None:
            raise RuntimeError(f"authz tests must not resolve external hosts ({host!r})")
        return real_getaddrinfo(host, *args, **kwargs)

    monkeypatch.setattr(socket.socket, "connect", guarded_connect)
    monkeypatch.setattr(socket, "getaddrinfo", guarded_getaddrinfo)


@pytest.fixture(autouse=True)
def _isolate_cache_and_settings(monkeypatch):
    from app.core.config import settings
    from app.services.cache_service import cache_service

    # Superadmin must come from the Firestore role, not a locally configured list.
    monkeypatch.setattr(settings, "ADMIN_EMAIL", "", raising=False)
    cir_org = settings.CIR_ORGANIZATION_ID
    fallback = getattr(cache_service, "fallback_cache", None)
    if fallback is not None:
        fallback.cache.clear()
    yield
    settings.CIR_ORGANIZATION_ID = cir_org
    if fallback is not None:
        fallback.cache.clear()


@pytest.fixture
def fs():
    """Route every Firestore access in the app to one seeded in-memory store."""
    fake = FakeFirestore()
    _seed_world(fake)
    client = sys.modules["firebase_admin.firestore"].client.return_value
    previous = client.collection.side_effect
    client.collection.side_effect = fake.collection
    client.get_all.side_effect = fake.get_all
    patches = [
        patch("app.services.fb_db_service.FieldFilter", FieldFilter, create=True),
        patch.object(sys.modules["firebase_admin.firestore"], "FieldFilter", FieldFilter, create=True),
    ]
    for p in patches:
        p.start()
    try:
        yield fake
    finally:
        for p in patches:
            p.stop()
        client.collection.side_effect = previous
        client.get_all.side_effect = None


@pytest.fixture
def report_db():
    """SQLite session with A's report job and export (Postgres in production)."""
    from sqlalchemy import create_engine
    from sqlalchemy.dialects.postgresql import JSONB
    from sqlalchemy.ext.compiler import compiles
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    @compiles(JSONB, "sqlite")
    def _jsonb_as_json(type_, compiler, **kw):  # noqa: ARG001
        return "JSON"

    from app.core.database import Base
    from app.models.report_export_job import ReportExportJob
    from app.models.report_job import ReportJob

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine, tables=[ReportJob.__table__, ReportExportJob.__table__])
    session = sessionmaker(bind=engine)()
    session.add(ReportJob(id=JOB_A, project_id="proj-a", organization_id="org-a", user_id="uid-a",
                          selected_sections=["topography"], project_type="solar", report_name="A report",
                          status="completed", report_json_path="projects/proj-a/report.json"))
    session.add(ReportExportJob(id=EXPORT_A, report_job_id=JOB_A, format="pdf", status="completed",
                                file_path="projects/proj-a/exports/report.pdf"))
    session.commit()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture
def authz_app(fs, report_db):
    pytest.importorskip("geopandas")
    pytest.importorskip("twilio")

    from app.core.auth import get_current_user
    from app.core.database import get_db
    from app.core.subscription_auth import check_subscription_or_basic
    from app.main import app
    from app.models.user import User

    state = SimpleNamespace(uid="uid-b")

    def current_profile():
        return fs.store["users"][state.uid]

    async def _current_user():
        p = current_profile()
        return User(userId=p["userId"], email=p["email"], firstName=p["firstName"], lastName=p["lastName"],
                    isActive=True, organizationId=p.get("organizationId") or None)

    def _db():
        yield report_db

    def _subscription():
        p = current_profile()
        return {"plan_type": "premium", "organization_id": p.get("organizationId") or "", "is_basic": False,
                "subscription_id": f"sub-{(p.get('organizationId') or 'none')[-1]}"}

    app.dependency_overrides[get_current_user] = _current_user
    app.dependency_overrides[get_db] = _db
    app.dependency_overrides[check_subscription_or_basic] = _subscription
    app.state.authz_caller = state
    try:
        yield app
    finally:
        app.dependency_overrides.clear()


@pytest.fixture
def as_user(authz_app):
    def _switch(uid: str):
        authz_app.state.authz_caller.uid = uid
    return _switch


@pytest.fixture
async def client(authz_app):
    from httpx import ASGITransport, AsyncClient

    # Exceptions become 500 responses (as in production) instead of escaping,
    # so a sentinel raised past the ownership check shows up as "not refused".
    transport = ASGITransport(app=authz_app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


@pytest.fixture
async def anon_client():
    pytest.importorskip("geopandas")
    pytest.importorskip("twilio")
    from httpx import ASGITransport, AsyncClient

    from app.main import app

    app.dependency_overrides.clear()
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c
