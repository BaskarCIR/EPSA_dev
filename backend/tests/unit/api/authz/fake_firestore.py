"""Small in-memory Firestore used by the authorization tests.

Every place the backend reaches Firestore (``firestore.client()`` per request,
``fb_db_service.db``, ``storage_access._firestore_db``, service ``self.db``)
ends up on the same stubbed ``firebase_admin.firestore.client.return_value``
(see tests/conftest.py), so routing that object's ``collection`` to this fake
puts the whole app on one store. Writes are recorded so a test can prove user
B's request didn't touch user A's documents.
"""
from __future__ import annotations

import uuid
from collections import namedtuple
from unittest.mock import MagicMock

FieldFilter = namedtuple("FieldFilter", "field_path op_string value")

_OPS = {
    "==": lambda a, b: a == b,
    "!=": lambda a, b: a != b,
    "in": lambda a, b: a in (b or []),
    "not-in": lambda a, b: a not in (b or []),
    "array_contains": lambda a, b: isinstance(a, list) and b in a,
    "array-contains": lambda a, b: isinstance(a, list) and b in a,
    ">": lambda a, b: a is not None and a > b,
    ">=": lambda a, b: a is not None and a >= b,
    "<": lambda a, b: a is not None and a < b,
    "<=": lambda a, b: a is not None and a <= b,
}


class FakeSnapshot:
    def __init__(self, db, path, doc_id, data):
        self.id = doc_id
        self._data = data
        self.exists = data is not None
        self.reference = FakeDocument(db, path, doc_id)

    def to_dict(self):
        return dict(self._data) if self._data is not None else None

    def get(self, field):
        return (self._data or {}).get(field)


class FakeDocument:
    def __init__(self, db, path, doc_id):
        self._db, self._path, self.id = db, path, doc_id

    @property
    def path(self):
        return f"{self._path}/{self.id}"

    def _docs(self):
        return self._db.store.setdefault(self._path, {})

    def get(self, *args, **kwargs):
        return FakeSnapshot(self._db, self._path, self.id, self._docs().get(self.id))

    def set(self, data, merge=False):
        self._db.writes.append(("set", self._path, self.id))
        current = self._docs().get(self.id) or {}
        self._docs()[self.id] = {**current, **dict(data)} if merge else dict(data)

    def create(self, data):
        self.set(data)

    def update(self, data):
        self._db.writes.append(("update", self._path, self.id))
        self._docs().setdefault(self.id, {}).update(dict(data))

    def delete(self):
        self._db.writes.append(("delete", self._path, self.id))
        self._docs().pop(self.id, None)

    def collection(self, name):
        return FakeCollection(self._db, f"{self._path}/{self.id}/{name}")


class FakeCollection:
    def __init__(self, db, path, filters=(), limit=None):
        self._db, self._path, self._filters, self._limit = db, path, list(filters), limit

    @property
    def id(self):
        return self._path.rsplit("/", 1)[-1]

    def where(self, *args, filter=None, **kwargs):
        if filter is not None:
            clause = (filter.field_path, filter.op_string, filter.value)
        elif args:
            clause = tuple(args)
        else:
            clause = (kwargs["field_path"], kwargs["op_string"], kwargs["value"])
        return FakeCollection(self._db, self._path, self._filters + [clause], self._limit)

    def limit(self, n):
        return FakeCollection(self._db, self._path, self._filters, n)

    def order_by(self, *args, **kwargs):
        return self

    def offset(self, *args, **kwargs):
        return self

    def start_after(self, *args, **kwargs):
        return self

    def select(self, *args, **kwargs):
        return self

    def document(self, doc_id=None):
        return FakeDocument(self._db, self._path, doc_id or uuid.uuid4().hex)

    def add(self, data):
        ref = self.document()
        ref.set(data)
        return None, ref

    def stream(self, *args, **kwargs):
        docs = self._db.store.get(self._path, {})
        out = [
            FakeSnapshot(self._db, self._path, doc_id, data)
            for doc_id, data in list(docs.items())
            if all(
                field in data and _OPS.get(op, lambda a, b: False)(data.get(field), value)
                for field, op, value in self._filters
            )
        ]
        return iter(out[: self._limit] if self._limit else out)

    def get(self, *args, **kwargs):
        return list(self.stream())

    def count(self):
        agg = MagicMock()
        agg.get.return_value = [[MagicMock(value=len(self.get()))]]
        return agg


class FakeFirestore:
    def __init__(self):
        self.store: dict[str, dict[str, dict]] = {}
        self.writes: list[tuple[str, str, str]] = []

    def collection(self, name):
        return FakeCollection(self, name)

    def get_all(self, refs, *args, **kwargs):
        return [ref.get() for ref in refs]

    def batch(self):
        return MagicMock()

    def transaction(self, *args, **kwargs):
        return MagicMock()

    def seed(self, collection, doc_id, data):
        self.store.setdefault(collection, {})[doc_id] = dict(data)

    def writes_to(self, collection, doc_id):
        return [w for w in self.writes if w[1] == collection and w[2] == doc_id]
