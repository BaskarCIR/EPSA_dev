"""Upgrade credits on POST /stripe/subscription/change-plan cannot be farmed by switching back and forth.

Runs the real endpoint, the real Stripe plan swap and the real wallet transactions; only the Stripe
API (answered with genuine StripeObjects in the current API shape) and Firestore are faked.
"""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

import app.api.v1.endpoints.stripe as endpoint_module
import app.services.stripe_service as stripe_service_module
import app.services.wallet_service as wallet_module
from app.models.subscription import SubscriptionChangePlanRequest
from app.services.stripe_service import subscription_period
from app.services.wallet_service import wallet_service
from tests.unit.real_stripe import real_stripe
from tests.unit.services.transactional_firestore import TransactionalFirestore

PRO_CREDITS = 180
PREMIUM_CREDITS = 360
DELTA = PREMIUM_CREDITS - PRO_CREDITS
PERIOD = 1_790_000_000
NEXT_PERIOD = PERIOD + 365 * 86400
WALLET = "wallets/org1"


def _stripe_subscription(stripe, price_id, period_start):
    """A Subscription as API 2026-08-26.dahlia returns it: the billing period lives on the item."""
    return stripe.Subscription.construct_from(
        {
            "id": "sub_stripe",
            "object": "subscription",
            "status": "active",
            "metadata": {"organization_id": "org1"},
            "items": {
                "object": "list",
                "data": [
                    {
                        "id": "si_1",
                        "object": "subscription_item",
                        "price": {"id": price_id, "object": "price"},
                        "current_period_start": period_start,
                        "current_period_end": period_start + 365 * 86400,
                    }
                ],
            },
        },
        "sk_test",
    )


class FakeStripe:
    def __init__(self, stripe):
        self.stripe = stripe
        self.price = "price_pro"
        self.period_start = PERIOD

    def retrieve(self, sub_id, **_):
        return _stripe_subscription(self.stripe, self.price, self.period_start)

    def modify(self, sub_id, items, **_):
        self.price = items[0]["price"]
        return _stripe_subscription(self.stripe, self.price, self.period_start)


async def _plan_config(plan):
    return SimpleNamespace(
        creditsIncluded=PREMIUM_CREDITS if plan == "premium" else PRO_CREDITS,
        price=1,
        reportLimit=0,
        memberLimit=5,
    )


class Billing:
    def __init__(self, db, stripe_api):
        self.db, self.stripe = db, stripe_api
        db.docs["subscriptions/sub1"] = {"organizationId": "org1", "planType": "pro"}
        db.docs[WALLET] = {"organizationId": "org1", "credits": PRO_CREDITS, "totalCreditsEarned": PRO_CREDITS}

    @property
    def credits(self):
        return self.db.docs[WALLET]["credits"]

    @credits.setter
    def credits(self, value):
        self.db.docs[WALLET]["credits"] = value

    @property
    def plan(self):
        return self.db.docs["subscriptions/sub1"]["planType"]

    @property
    def ledger(self):
        return self.db.docs["subscriptions/sub1"].get("upgradeCredits")

    async def get_subscription(self, sub_id):
        return SimpleNamespace(
            planType=self.plan,
            stripeSubscriptionId="sub_stripe",
            billingStatus="active",
            currentPeriodStart=datetime.fromtimestamp(PERIOD, tz=timezone.utc),
        )

    async def update_subscription(self, sub_id, update):
        self.db.docs["subscriptions/sub1"]["planType"] = update.planType


@pytest.fixture
def stripe():
    with real_stripe(stripe_service_module, endpoint_module) as module:
        yield module


@pytest.fixture
def billing(stripe):
    db = TransactionalFirestore()
    stripe_api = FakeStripe(stripe)
    fake = Billing(db, stripe_api)
    base = "app.api.v1.endpoints.stripe"
    svc = "app.services.stripe_service.stripe_service"
    with patch.object(wallet_module.firestore, "transactional", db.transactional), patch.object(
        wallet_service, "db", db
    ), patch.object(wallet_service, "collection", db.collection("wallets")), patch(
        f"{base}._user_can_manage_org_billing", return_value=True
    ), patch(
        f"{base}.organization_service.get_organization",
        new=AsyncMock(return_value=SimpleNamespace(subscriptionId="sub1")),
    ), patch(f"{base}.plan_config_service.get_plan_config", new=_plan_config), patch(
        "app.services.stripe_service.plan_config_service.get_plan_config", new=_plan_config
    ), patch(
        f"{svc}._get_stripe_price_id", side_effect=lambda cfg, _: "price_premium" if cfg.creditsIncluded == PREMIUM_CREDITS else "price_pro"
    ), patch.object(stripe.Subscription, "retrieve", new=stripe_api.retrieve), patch.object(
        stripe.Subscription, "modify", new=stripe_api.modify
    ), patch(f"{base}.subscription_service.get_subscription", new=fake.get_subscription), patch(
        f"{base}.subscription_service.update_subscription", new=fake.update_subscription
    ):
        yield fake


async def _switch(target: str):
    from app.api.v1.endpoints.stripe import change_subscription_plan_user

    return await change_subscription_plan_user(
        SubscriptionChangePlanRequest(organizationId="org1", targetPlan=target),
        current_user=SimpleNamespace(userId="admin1"),
    )


@pytest.mark.asyncio
async def test_single_upgrade_gets_the_plan_difference(billing):
    await _switch("premium")

    assert billing.plan == "premium"
    assert billing.stripe.price == "price_premium"
    assert billing.credits == PRO_CREDITS + DELTA
    assert billing.ledger == {"periodStart": PERIOD, "net": DELTA}  # period read from the subscription item


@pytest.mark.asyncio
async def test_round_trips_never_increase_credits(billing):
    for _ in range(5):
        await _switch("premium")
        await _switch("pro")

    assert billing.plan == "pro"
    assert billing.credits == PRO_CREDITS


@pytest.mark.asyncio
async def test_switching_back_up_after_a_round_trip_still_holds_one_difference(billing):
    await _switch("premium")
    await _switch("pro")
    await _switch("premium")

    assert billing.credits == PRO_CREDITS + DELTA


@pytest.mark.asyncio
async def test_spending_upgrade_credits_before_downgrading_does_not_unlock_another_grant(billing):
    billing.credits = 0  # Wallet empty before the upgrade
    await _switch("premium")
    billing.credits -= DELTA  # Spend every upgrade credit on reports
    await _switch("pro")  # Nothing left to take back; never below zero
    assert billing.credits == 0

    await _switch("premium")

    assert billing.credits == 0
    assert billing.ledger["net"] == DELTA


@pytest.mark.asyncio
async def test_a_new_billing_period_allows_a_fresh_upgrade_grant(billing):
    await _switch("premium")
    await _switch("pro")
    billing.stripe.period_start = NEXT_PERIOD  # Stripe has renewed the subscription

    await _switch("premium")

    assert billing.credits == PRO_CREDITS + DELTA
    assert billing.ledger == {"periodStart": NEXT_PERIOD, "net": DELTA}


class TestStripeObjects:
    def test_period_is_read_from_items_on_current_api_versions(self, stripe):
        assert subscription_period(_stripe_subscription(stripe, "price_pro", PERIOD)) == (PERIOD, PERIOD + 365 * 86400)

    def test_period_is_read_from_the_top_level_on_older_api_versions(self):
        assert subscription_period({"current_period_start": 1, "current_period_end": 2, "items": {"data": []}}) == (1, 2)

    def test_webhook_events_reach_handlers_as_plain_dicts(self, stripe):
        from app.services.stripe_service import stripe_service

        event = stripe.Event.construct_from(
            {"type": "checkout.session.completed", "data": {"object": {"id": "cs_1", "metadata": {"a": "b"}}}},
            "sk_test",
        )
        with patch.object(stripe_service, "_get_webhook_secret", return_value="whsec"), patch.object(
            stripe.Webhook, "construct_event", return_value=event
        ):
            parsed = stripe_service.verify_webhook_signature(b"{}", "sig")

        session = parsed["data"]["object"]
        assert session.get("metadata", {}).get("a") == "b"  # handlers use dict access throughout

    @pytest.mark.asyncio
    async def test_subscription_updated_webhook_refreshes_the_period_from_items(self, stripe):
        from app.api.v1.endpoints.stripe import handle_subscription_updated

        class Doc:
            def __init__(self):
                self.updates = {}
                self.reference = SimpleNamespace(update=self.updates.update)

            def to_dict(self):
                return {"planType": "pro", "organizationId": "org1"}

        doc = Doc()
        db = SimpleNamespace(collection=lambda name: SimpleNamespace(
            where=lambda *a: SimpleNamespace(limit=lambda n: SimpleNamespace(stream=lambda: [doc]))
        ))
        sub = _stripe_subscription(stripe, "price_pro", NEXT_PERIOD).to_dict()
        with patch("firebase_admin.firestore.client", return_value=db), patch(
            "app.api.v1.endpoints.stripe._sync_layer_pack_from_subscription", new=AsyncMock(return_value=False)
        ), patch(
            "app.api.v1.endpoints.stripe.stripe_service.resolve_plan_type_from_stripe_price_id", return_value=None
        ):
            await handle_subscription_updated(sub)

        assert doc.updates["currentPeriodStart"] == datetime.fromtimestamp(NEXT_PERIOD)
