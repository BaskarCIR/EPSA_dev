"""One unreadable transaction must not take out the whole list.

Production hit this when a newer deployment wrote a `layer_pack` transaction into
the shared Firestore: the running build's TransactionType had no such value, every
Transaction was built eagerly, and the ValidationError 500'd `/stripe/transactions`
for that organization. One document, the entire history gone.
"""
from datetime import datetime, timezone
from unittest.mock import patch

import pytest

from app.models.wallet import TransactionType


class _Snapshot:
    def __init__(self, doc_id, data):
        self.id = doc_id
        self._data = data

    def to_dict(self):
        return dict(self._data)


class _Query:
    """Enough of the Firestore query chain for get_transactions."""

    def __init__(self, docs):
        self._docs = docs

    def where(self, *args, **kwargs):
        return self

    def order_by(self, *args, **kwargs):
        return self

    def limit(self, *args, **kwargs):
        return self

    def stream(self):
        return iter(self._docs)


class _Db:
    def __init__(self, docs):
        self._docs = docs

    def collection(self, _name):
        return _Query(self._docs)


def _row(doc_id, tx_type, amount=900):
    return _Snapshot(
        doc_id,
        {
            "organizationId": "org1",
            "type": tx_type,
            "amount": amount,
            "credits": 0,
            "description": f"{tx_type} row",
            "status": "completed",
            "createdAt": datetime(2026, 10, 13, tzinfo=timezone.utc),
            "updatedAt": datetime(2026, 10, 13, tzinfo=timezone.utc),
        },
    )


def _service(docs):
    with patch("app.services.transaction_service.firestore.client", return_value=_Db(docs)):
        from app.services.transaction_service import TransactionService

        return TransactionService()


@pytest.mark.asyncio
async def test_layer_pack_transactions_are_readable():
    service = _service([_row("t1", "layer_pack"), _row("t2", "report_purchase", 99900)])

    result = await service.get_transactions(org_id="org1")

    assert [t.transactionId for t in result] == ["t1", "t2"]
    assert result[0].type == TransactionType.LAYER_PACK


@pytest.mark.asyncio
async def test_one_unknown_type_does_not_lose_the_rest():
    # A type this build has never heard of - the case that broke production.
    service = _service(
        [
            _row("good1", "subscription"),
            _row("future", "something_we_ship_next_month"),
            _row("good2", "credit_topup"),
        ]
    )

    result = await service.get_transactions(org_id="org1")

    assert [t.transactionId for t in result] == ["good1", "good2"]
