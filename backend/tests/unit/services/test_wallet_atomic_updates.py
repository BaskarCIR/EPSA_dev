"""Wallet balance changes are transactional: interleaved operations never lose an update, double-grant, or go negative."""

from unittest.mock import AsyncMock, patch

import pytest

import app.services.wallet_service as wallet_module
from app.models.wallet import TransactionType
from app.services.transaction_service import transaction_service
from app.services.wallet_service import WalletService, upgrade_credits_net, upgrade_credits_to_grant
from tests.unit.services.transactional_firestore import TransactionalFirestore

ORG = "org1"
SUB = "sub1"
PERIOD = 1_790_000_000
WALLET = f"wallets/{ORG}"


@pytest.fixture
def db():
    fake = TransactionalFirestore()
    with patch.object(wallet_module.firestore, "transactional", fake.transactional), patch.object(
        transaction_service, "collection", fake.collection("transactions")
    ):
        yield fake


@pytest.fixture
def wallets(db):
    svc = WalletService.__new__(WalletService)
    svc.db = db
    svc.collection = db.collection("wallets")
    return svc


def _with_balance(db, credits, ledger=None):
    db.docs[WALLET] = {"organizationId": ORG, "credits": credits, "totalCreditsEarned": credits, "totalCreditsUsed": 0}
    db.docs[f"subscriptions/{SUB}"] = {"organizationId": ORG, **({"upgradeCredits": ledger} if ledger else {})}


def _ledger(db):
    return db.docs[f"subscriptions/{SUB}"].get("upgradeCredits")


def _reclaim(wallets):
    return wallets.reclaim_upgrade_credits(ORG, SUB, PERIOD, "downgrade")


class TestLedgerMath:
    def test_first_upgrade_in_a_period_gets_the_full_difference(self):
        assert upgrade_credits_to_grant(None, PERIOD, 180) == 180

    def test_upgrade_tops_up_only_what_the_period_does_not_already_hold(self):
        assert upgrade_credits_to_grant({"periodStart": PERIOD, "net": 180}, PERIOD, 180) == 0
        assert upgrade_credits_to_grant({"periodStart": PERIOD, "net": 30}, PERIOD, 180) == 150

    def test_a_ledger_from_an_earlier_period_counts_as_nothing(self):
        ledger = {"periodStart": PERIOD - 1, "net": 180}
        assert upgrade_credits_net(ledger, PERIOD) == 0
        assert upgrade_credits_to_grant(ledger, PERIOD, 180) == 180


class TestUpgradeCredits:
    @pytest.mark.asyncio
    async def test_grant_writes_wallet_and_ledger_together(self, db, wallets):
        _with_balance(db, 10)

        assert await wallets.grant_upgrade_credits(ORG, SUB, PERIOD, 180, "upgrade") == 180
        assert await wallets.grant_upgrade_credits(ORG, SUB, PERIOD, 180, "upgrade") == 0

        assert db.docs[WALLET]["credits"] == 190
        assert _ledger(db) == {"periodStart": PERIOD, "net": 180}

    @pytest.mark.asyncio
    async def test_parallel_upgrades_grant_once(self, db, wallets):
        _with_balance(db, 0)
        other = db.interleave(lambda: wallets.grant_upgrade_credits(ORG, SUB, PERIOD, 180, "upgrade"))

        grant = await wallets.grant_upgrade_credits(ORG, SUB, PERIOD, 180, "upgrade")

        assert other == [180] and grant == 0
        assert db.docs[WALLET]["credits"] == 180

    @pytest.mark.asyncio
    async def test_reclaim_keeps_what_was_spent_on_the_ledger(self, db, wallets):
        _with_balance(db, 50, ledger={"periodStart": PERIOD, "net": 180})

        assert await _reclaim(wallets) == (50, 180)

        assert db.docs[WALLET]["credits"] == 0
        assert _ledger(db) == {"periodStart": PERIOD, "net": 130}
        # Spent credits are not granted again on the next upgrade in the period.
        assert await wallets.grant_upgrade_credits(ORG, SUB, PERIOD, 180, "upgrade") == 50

    @pytest.mark.asyncio
    async def test_upgrade_landing_mid_reclaim_does_not_over_grant(self, db, wallets):
        _with_balance(db, 180, ledger={"periodStart": PERIOD, "net": 180})
        other = db.interleave(lambda: wallets.grant_upgrade_credits(ORG, SUB, PERIOD, 180, "upgrade"))

        taken, owed = await _reclaim(wallets)

        assert other == [0]  # the period already held the difference
        assert (taken, owed) == (180, 180)
        assert db.docs[WALLET]["credits"] == 0
        assert _ledger(db)["net"] == 0


class TestBalanceRaces:
    @pytest.mark.asyncio
    async def test_deduction_sees_a_take_back_that_committed_first_and_refuses(self, db, wallets):
        _with_balance(db, 3, ledger={"periodStart": PERIOD, "net": 3})
        other = db.interleave(lambda: _reclaim(wallets))

        success, _, record = await wallets.deduct_credit(ORG, "rep1")

        assert other == [(3, 3)]
        assert success is False and record is None
        assert db.docs[WALLET]["credits"] == 0
        assert db.collection_docs("transactions") == {}  # no ledger entry for a deduction that did not happen

    @pytest.mark.asyncio
    async def test_take_back_recomputes_after_a_deduction_commits_first(self, db, wallets):
        _with_balance(db, 3, ledger={"periodStart": PERIOD, "net": 3})
        other = db.interleave(lambda: wallets.deduct_credit(ORG, "rep1"))

        taken, owed = await _reclaim(wallets)

        assert other[0][0] is True
        assert (taken, owed) == (2, 3)
        assert db.docs[WALLET]["credits"] == 0
        assert len(db.collection_docs("transactions")) == 1

    @pytest.mark.asyncio
    async def test_deduction_record_commits_with_the_balance(self, db, wallets):
        _with_balance(db, 10)

        success, _, record = await wallets.deduct_credit(ORG, "rep1", report_job_id="job1")

        assert success is True
        assert db.docs[WALLET]["credits"] == 9
        assert db.docs[WALLET]["totalCreditsUsed"] == 1
        [stored] = db.collection_docs("transactions").values()
        assert stored["reportJobId"] == "job1" and stored["credits"] == -1
        assert record.transactionId == stored["transactionId"]

    @pytest.mark.asyncio
    async def test_two_deductions_for_the_last_credit_charge_once(self, db, wallets):
        _with_balance(db, 1)
        other = db.interleave(lambda: wallets.deduct_credit(ORG, "rep1"))

        success, _, _ = await wallets.deduct_credit(ORG, "rep2")

        assert other[0][0] is True
        assert success is False
        assert db.docs[WALLET]["credits"] == 0
        assert len(db.collection_docs("transactions")) == 1

    @pytest.mark.asyncio
    async def test_top_up_racing_a_deduction_keeps_both(self, db, wallets):
        _with_balance(db, 5)
        db.interleave(lambda: wallets.deduct_credit(ORG, "rep1"))

        wallet = await wallets.add_credits(ORG, 10, "top-up")

        assert wallet.credits == 14
        assert db.docs[WALLET]["credits"] == 14

    @pytest.mark.asyncio
    async def test_grant_to_a_new_wallet_survives_a_concurrent_wallet_creation(self, db, wallets):
        db.interleave(lambda: wallets.get_or_create_wallet(ORG))

        await wallets.add_credits(ORG, 10, "Pro checkout")

        assert db.docs[WALLET]["credits"] == 10

    @pytest.mark.asyncio
    async def test_set_credits_is_based_on_the_committed_balance(self, db, wallets):
        _with_balance(db, 5)
        db.interleave(lambda: wallets.add_credits(ORG, 10, "top-up"))

        await wallets.set_credits(ORG, 20)

        assert db.docs[WALLET]["credits"] == 20
        assert db.docs[WALLET]["totalCreditsEarned"] == 20  # 5 + 10 earned, +5 to reach 20

    @pytest.mark.asyncio
    async def test_existing_wallet_is_read_without_a_transaction(self, db, wallets):
        _with_balance(db, 5)

        wallet = await wallets.get_or_create_wallet(ORG)

        assert wallet.credits == 5
        assert db.attempts == 0


class TestCheckoutGrantIdempotency:
    @pytest.mark.asyncio
    async def test_same_checkout_session_credits_once(self, db, wallets):
        _with_balance(db, 0)

        await wallets.add_credits(ORG, 50, "Credit top-up", grant_key="checkout_cs_1")  # webhook
        await wallets.add_credits(ORG, 50, "Credit top-up", grant_key="checkout_cs_1")  # verify-session

        assert db.docs[WALLET]["credits"] == 50
        assert db.collection_docs("creditGrants")["checkout_cs_1"]["credits"] == 50

    @pytest.mark.asyncio
    async def test_concurrent_webhook_and_verify_credit_once(self, db, wallets):
        _with_balance(db, 0)
        db.interleave(lambda: wallets.add_credits(ORG, 50, "Credit top-up", grant_key="checkout_cs_1"))

        wallet = await wallets.add_credits(ORG, 50, "Credit top-up", grant_key="checkout_cs_1")

        assert wallet.credits == 50
        assert db.docs[WALLET]["credits"] == 50

    @pytest.mark.asyncio
    async def test_different_sessions_both_credit(self, db, wallets):
        _with_balance(db, 0)

        await wallets.add_credits(ORG, 50, "Credit top-up", grant_key="checkout_cs_1")
        await wallets.add_credits(ORG, 50, "Credit top-up", grant_key="checkout_cs_2")

        assert db.docs[WALLET]["credits"] == 100


class TestRefundIdempotency:
    @pytest.fixture
    def charged_job(self, db):
        """A job with a recorded deduction and no legacy refund record."""

        async def query(collection, filters):
            kind = dict((f[0], f[2]) for f in filters)["type"]
            return [{"id": "d1"}] if kind == TransactionType.CREDIT_DEDUCTION.value else []

        _with_balance(db, 4)
        db.docs[WALLET]["totalCreditsUsed"] = 1
        with patch("app.services.fb_db_service.DatabaseService.query_documents", new=AsyncMock(side_effect=query)):
            yield

    @pytest.mark.asyncio
    async def test_cancel_and_worker_failure_refund_once(self, db, wallets, charged_job):
        other = db.interleave(lambda: wallets.refund_report_credit(ORG, "rep1", "job1"))

        refunded = await wallets.refund_report_credit(ORG, "rep1", "job1")

        assert other == [True] and refunded is False
        assert db.docs[WALLET]["credits"] == 5
        assert db.docs[WALLET]["totalCreditsUsed"] == 0
        assert list(db.collection_docs("transactions")) == ["refund_job1"]

    @pytest.mark.asyncio
    async def test_second_refund_after_the_first_is_a_no_op(self, db, wallets, charged_job):
        assert await wallets.refund_report_credit(ORG, "rep1", "job1") is True
        assert await wallets.refund_report_credit(ORG, "rep1", "job1") is False
        assert db.docs[WALLET]["credits"] == 5
