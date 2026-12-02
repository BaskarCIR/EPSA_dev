"""A missing report file is a 404; a storage failure (permissions, bucket, network) is not
reported as "File not found" and is logged with its cause."""

import pytest
from google.api_core.exceptions import Forbidden, NotFound

from app.services.report_builder import storage as st


class _FakeStorage:
    def __init__(self, error):
        self.error = error
        self._bucket = type("B", (), {"name": "test-bucket"})()

    def get_file_by_path(self, path):
        raise self.error

    def upload_bytes_to_path(self, data, path, content_type):
        raise self.error


def _store(error):
    store = st.FirebaseReportFileStore.__new__(st.FirebaseReportFileStore)
    store._storage = _FakeStorage(error)
    return store


PATH = "report_builder/proj1/0123456789abcdef0123456789abcdef.jpg"


def test_missing_file_is_not_found(caplog):
    st._FILE_CACHE.clear()
    with pytest.raises(st.FileStoreError) as err:
        _store(NotFound("no such object")).get(PATH)
    assert not isinstance(err.value, st.FileStoreUnavailable)
    assert "test-bucket" in caplog.text


@pytest.mark.parametrize("error", [Forbidden("no storage.objects.get"), ConnectionError("reset")])
def test_storage_failure_is_unavailable_and_logged(error, caplog):
    st._FILE_CACHE.clear()
    with pytest.raises(st.FileStoreUnavailable) as err:
        _store(error).get(PATH)
    assert type(error).__name__ in str(err.value)
    assert "could not read" in caplog.text and PATH in caplog.text


def test_failed_upload_is_unavailable():
    with pytest.raises(st.FileStoreUnavailable):
        _store(Forbidden("no storage.objects.create")).put(PATH, b"x")
