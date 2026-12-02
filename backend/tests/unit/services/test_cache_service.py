"""Unit tests for CacheService key generation and in-memory fallback."""

from app.services.cache_service import CacheService


def test_generate_key_is_stable_for_same_inputs():
    svc = CacheService()
    k1 = svc.generate_key("full_report", "v2", "proj-1", "TX", "hash-abc")
    k2 = svc.generate_key("full_report", "v2", "proj-1", "TX", "hash-abc")
    assert k1 == k2
    assert len(k1) == 32


def test_generate_key_differs_when_kwargs_change():
    svc = CacheService()
    k1 = svc.generate_key("prefix", project_id="a")
    k2 = svc.generate_key("prefix", project_id="b")
    assert k1 != k2


def test_set_and_get_via_fallback_cache():
    svc = CacheService()
    svc.redis_available = False
    svc.fallback_cache = svc.fallback_cache or __import__(
        "app.services.cache_service", fromlist=["LRUCache"]
    ).LRUCache(maxsize=10)

    assert svc.set("unit-test-key", {"ok": True}, ttl=60) is True
    assert svc.get("unit-test-key") == {"ok": True}
