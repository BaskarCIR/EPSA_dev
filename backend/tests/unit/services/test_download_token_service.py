"""Unit tests for short-lived report download tokens."""

from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest
from fastapi import Request

from app.services.download_token_service import (
    REPORT_DOWNLOAD_TOKEN_TTL_SECONDS,
    build_download_url,
    consume_download_token,
    create_download_token,
)


@pytest.fixture
def mock_request():
    req = MagicMock(spec=Request)
    req.url.scheme = "https"
    req.headers = {"host": "epsa.app", "x-forwarded-proto": "https"}
    return req


def test_create_and_consume_download_token():
    with patch("app.services.download_token_service.cache_service") as cache:
        cache.set.return_value = True
        cache.get.return_value = {
            "storage_path": "reports/a.pdf",
            "user_id": "user-1",
            "disposition": 'attachment; filename="a.pdf"',
        }
        cache.delete.return_value = True

        token, expires_at = create_download_token(
            storage_path="reports/a.pdf",
            user_id="user-1",
            disposition='attachment; filename="a.pdf"',
        )

        assert token
        assert expires_at > datetime.now(timezone.utc)
        cache.set.assert_called_once()
        assert cache.set.call_args.kwargs["ttl"] == REPORT_DOWNLOAD_TOKEN_TTL_SECONDS

        payload = consume_download_token(token)
        assert payload["storage_path"] == "reports/a.pdf"
        cache.delete.assert_called_once()


def test_consume_download_token_is_single_use():
    with patch("app.services.download_token_service.cache_service") as cache:
        cache.get.return_value = None
        assert consume_download_token("missing") is None


def test_build_download_url_uses_backend_prefix_in_production(mock_request):
    url = build_download_url(mock_request, "abc123")
    assert url == "/backend/api/v1/reports/file/abc123"


def test_build_download_url_uses_api_prefix_in_local_dev():
    req = MagicMock(spec=Request)
    req.headers = {"host": "localhost:8000"}
    url = build_download_url(req, "abc123")
    assert url == "/api/v1/reports/file/abc123"


def test_build_download_url_honors_public_api_base_env(mock_request):
    with patch.dict("os.environ", {"PUBLIC_API_BASE_URL": "https://epsa.app/backend/api/v1"}):
        url = build_download_url(mock_request, "tok")
    assert url == "https://epsa.app/backend/api/v1/reports/file/tok"
