"""Redis-leased job queue: claim, heartbeat, cancel, release, finish and the reaper.

Runs against a real Redis (database 15, flushed per test); skipped when none is reachable.
"""

import importlib
import sys

import pytest

from app.services import report_job_lease as lease


@pytest.fixture
def real_redis():
    """tests/conftest.py stubs ``redis``; use the real package while this test runs."""
    def take():
        return {n: m for n, m in sys.modules.items() if n == "redis" or n.startswith("redis.")}

    stub = take()
    for name in stub:
        del sys.modules[name]
    try:
        yield importlib.import_module("redis")
    except ImportError:
        pytest.skip("redis package not installed")
    finally:
        for name in take():
            del sys.modules[name]
        sys.modules.update(stub)


@pytest.fixture
def r(monkeypatch, real_redis):
    from app.core.config import settings

    client = real_redis.Redis(host=settings.REDIS_HOST, port=settings.REDIS_PORT, db=15,
                         password=(settings.REDIS_PASSWORD or None), decode_responses=True,
                         socket_connect_timeout=1)
    try:
        client.ping()
    except Exception as exc:
        pytest.skip(f"no local Redis: {exc}")
    client.flushdb()
    monkeypatch.setattr(lease, "_redis", lambda: client)
    monkeypatch.setattr(lease, "ORPHAN_GRACE_SECONDS", 0)
    yield client
    client.flushdb()


def test_claim_heartbeat_finish(r):
    assert lease.push(lease.REPORT, "j1")
    job = lease.claim(lease.REPORT, "w1", timeout=1)
    assert job["id"] == "j1" and job["attempts"] == 1
    assert r.lrange("report_jobs:processing", 0, -1) == ["j1"]
    assert lease.heartbeat(lease.REPORT, "j1", "w1") == "ok"
    assert lease.heartbeat(lease.REPORT, "j1", "w2") == "lost"
    assert lease.finish(lease.REPORT, "j1", "w1")
    assert r.lrange("report_jobs:processing", 0, -1) == []
    assert lease.heartbeat(lease.REPORT, "j1", "w1") == "lost"
    assert lease.claim(lease.REPORT, "w1", timeout=1) is None


def test_cancel_before_and_during(r):
    lease.push(lease.REPORT, "queued-one")
    assert lease.request_cancel(lease.REPORT, "queued-one") == "dequeued"
    assert r.llen("report_jobs") == 0

    lease.push(lease.REPORT, "running")
    lease.claim(lease.REPORT, "w1", timeout=1)
    assert lease.request_cancel(lease.REPORT, "running") == "requested"
    assert lease.heartbeat(lease.REPORT, "running", "w1") == "cancel"


def test_release_returns_job_without_spending_an_attempt(r):
    lease.push(lease.REPORT, "j1")
    lease.push(lease.REPORT, "j2")
    lease.claim(lease.REPORT, "w1", timeout=1)  # takes j1 (first in)
    assert lease.release(lease.REPORT, "j1", "w1")
    again = lease.claim(lease.REPORT, "w2", timeout=1)
    assert again["id"] == "j1" and again["attempts"] == 1  # back at the front, attempt not spent


def test_reaper_requeues_then_fails_after_max_attempts(r):
    lease.push(lease.REPORT, "j1")
    for attempt in range(1, lease.MAX_ATTEMPTS + 1):
        job = lease.claim(lease.REPORT, f"w{attempt}", timeout=1)
        assert job["id"] == "j1" and job["attempts"] == attempt
        r.delete("report_jobs:lease:j1")  # the worker died: its lease expired
        assert lease.reap(lease.REPORT) == []  # first sighting only marks it
        outcome = lease.reap(lease.REPORT)
        expected = "queued" if attempt < lease.MAX_ATTEMPTS else "failed"
        assert outcome == [("j1", expected)]
        assert lease.heartbeat(lease.REPORT, "j1", f"w{attempt}") == "lost"  # the zombie must stop
    assert r.llen("report_jobs") == 0 and r.llen("report_jobs:processing") == 0


def test_reaper_leaves_live_jobs_alone(r):
    lease.push(lease.EXPORT, "e1")
    lease.claim(lease.EXPORT, "w1", timeout=1)
    assert lease.reap(lease.EXPORT) == [] and lease.reap(lease.EXPORT) == []
    assert lease.is_tracked(lease.EXPORT, "e1")


def test_in_flight_state(r):
    lease.push(lease.REPORT, "j1")
    lease.claim(lease.REPORT, "w1", timeout=1)
    lease.set_state(lease.REPORT, "j1", stage="capturing_maps", failed_sections=["hurricanes"])
    state = lease.job_state(lease.REPORT, "j1")
    assert state["stage"] == "capturing_maps" and state["failed_sections"] == ["hurricanes"]
    assert state["heartbeat_at"] and not state["cancel"]
