"""In-memory Firestore with optimistic transactions, for testing read-check-write code under contention.

A transaction commits only if nothing it read changed since; otherwise the function is re-run,
as Firestore does. Like Firestore, it refuses a read after a write inside one transaction.
`interleave` lets another operation commit between a transaction's read and its commit.
"""

import asyncio
import itertools
from concurrent.futures import ThreadPoolExecutor


class _Snap:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self.exists = data is not None
        self._data = dict(data) if data is not None else None

    def to_dict(self):
        return dict(self._data) if self._data is not None else None


class _Ref:
    _ids = itertools.count(1)

    def __init__(self, store, path):
        self.store, self.path = store, path
        self.id = path.rsplit("/", 1)[-1]

    def get(self, transaction=None):
        if transaction is not None:
            if transaction.writes:
                raise ValueError("Firestore transactions require all reads to be executed before all writes")
            transaction.reads[self.path] = self.store.versions.get(self.path, 0)
        self.store.reads += 1
        hook, self.store.after_read = self.store.after_read, None
        if hook:
            hook()  # another request commits between this read and our write
        return _Snap(self.id, self.store.docs.get(self.path))

    # Plain (non-transactional) writes.
    def set(self, data):
        self.store.write(self.path, data, merge=False)

    def update(self, data):
        self.store.write(self.path, data, merge=True)


class _Collection:
    def __init__(self, store, name):
        self.store, self.name = store, name

    def document(self, doc_id=None):
        return _Ref(self.store, f"{self.name}/{doc_id or f'auto{next(_Ref._ids)}'}")


class _Transaction:
    def __init__(self):
        self.reads, self.writes = {}, []

    def set(self, ref, data):
        self.writes.append((ref.path, dict(data), False))

    def update(self, ref, data):
        self.writes.append((ref.path, dict(data), True))


class TransactionalFirestore:
    def __init__(self):
        self.docs, self.versions = {}, {}
        self.after_read = None
        self.attempts = 0
        self.reads = 0

    def collection(self, name):
        return _Collection(self, name)

    def transaction(self):
        return _Transaction()

    def transactional(self, fn):
        def run(transaction):
            for _ in range(5):
                transaction.reads, transaction.writes = {}, []
                self.attempts += 1
                result = fn(transaction)
                if all(self.versions.get(p, 0) == v for p, v in transaction.reads.items()):
                    for path, data, merge in transaction.writes:
                        self.write(path, data, merge)
                    return result
            raise RuntimeError("transaction contention")

        return run

    def write(self, path, data, merge):
        if merge and path not in self.docs:
            raise KeyError(f"update on missing document {path}")
        self.docs[path] = {**self.docs[path], **data} if merge else dict(data)
        self.versions[path] = self.versions.get(path, 0) + 1

    def collection_docs(self, name):
        return {p.split("/", 1)[1]: d for p, d in self.docs.items() if p.startswith(f"{name}/")}

    def interleave(self, coro_factory):
        """Run another async operation to completion right after the next document read."""
        results = []

        def hook():
            with ThreadPoolExecutor(max_workers=1) as pool:
                results.append(pool.submit(asyncio.run, coro_factory()).result())

        self.after_read = hook
        return results
