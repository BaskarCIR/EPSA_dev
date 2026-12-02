"""Unit tests for Firebase Storage security helpers (signed URLs, no public tokens)."""

from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest

from app.services.storage_service import (
    REPORT_DOWNLOAD_URL_SECONDS,
    REPORT_VIEW_URL_SECONDS,
    SIGNED_URL_MAX_SECONDS,
    StorageService,
)


@pytest.fixture
def storage_with_mock_bucket():
    svc = StorageService.__new__(StorageService)
    bucket = MagicMock()
    svc._bucket = bucket
    return svc, bucket


def test_signed_url_ttl_constants():
    assert SIGNED_URL_MAX_SECONDS == 7 * 24 * 60 * 60
    assert REPORT_DOWNLOAD_URL_SECONDS == 5 * 60
    assert REPORT_VIEW_URL_SECONDS == 3600


def test_upload_file_sets_ownership_metadata_without_download_token(storage_with_mock_bucket):
    svc, bucket = storage_with_mock_bucket
    blob = MagicMock()
    bucket.blob.return_value = blob

    filename = svc.upload_file(
        b"%PDF",
        "proj_report.pdf",
        "application/pdf",
        user_id="user-1",
        organization_id="org-1",
    )

    assert filename == "proj_report.pdf"
    bucket.blob.assert_called_once_with("reports/proj_report.pdf")
    blob.upload_from_string.assert_called_once_with(b"%PDF", content_type="application/pdf")
    assert blob.metadata == {"userId": "user-1", "organizationId": "org-1"}
    blob.patch.assert_not_called()


def test_upload_bytes_to_path_does_not_set_download_token(storage_with_mock_bucket):
    svc, bucket = storage_with_mock_bucket
    blob = MagicMock()
    bucket.blob.return_value = blob

    path = svc.upload_bytes_to_path(b"{}", "projects/p1/reports/j1/report.json", "application/json")

    assert path == "projects/p1/reports/j1/report.json"
    blob.upload_from_string.assert_called_once()
    blob.patch.assert_not_called()


def test_get_signed_url_uses_report_view_default(storage_with_mock_bucket):
    svc, bucket = storage_with_mock_bucket
    blob = MagicMock()
    blob.exists.return_value = True
    blob.generate_signed_url.return_value = "https://signed.example/view"
    bucket.blob.return_value = blob

    url = svc.get_signed_url("projects/p1/reports/j1/sections/a.json")

    assert url == "https://signed.example/view"
    blob.generate_signed_url.assert_called_once_with(
        expiration=timedelta(seconds=REPORT_VIEW_URL_SECONDS),
        method="GET",
    )


def test_get_signed_url_honors_download_ttl(storage_with_mock_bucket):
    svc, bucket = storage_with_mock_bucket
    blob = MagicMock()
    blob.exists.return_value = True
    blob.generate_signed_url.return_value = "https://signed.example/download"
    bucket.blob.return_value = blob

    url = svc.get_signed_url(
        "projects/p1/reports/j1/exports/report.pdf",
        expiration_seconds=REPORT_DOWNLOAD_URL_SECONDS,
        response_disposition='attachment; filename="report.pdf"',
    )

    assert url == "https://signed.example/download"
    blob.generate_signed_url.assert_called_once_with(
        expiration=timedelta(seconds=REPORT_DOWNLOAD_URL_SECONDS),
        method="GET",
        response_disposition='attachment; filename="report.pdf"',
    )
