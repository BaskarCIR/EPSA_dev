"""Unit tests for parcel search Redis job service."""

from app.services.parcel_search_job_service import (
    JOB_STATUS_QUEUED,
    JOB_STATUS_STREAMING,
    ParcelSearchJobService,
    compute_filters_hash,
    lookup_key,
)


class FakeRedis:
    def __init__(self):
        self.store = {}
        self._pipe_buffer = None

    def get(self, key):
        return self.store.get(key)

    def set(self, key, value, ex=None):
        if self._pipe_buffer is not None:
            self._pipe_buffer.append((key, value))
        else:
            self.store[key] = value

    def delete(self, *keys):
        for key in keys:
            self.store.pop(key, None)

    def expire(self, key, ttl):
        return True

    def pipeline(self):
        self._pipe_buffer = []
        return self

    def execute(self):
        for key, value in self._pipe_buffer or []:
            self.store[key] = value
        self._pipe_buffer = None
        return True

    def scan_iter(self, match=None):
        prefix = match.replace("*", "") if match else ""
        for key in list(self.store.keys()):
            if key.startswith(prefix.rstrip("*")):
                yield key


def test_compute_filters_hash_stable():
    h1 = compute_filters_hash({"minAcres": 5}, {"type": "Polygon"})
    h2 = compute_filters_hash({"minAcres": 5}, {"type": "Polygon"})
    assert h1 == h2
    assert len(h1) == 64


def test_create_and_read_page():
    redis = FakeRedis()
    svc = ParcelSearchJobService(client=redis)
    job_id = svc.create_job(
        user_id="user-1",
        state="MA",
        county="Berkshire",
        filters_hash="abc123",
    )
    meta = svc.get_meta(job_id)
    assert meta["status"] == JOB_STATUS_QUEUED
    assert meta["user_id"] == "user-1"

    rows = [{"objectid": 1, "acres": 10.0}]
    svc.write_page(job_id, 0, rows)
    assert svc.read_page(job_id, 0) == rows


def test_find_reusable_job():
    redis = FakeRedis()
    svc = ParcelSearchJobService(client=redis)
    fh = "hash1"
    job_id = svc.create_job(
        user_id="u1",
        state="CA",
        county="San Diego",
        filters_hash=fh,
        supersede_existing=False,
    )
    svc.update_meta(job_id, status=JOB_STATUS_STREAMING)
    lk = lookup_key("u1", "CA", "San Diego", fh)
    redis.set(lk, job_id)
    assert svc.find_reusable_job("u1", "CA", "San Diego", fh) == job_id
