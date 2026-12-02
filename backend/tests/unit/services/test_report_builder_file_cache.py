"""The report file cache keeps recent files within its size limit."""

from app.services.report_builder import storage


def test_cache_returns_files_and_evicts_least_recent():
    cache = storage._ByteCache(max_bytes=100)
    cache.put("a", b"x" * 20)
    cache.put("b", b"y" * 20)
    assert cache.get("a") == b"x" * 20  # "a" is now the most recent
    for key in "cdef":
        cache.put(key, b"z" * 20)
    assert cache.get("b") is None  # least recent, evicted
    assert cache.get("a") == b"x" * 20


def test_cache_skips_files_too_big_to_share_it():
    cache = storage._ByteCache(max_bytes=100)
    cache.put("big", b"x" * 60)
    assert cache.get("big") is None


def test_firebase_store_reads_once_then_from_cache(monkeypatch):
    storage._FILE_CACHE.clear()
    calls = []

    class FakeStorage:
        def get_file_by_path(self, path):
            calls.append(path)
            return b"jpeg-bytes"

        def upload_bytes_to_path(self, data, path, content_type):
            calls.append(("put", path))

    store = storage.FirebaseReportFileStore.__new__(storage.FirebaseReportFileStore)
    store._storage = FakeStorage()
    assert store.get("report_builder/p/1.jpg") == b"jpeg-bytes"
    assert store.get("report_builder/p/1.jpg") == b"jpeg-bytes"
    assert calls == ["report_builder/p/1.jpg"]
    store.put("report_builder/p/2.jpg", b"new")
    assert store.get("report_builder/p/2.jpg") == b"new"  # served from the upload, no download
    assert calls == ["report_builder/p/1.jpg", ("put", "report_builder/p/2.jpg")]
    storage._FILE_CACHE.clear()
