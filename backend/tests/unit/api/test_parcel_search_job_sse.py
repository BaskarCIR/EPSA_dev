"""Tests for parcel search SSE streaming helpers."""

from app.services.parcel_search_job_runner import max_pages_to_stream
from app.services.parcel_search_job_service import (
    PARCEL_SEARCH_MAX_STREAM_PARCELS,
    PARCEL_SEARCH_PAGE_SIZE,
)


def test_max_pages_to_stream_caps_at_5000_parcels():
    assert max_pages_to_stream(35) == 10
    assert max_pages_to_stream(3) == 3
    assert max_pages_to_stream(0) == 0


def test_max_pages_constants():
    assert PARCEL_SEARCH_MAX_STREAM_PARCELS == 5000
    assert PARCEL_SEARCH_PAGE_SIZE == 500
