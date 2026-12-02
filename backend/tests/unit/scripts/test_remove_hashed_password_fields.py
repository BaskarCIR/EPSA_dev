"""remove_hashed_password_fields finds and strips leftover password hashes (#146)."""
from firebase_admin import firestore

from scripts.remove_hashed_password_fields import (
    find_users_with_password_hash,
    remove_password_hash_fields,
)


class _Snap:
    def __init__(self, doc_id, data):
        self.id, self._data = doc_id, data

    def to_dict(self):
        return dict(self._data)


class _Doc:
    def __init__(self, db, doc_id):
        self._db, self._id = db, doc_id

    def update(self, changes):
        self._db.updates.append((self._id, changes))


class _Users:
    def __init__(self, db):
        self._db = db

    def stream(self):
        return iter(_Snap(i, d) for i, d in self._db.users.items())

    def document(self, doc_id):
        return _Doc(self._db, doc_id)


class FakeDb:
    def __init__(self, users):
        self.users, self.updates = users, []

    def collection(self, name):
        assert name == "users"
        return _Users(self)


USERS = {
    "legacy": {"email": "old@example.com", "hashedPassword": "pbkdf2$x"},
    "snake": {"email": "older@example.com", "hashed_password": "bcrypt$y", "hashedPassword": "pbkdf2$z"},
    "clean": {"email": "new@example.com"},
}


def test_lists_only_users_with_a_hash_and_which_fields():
    found = find_users_with_password_hash(FakeDb(USERS))
    assert sorted(found) == [
        ("legacy", "old@example.com", ["hashedPassword"]),
        ("snake", "older@example.com", ["hashedPassword", "hashed_password"]),
    ]


def test_finding_changes_nothing():
    db = FakeDb(USERS)
    find_users_with_password_hash(db)
    assert db.updates == []


def test_removal_deletes_exactly_the_hash_fields():
    db = FakeDb(USERS)
    remove_password_hash_fields(db, find_users_with_password_hash(db))
    assert sorted(db.updates, key=lambda u: u[0]) == [
        ("legacy", {"hashedPassword": firestore.DELETE_FIELD}),
        ("snake", {"hashedPassword": firestore.DELETE_FIELD, "hashed_password": firestore.DELETE_FIELD}),
    ]
