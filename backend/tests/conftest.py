"""
Shared pytest fixtures for the EPSA backend.

Environment and Firebase stubs are applied at import time so ``app.main`` can load
without production credentials.
"""

from __future__ import annotations

import os
import sys
import types
from pathlib import Path
from typing import AsyncGenerator, Generator
from unittest.mock import MagicMock

import pytest

_BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))


def _db_tests_enabled() -> bool:
    return (os.getenv("EPSA_RUN_DB_TESTS") or "").strip().lower() in {"1", "true", "yes", "y", "on"}


def _configure_test_env() -> None:
    os.environ.setdefault("APP_ENV", "test")
    os.environ.setdefault("NODE_ENV", "test")
    os.environ.setdefault("SENTRY_ENVIRONMENT", "development")
    os.environ.setdefault("SENTRY_DSN", "")
    os.environ.setdefault("RATE_LIMIT_ENABLED", "false")
    os.environ.setdefault("JWT_SECRET_KEY", "pytest-secret-key-not-for-production")
    os.environ.setdefault("FIREBASE_PROJECT_ID", "epsa-test")
    os.environ.setdefault("FIREBASE_STORAGE_BUCKET", "epsa-test.appspot.com")
    os.environ.setdefault("FIREBASE_CREDENTIALS_PATH", "")
    if _db_tests_enabled():
        return  # DB tests connect with the real settings from backend/.env.
    os.environ.setdefault("POSTGRES_USER", "test")
    os.environ.setdefault("POSTGRES_PASSWORD", "test")
    os.environ.setdefault("POSTGRES_HOST", "localhost")
    os.environ.setdefault("POSTGRES_PORT", "5432")
    os.environ.setdefault("POSTGRES_DB", "test")


def _install_psycopg2_stub() -> None:
    """Allow SQLAlchemy to construct a Postgres engine without a local psycopg2 install."""
    if "psycopg2" in sys.modules or _db_tests_enabled():
        return

    class _Psycopg2OperationalError(Exception):
        pass

    class _Psycopg2InterfaceError(Exception):
        pass

    psycopg2 = MagicMock()
    psycopg2.OperationalError = _Psycopg2OperationalError
    psycopg2.InterfaceError = _Psycopg2InterfaceError
    psycopg2.extensions = MagicMock()
    psycopg2.extras = MagicMock()
    sys.modules["psycopg2"] = psycopg2
    sys.modules["psycopg2.extensions"] = psycopg2.extensions
    sys.modules["psycopg2.extras"] = psycopg2.extras


def _install_firebase_stubs() -> None:
    if "firebase_admin" in sys.modules:
        return

    firebase_admin = MagicMock()
    firebase_admin._apps = {"[DEFAULT]": MagicMock()}

    credentials = MagicMock()
    firestore = MagicMock()
    auth = MagicMock()

    firebase_admin.credentials = credentials
    firebase_admin.firestore = firestore
    firebase_admin.auth = auth

    sys.modules["firebase_admin"] = firebase_admin
    sys.modules["firebase_admin.credentials"] = credentials
    sys.modules["firebase_admin.firestore"] = firestore
    sys.modules["firebase_admin.auth"] = auth


def _install_redis_stub() -> None:
    if "redis" in sys.modules:
        return

    redis_mod = MagicMock()

    class _RedisConnError(Exception):
        pass

    class _RedisAuthError(Exception):
        pass

    class FakeRedis:
        def __init__(self, **kwargs):
            self._data = {}

        def ping(self):
            raise _RedisConnError("Redis unavailable in unit tests")

        def get(self, key):
            return self._data.get(key)

        def setex(self, key, ttl, value):
            self._data[key] = value

        def delete(self, *keys):
            for key in keys:
                self._data.pop(key, None)

        def lpush(self, queue, value):
            self._data.setdefault(queue, [])
            self._data[queue].insert(0, value)

        def brpop(self, queue, timeout=0):
            items = self._data.get(queue) or []
            if items:
                value = items.pop()
                return (queue, value)
            return None

        def pipeline(self):
            return self

        def execute(self):
            return (None, None)

    redis_mod.Redis = FakeRedis
    redis_mod.AuthenticationError = _RedisAuthError
    redis_mod.ConnectionError = _RedisConnError
    sys.modules["redis"] = redis_mod


def _ensure_stub_module(name: str) -> types.ModuleType:
    if name in sys.modules:
        return sys.modules[name]
    mod = types.ModuleType(name)
    sys.modules[name] = mod
    return mod


def _install_optional_heavy_import_stubs() -> None:
    """Stubs for PDF/plotting deps when optional packages are not installed (CI installs real deps)."""
    try:
        import squarify  # noqa: F401
    except ImportError:
        _ensure_stub_module("squarify")
    try:
        import matplotlib  # noqa: F401
    except ImportError:
        _ensure_stub_module("matplotlib")
        _ensure_stub_module("matplotlib.pyplot")
        _ensure_stub_module("matplotlib.patches")
        _ensure_stub_module("matplotlib.font_manager")
    try:
        import plotly  # noqa: F401
    except ImportError:
        _install_plotly_stub()


def _install_plotly_stub() -> None:
    if "plotly" in sys.modules:
        return
    plotly = MagicMock()
    plotly.graph_objects = MagicMock()
    plotly.subplots = MagicMock()
    sys.modules["plotly"] = plotly
    sys.modules["plotly.graph_objects"] = plotly.graph_objects
    sys.modules["plotly.subplots"] = plotly.subplots


def _install_stripe_stub() -> None:
    if "stripe" in sys.modules:
        return
    stripe_mod = MagicMock()
    stripe_mod.error = MagicMock()
    stripe_mod.error.SignatureVerificationError = type(
        "SignatureVerificationError", (Exception,), {}
    )
    stripe_mod.Webhook = MagicMock()
    sys.modules["stripe"] = stripe_mod


def _install_twilio_stub() -> None:
    if "twilio" in sys.modules:
        return
    twilio = MagicMock()
    twilio.rest = MagicMock()
    twilio.rest.Client = MagicMock()
    sys.modules["twilio"] = twilio
    sys.modules["twilio.rest"] = twilio.rest


_configure_test_env()
_install_psycopg2_stub()
_install_firebase_stubs()
_install_redis_stub()
_install_optional_heavy_import_stubs()
_install_stripe_stub()
_install_twilio_stub()


@pytest.fixture
def mock_current_user():
    from app.models.user import User

    return User(
        userId="test-user-id",
        email="test@example.com",
        firstName="Test",
        lastName="User",
        phoneNumber="5550000000",
        organizationName="Test Org",
        isActive=True,
        organizationId="test-org-id",
    )


@pytest.fixture
def mock_firestore():
    """Mock Firestore client for tests that touch Firebase."""
    client = MagicMock()
    doc = MagicMock()
    doc.exists = False
    doc.to_dict.return_value = {}
    client.collection.return_value.document.return_value.get.return_value = doc
    client.collection.return_value.where.return_value.limit.return_value.stream.return_value = []
    return client


@pytest.fixture
def mock_redis():
    return MagicMock()


@pytest.fixture
def mock_stripe():
    stripe = MagicMock()
    stripe.Webhook.construct_event.return_value = {"id": "evt_test", "type": "checkout.session.completed"}
    return stripe


@pytest.fixture
def db_session():
    """In-memory SQLite session for tests that need SQLAlchemy (no Postgres)."""
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = Session()
    try:
        yield session
    finally:
        session.close()


def _apply_auth_and_db_overrides(fastapi_app, mock_current_user, db_session):
    from app.core.auth import get_current_user
    from app.core.database import get_db

    async def _override_current_user():
        return mock_current_user

    def _override_get_db():
        try:
            yield db_session
        finally:
            pass

    fastapi_app.dependency_overrides[get_current_user] = _override_current_user
    fastapi_app.dependency_overrides[get_db] = _override_get_db


@pytest.fixture
def minimal_app(mock_current_user, db_session):
    """Small FastAPI app for dependency-override smoke tests (no heavy routers)."""
    from fastapi import Depends, FastAPI

    from app.core.auth import get_current_user
    from app.models.user import User

    fastapi_app = FastAPI(title="EPSA Backend Test")

    @fastapi_app.get("/")
    async def root():
        return "Welcome to EPSA Backend! Your server is up and running smoothly"

    @fastapi_app.get("/whoami")
    async def whoami(user: User = Depends(get_current_user)):
        return {"userId": user.userId}

    _apply_auth_and_db_overrides(fastapi_app, mock_current_user, db_session)
    yield fastapi_app
    fastapi_app.dependency_overrides.clear()


@pytest.fixture
def app(mock_current_user, db_session):
    """Full production app; requires backend/requirements.txt (same as CI)."""
    pytest.importorskip("geopandas")
    pytest.importorskip("twilio")

    from app.main import app as fastapi_app

    _apply_auth_and_db_overrides(fastapi_app, mock_current_user, db_session)
    yield fastapi_app
    fastapi_app.dependency_overrides.clear()


@pytest.fixture
async def async_client(app) -> AsyncGenerator:
    from httpx import ASGITransport, AsyncClient

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.fixture
async def minimal_async_client(minimal_app) -> AsyncGenerator:
    from httpx import ASGITransport, AsyncClient

    transport = ASGITransport(app=minimal_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client
