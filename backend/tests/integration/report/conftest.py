"""Fixtures for report job integration tests (SQLite + mocked externals)."""

from __future__ import annotations

import sys
from typing import AsyncGenerator
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from sqlalchemy import JSON, create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models.report_export_job import ReportExportJob
from app.models.report_job import ReportJob
from tests.integration.report.helpers import get_slim_reports_app

pytestmark = pytest.mark.integration

_TEST_USER_ID = "test-user-id"
_TEST_ORG_ID = "test-org-id"
_OTHER_USER_ID = "other-user-id"


def _sqlite_engine():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_conn, _):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    ReportJob.__table__.c.selected_sections.type = JSON()
    Base.metadata.create_all(
        bind=engine,
        tables=[ReportJob.__table__, ReportExportJob.__table__],
    )
    return engine


@pytest.fixture
def report_db_session():
    engine = _sqlite_engine()
    Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = Session()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(
            bind=engine,
            tables=[ReportExportJob.__table__, ReportJob.__table__],
        )


@pytest.fixture
def job_store(report_db_session):
    """Point the job status store at the test database and fake the Redis lease."""
    from tests.unit.workers.fakes import FakeLease

    fake = FakeLease()
    test_sessions = sessionmaker(autocommit=False, autoflush=False, bind=report_db_session.get_bind())
    with patch("app.services.report_job_service.SessionLocal", test_sessions), \
            patch("app.services.report_job_service.lease", fake), \
            patch("app.workers.report_generator.lease", fake), \
            patch("app.workers.export_worker.lease", fake), \
            patch("app.services.report_job_service.refund_report", AsyncMock(return_value=False)):
        yield fake


@pytest.fixture
def fake_job_queue_redis():
    """In-memory Redis compatible with job_queue_service lpush/brpop (see tests/conftest)."""
    import redis

    return redis.Redis()


@pytest.fixture
def mock_report_firestore_docs():
    async def get_document(collection: str, doc_id: str):
        if collection == "users":
            if doc_id == _TEST_USER_ID:
                return {"organizationId": _TEST_ORG_ID, "email": "test@example.com"}
            if doc_id == _OTHER_USER_ID:
                return {"organizationId": _TEST_ORG_ID, "email": "other@example.com"}
        if collection == "organizations" and doc_id == _TEST_ORG_ID:
            return {"subscriptionId": "sub-integration-1"}
        if collection == "subscriptions" and doc_id == "sub-integration-1":
            return {"planType": "premium"}
        if collection == "projects":
            return {"userId": _TEST_USER_ID}
        return None

    async def query_documents(*_args, **_kwargs):
        return []

    return get_document, query_documents


@pytest.fixture
def report_test_user():
    from app.models.user import User

    return User(
        userId=_TEST_USER_ID,
        email="test@example.com",
        firstName="Test",
        lastName="User",
        phoneNumber="5550000000",
        organizationName="Test Org",
        isActive=True,
        organizationId=_TEST_ORG_ID,
    )


@pytest.fixture
def report_other_user():
    from app.models.user import User

    return User(
        userId=_OTHER_USER_ID,
        email="other@example.com",
        firstName="Other",
        lastName="User",
        phoneNumber="5550000001",
        organizationName="Test Org",
        isActive=True,
        organizationId=_TEST_ORG_ID,
    )


@pytest.fixture
def report_app(report_db_session, report_test_user, mock_report_firestore_docs):
    """Reports-only ASGI app — does not import app.main or geopandas."""
    from app.core.auth import get_current_user
    from app.core.database import get_db
    from app.core.subscription_auth import check_subscription_or_basic

    fastapi_app = get_slim_reports_app()
    get_document, query_documents = mock_report_firestore_docs

    def _override_get_db():
        try:
            yield report_db_session
        finally:
            pass

    async def _override_user():
        return report_test_user

    async def _subscription_ok():
        return {"plan": "premium"}

    fastapi_app.dependency_overrides[get_db] = _override_get_db
    fastapi_app.dependency_overrides[get_current_user] = _override_user
    fastapi_app.dependency_overrides[check_subscription_or_basic] = _subscription_ok

    wallet_patch = patch(
        "app.services.wallet_service.wallet_service.get_or_create_wallet",
        new=AsyncMock(return_value=MagicMock(credits=10)),
    )
    deduct_patch = patch(
        "app.services.wallet_service.wallet_service.deduct_credit",
        new=AsyncMock(return_value=(True, "ok", None)),
    )
    db_patch = patch(
        "app.services.fb_db_service.DatabaseService.get_document",
        side_effect=get_document,
    )
    query_patch = patch(
        "app.services.fb_db_service.DatabaseService.query_documents",
        side_effect=query_documents,
    )

    with wallet_patch, deduct_patch, db_patch, query_patch:
        yield fastapi_app

    fastapi_app.dependency_overrides.clear()


@pytest.fixture
async def report_client(report_app) -> AsyncGenerator:
    from httpx import ASGITransport, AsyncClient

    transport = ASGITransport(app=report_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.fixture(scope="module")
def report_generator_module():
    """Load report_generator without pulling geopandas via full_report_data."""
    fake_full_report = MagicMock()
    fake_full_report.FullReportRequest = MagicMock
    fake_full_report._load_project_context = AsyncMock(
        return_value=({}, "TX", "County", "solar", []),
    )

    async def _noop_events(*_args, **_kwargs):
        if False:
            yield ""

    fake_full_report.generate_report_events = _noop_events
    sys.modules.setdefault("app.api.v1.endpoints.full_report_data", fake_full_report)

    from app.workers import report_generator as mod

    return mod


@pytest.fixture
def enqueue_spy(fake_job_queue_redis):
    """Route enqueue/dequeue through in-memory FakeRedis."""
    with patch(
        "app.services.job_queue_service._get_redis_client",
        return_value=fake_job_queue_redis,
    ):
        yield []
