"""In-memory Firestore stand-in for EntitlementService unit tests."""


def _deep_merge(current, incoming):
    for key, value in incoming.items():
        if isinstance(value, dict) and isinstance(current.get(key), dict):
            current[key] = _deep_merge(dict(current[key]), value)
        else:
            current[key] = value
    return current


class FakeSnapshot:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self._data = data
        self.exists = data is not None

    def to_dict(self):
        return dict(self._data) if self._data is not None else {}


class FakeDocument:
    def __init__(self, store, path):
        self._store = store
        self._path = path

    def _key(self):
        return "/".join(self._path)

    def get(self):
        return FakeSnapshot(self._path[-1], self._store.get(self._key()))

    def set(self, data, merge=False):
        key = self._key()
        if merge:
            # Firestore merges nested map fields recursively, so writing
            # {"layerPacks": {"explorer": {...}}} keeps sibling packs intact.
            self._store[key] = _deep_merge(dict(self._store.get(key) or {}), data)
        else:
            self._store[key] = dict(data)

    def delete(self):
        self._store.pop(self._key(), None)

    def collection(self, name):
        return FakeCollection(self._store, self._path + [name])


class FakeCollection:
    def __init__(self, store, path):
        self._store = store
        self._path = path
        self._auto = 0

    def document(self, doc_id=None):
        if doc_id is None:
            self._auto += 1
            doc_id = f"auto_{self._auto}"
        return FakeDocument(self._store, self._path + [doc_id])

    def stream(self):
        prefix = "/".join(self._path) + "/"
        depth = len(self._path)
        for key, value in list(self._store.items()):
            if key.startswith(prefix) and key.count("/") == depth:
                yield FakeSnapshot(key.split("/")[-1], value)


class FakeFirestore:
    def __init__(self):
        self.store = {}

    def collection(self, name):
        return FakeCollection(self.store, [name])
