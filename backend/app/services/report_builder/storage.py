"""Files used by appendix reports: uploaded maps, KMZ layers and map snapshots.

Stored in Firebase Storage under ``report_builder/{project_id}/{file_id}``
(template logos under ``report_builder/templates/{template_id}/{file_id}``).
The ``file_id`` is a random hex name plus a fixed extension, so it can't be
used to reach any other path.
"""

from __future__ import annotations

import logging
import re
import threading
import uuid
from collections import OrderedDict
from typing import Dict, Optional, Protocol, Tuple

FILE_TYPES: Dict[str, Tuple[str, str]] = {
    # extension: (content type, what it is used for)
    "png": ("image/png", "image"),
    "jpg": ("image/jpeg", "image"),
    "pdf": ("application/pdf", "image"),
    "kmz": ("application/vnd.google-earth.kmz", "layer"),
    "kml": ("application/vnd.google-earth.kml+xml", "layer"),
}
MAX_FILE_BYTES = 25 * 1024 * 1024
_FILE_ID = re.compile(r"^[0-9a-f]{32}\.(png|jpg|pdf|kmz|kml)$")
_SCOPE_ID = re.compile(r"^[A-Za-z0-9_-]{1,128}$")


logger = logging.getLogger(__name__)


class FileStoreError(Exception):
    """The file doesn't exist, or the reference is invalid (a 404 / 400 for the client)."""


class FileStoreUnavailable(FileStoreError):
    """Storage refused or failed (credentials, permissions, bucket, network): not the client's fault.

    Kept apart from a missing file so it isn't reported as "File not found" (a 404 hid a
    misconfigured bucket in production) and is logged with its real cause.
    """


def extension_for(filename: str, content_type: str) -> Optional[str]:
    name = (filename or "").lower()
    ext = name.rsplit(".", 1)[-1] if "." in name else ""
    if ext == "jpeg":
        ext = "jpg"
    if ext in FILE_TYPES:
        return ext
    for key, (ctype, _) in FILE_TYPES.items():
        if content_type == ctype:
            return key
    return None


def new_file_id(ext: str) -> str:
    return f"{uuid.uuid4().hex}.{ext}"


def content_type_for(file_id_or_path: str) -> str:
    return FILE_TYPES[file_id_or_path.rsplit(".", 1)[-1]][0]


def _check(scope_id: str, file_id: str) -> None:
    if not _SCOPE_ID.match(scope_id or "") or not _FILE_ID.match(file_id or ""):
        raise FileStoreError("Invalid file reference")


def project_file_path(project_id: str, file_id: str) -> str:
    _check(project_id, file_id)
    return f"report_builder/{project_id}/{file_id}"


def template_file_path(template_id: str, file_id: str) -> str:
    _check(template_id, file_id)
    return f"report_builder/templates/{template_id}/{file_id}"


# Kept for callers that only deal with projects.
storage_path = project_file_path


class ReportFileStore(Protocol):
    def put(self, path: str, data: bytes) -> None: ...

    def get(self, path: str) -> bytes: ...


class _ByteCache:
    """A small thread-safe LRU of file bytes, bounded by total size.

    Report files never change once written (every upload gets a new random
    ``file_id``), so a cached copy can't go stale. Previews and exports read
    the same map pictures again and again; each Firebase download is ~2 s.
    """

    def __init__(self, max_bytes: int) -> None:
        self._max = max_bytes
        self._size = 0
        self._items: "OrderedDict[str, bytes]" = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key: str) -> Optional[bytes]:
        with self._lock:
            data = self._items.get(key)
            if data is not None:
                self._items.move_to_end(key)
            return data

    def put(self, key: str, data: bytes) -> None:
        if len(data) > self._max // 4:
            return  # one huge file shouldn't empty the cache
        with self._lock:
            old = self._items.pop(key, None)
            if old is not None:
                self._size -= len(old)
            self._items[key] = data
            self._size += len(data)
            while self._size > self._max and self._items:
                _, evicted = self._items.popitem(last=False)
                self._size -= len(evicted)

    def clear(self) -> None:
        with self._lock:
            self._items.clear()
            self._size = 0


# About 300 map pictures at ~650 KB.
_FILE_CACHE = _ByteCache(200 * 1024 * 1024)


class FirebaseReportFileStore:
    """Default store backed by the app's Firebase Storage bucket (with an in-memory read cache)."""

    def __init__(self) -> None:
        from app.services.storage_service import StorageService

        self._storage = StorageService.get_instance()

    def put(self, path: str, data: bytes) -> None:
        try:
            self._storage.upload_bytes_to_path(data, path, content_type_for(path))
        except Exception as exc:  # noqa: BLE001 - credentials, permissions, network
            logger.exception("Report Builder: could not write %s to bucket %s", path, self._bucket_name())
            raise FileStoreUnavailable(f"File storage could not be written ({type(exc).__name__})") from exc
        _FILE_CACHE.put(path, data)  # a map just captured is previewed right after

    def get(self, path: str) -> bytes:
        cached = _FILE_CACHE.get(path)
        if cached is not None:
            return cached
        try:
            data = self._storage.get_file_by_path(path)
        except Exception as exc:  # noqa: BLE001 - missing blob, permissions, network
            if type(exc).__name__ == "NotFound":
                logger.warning("Report Builder: %s is not in bucket %s", path, self._bucket_name())
                raise FileStoreError("File not found") from exc
            logger.exception("Report Builder: could not read %s from bucket %s", path, self._bucket_name())
            raise FileStoreUnavailable(f"File storage could not be read ({type(exc).__name__})") from exc
        _FILE_CACHE.put(path, data)
        return data

    def _bucket_name(self) -> str:
        bucket = getattr(self._storage, "_bucket", None)
        return getattr(bucket, "name", "?")


class MemoryReportFileStore:
    """In-memory store for tests."""

    def __init__(self) -> None:
        self.files: Dict[str, bytes] = {}

    def put(self, path: str, data: bytes) -> None:
        self.files[path] = data

    def get(self, path: str) -> bytes:
        try:
            return self.files[path]
        except KeyError as exc:
            raise FileStoreError("File not found") from exc
